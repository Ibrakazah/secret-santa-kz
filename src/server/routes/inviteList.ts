// Корпоративный режим (ADR-36): организатор вставляет список «Имя; контакт», каждый получает персональную ссылку.
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { InviteImportInput, INVITES_MAX, type InviteList } from '../../shared/api.js';
import { MEMBERS_MAX } from '../../shared/limits.js';
import type { DBorTx } from '../db/index.js';
import { groups, users, groupInvites, memberships } from '../db/schema.js';
import { body, requireAuth, loadOrganizer, notFound, conflict, HttpError, isUuid, rateLimit, countMembers, type AppEnv } from '../http.js';
import { randomCode } from './groups.js';
import { clipText } from '../../shared/text.js';

export const inviteListRoutes = new Hono<AppEnv>();

type InviteRow = { name: string; contact: string | null };

const looksLikeContact = (s: string) => /@|^\+?\d[\d\s()-]{6,}$/.test(s);
/** Дубли в списке — по контакту, а без него по имени. */
const inviteKey = (r: InviteRow) => (r.contact || r.name).toLowerCase();

/** Строки «Имя; контакт» из таблицы или письма. Заголовок, пустые строки и повторы пропускаем. */
export function parseInviteList(text: string): { rows: InviteRow[]; skipped: number } {
  const rows: InviteRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    // управляющие символы и переключатели направления текста: NUL Postgres не примет (500), U+202E подменяет видимое имя
    const line = raw.replace(/[\u0000-\u0008\u000a-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ').trim();
    if (!line) continue;
    let parts = line.split(/[;\t]/);
    // CSV через запятую: запятая — разделитель, только если после последней стоит контакт («Иванов, Иван» — одно имя)
    if (parts.length === 1 && line.includes(',')) {
      const i = line.lastIndexOf(',');
      const tail = line.slice(i + 1).trim();
      if (looksLikeContact(tail)) parts = [line.slice(0, i), tail];
    }
    parts = parts.map((p) => p.trim().replace(/^"|"$/g, '').trim()).filter(Boolean);
    let [name = '', contact = ''] = parts;
    // одна колонка с почтой или контакт первым — меняем местами
    if (looksLikeContact(name) && contact && !looksLikeContact(contact)) [name, contact] = [contact, name];
    if (!contact && looksLikeContact(name) && name.includes('@') && !name.startsWith('@')) {
      contact = name;
      name = name.split('@')[0].replace(/[._-]+/g, ' ');
    }
    if (/^(имя|фио|name|аты-жөні|аты)$/i.test(name)) { skipped++; continue; }
    name = clipText(name, 40).trim();
    contact = clipText(contact, 100).trim();
    if (!name) { skipped++; continue; }
    const row = { name, contact: contact || null };
    const key = inviteKey(row);
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    rows.push(row);
  }
  return { rows, skipped };
}

async function inviteList(db: DBorTx, groupId: string, skipped?: number): Promise<InviteList> {
  const rows = await db
    .select({ invite: groupInvites, joinedName: users.name })
    .from(groupInvites)
    .leftJoin(users, eq(users.id, groupInvites.joinedUserId))
    .where(eq(groupInvites.groupId, groupId))
    .orderBy(groupInvites.createdAt, groupInvites.name);
  const items = rows.map(({ invite, joinedName }) => ({
    id: invite.id,
    name: invite.name,
    contact: invite.contact,
    code: invite.code,
    joined: !!invite.joinedUserId,
    joinedName: invite.joinedUserId ? joinedName ?? null : null,
  }));
  return { items, joined: items.filter((i) => i.joined).length, ...(skipped !== undefined ? { skipped } : {}) };
}

inviteListRoutes.get('/groups/:id/invites', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  return c.json(await inviteList(db, group.id));
});

inviteListRoutes.post('/groups/:id/invites/import', requireAuth, async (c) => {
  const { db, rng, now } = c.get('deps');
  const input = await body(c, InviteImportInput);
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'open') throw conflict('После жеребьёвки вступить уже нельзя', 'already_drawn');
  await rateLimit(db, `invites:${c.get('user').id}`, 30, 3600, now());
  const { rows, skipped } = parseInviteList(input.text);
  const out = await db.transaction(async (tx) => {
    // блокировка группы: два импорта параллельно не обойдут потолки списка и группы
    await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, group.id)).for('update');
    const existing = await tx
      .select({ name: groupInvites.name, contact: groupInvites.contact, joined: groupInvites.joinedUserId })
      .from(groupInvites)
      .where(eq(groupInvites.groupId, group.id));
    const existingKeys = new Set(existing.map(inviteKey));
    const fresh = rows.filter((r) => !existingKeys.has(inviteKey(r)));
    if (existing.length + fresh.length > INVITES_MAX) {
      throw new HttpError(400, 'validation', `В списке группы может быть не больше ${INVITES_MAX} человек`);
    }
    // вступившие по списку уже среди участников, остальные займут места, когда перейдут по ссылке.
    // Строку с именем того, кто уже в группе (организатор в своём списке, вступил по общему коду),
    // не считаем второй раз: иначе ложный отказ. Жёсткий потолок всё равно держит вступление.
    const members = await countMembers(tx, group.id);
    const memberRows = await tx
      .select({ name: users.name })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.groupId, group.id), eq(memberships.ghost, false)));
    const memberNames = new Set(memberRows.map((m) => m.name.trim().toLowerCase()));
    const waiting = [...existing.filter((e) => !e.joined), ...fresh].filter((r) => !memberNames.has(r.name.trim().toLowerCase())).length;
    if (fresh.length && members + waiting > MEMBERS_MAX) {
      throw conflict(`В группе может быть не больше ${MEMBERS_MAX} участников: сейчас ${members}, ещё ${waiting} в списке ждут вступления. Уберите часть строк`);
    }
    if (fresh.length) {
      await tx.insert(groupInvites).values(fresh.map((r) => ({ groupId: group.id, name: r.name, contact: r.contact, code: randomCode(rng, 8) })));
    }
    return inviteList(tx, group.id, skipped + (rows.length - fresh.length));
  });
  return c.json(out);
});

inviteListRoutes.delete('/groups/:id/invites/:inviteId', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const inviteId = c.req.param('inviteId');
  if (!isUuid(inviteId)) throw notFound();
  await db.delete(groupInvites).where(and(eq(groupInvites.id, inviteId), eq(groupInvites.groupId, group.id)));
  return c.json(await inviteList(db, group.id));
});
