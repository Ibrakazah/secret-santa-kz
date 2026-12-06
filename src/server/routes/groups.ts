import { Hono } from 'hono';
import { and, eq, or, sql, inArray } from 'drizzle-orm';
import {
  GroupInput, PatchGroupInput, ExclusionsBody, InviteImportInput, INVITES_MAX,
  type GroupDetail, type GroupSummary, type InvitePreview, type InviteList,
} from '../../shared/api.js';
import { MEMBERS_MAX } from '../../shared/limits.js';
import type { DB, DBorTx } from '../db/index.js';
import { groups, memberships, users, exclusions, wishlistItems, groupInvites, deliveryPrefs } from '../db/schema.js';
import { hasRecipient as hasRecipientFn } from '../pairs/store.js';
import {
  body, requireAuth, loadMember, loadOrganizer, currentUser, notFound, conflict, forbidden, HttpError,
  isUuid, rateLimit, clientIp, todayIn, type AppEnv, type GroupRow,
} from '../http.js';
import { purgeBots } from '../bots/store.js';
import { forbidDemoGroupChange, forbidDemoGroupDeletion, forbidDemoMemberRemoval } from '../bots/demoGuard.js';
import { cancelDraw, checkDraw, runDraw, runDueAutoDraws } from '../draw/service.js';
import { revealDue, revealIfDue } from '../pairs/reveal.js';
import { effectiveRevealAt } from '../../shared/time.js';

export const groupsRoutes = new Hono<AppEnv>();

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function assertTz(tz: string) {
  try {
    new Intl.DateTimeFormat('ru', { timeZone: tz });
  } catch {
    throw new HttpError(400, 'validation', 'Неизвестный часовой пояс');
  }
}

/** Дата вручения — не дальше двух лет: иначе автораскрытие и напоминания уезжают в никуда. */
function assertExchangeHorizon(exchangeDate: string, now: Date) {
  const max = new Date(now.getTime() + 2 * 365 * 864e5).toISOString().slice(0, 10);
  if (exchangeDate > max) throw new HttpError(400, 'validation', 'Дата вручения слишком далеко — выберите дату в пределах двух лет');
}

/** Время раскрытия: не в прошлом (для немедленного — кнопка «Раскрыть сейчас») и не раньше жеребьёвки. */
function assertRevealAt(revealAt: Date, drawAt: Date, now: Date) {
  if (revealAt.getTime() < now.getTime() - 60_000) throw new HttpError(400, 'validation', 'Время раскрытия уже прошло. Чтобы раскрыть сейчас, нажмите «Раскрыть сейчас».');
  if (revealAt.getTime() < drawAt.getTime()) throw new HttpError(400, 'validation', 'Раскрытие не может быть раньше жеребьёвки');
}

function inviteCode(rng: () => number) {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)]).join('');
}

export function serializeGroup(g: GroupRow) {
  return {
    id: g.id,
    name: g.name,
    budget: g.budget,
    currency: g.currency,
    drawAt: g.drawAt.toISOString(),
    exchangeDate: g.exchangeDate,
    tz: g.tz,
    autoDraw: g.autoDraw,
    revealAt: effectiveRevealAt(g).toISOString(),
    revealAtCustom: g.revealAt !== null,
    inviteCode: g.inviteCode,
    status: g.status,
    organizerId: g.organizerId,
  };
}

/** Детали группы. НЕ содержит статусов bought/received других участников (инвариант №4). */
export async function groupDetail(db: DBorTx, groupId: string, userId: string): Promise<GroupDetail> {
  const [g] = await db.select().from(groups).where(eq(groups.id, groupId));
  if (!g) throw notFound('Группа не найдена');
  const rows = await db
    .select({ userId: memberships.userId, name: users.name, avatar: users.avatar, ghost: memberships.ghost, isBot: users.isBot, joinedAt: memberships.joinedAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.groupId, groupId))
    .orderBy(users.name); // по алфавиту, не по порядку цепочки
  const me = await db.select().from(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.userId, userId)));
  const mine = me[0];
  const hasRecipient = g.status !== 'open' ? await hasRecipientFn(db, groupId, userId) : false;
  return {
    group: serializeGroup(g),
    members: rows.map((r) => ({
      userId: r.userId,
      name: r.ghost ? 'Удалённый участник' : r.name,
      avatar: r.avatar as any,
      isOrganizer: r.userId === g.organizerId,
      gone: r.ghost,
      isBot: r.isBot,
    })),
    me: {
      isOrganizer: g.organizerId === userId,
      hasRecipient,
      bought: mine?.bought ?? false,
      received: mine?.received ?? false,
      revealConsent: mine?.revealConsent ?? false,
    },
  };
}

groupsRoutes.get('/groups', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const userId = c.get('user').id;
  const rows = await db
    .select({
      g: groups,
      memberCount: sql<number>`(select count(*)::int from ${memberships} m2 where m2.group_id = ${groups.id} and not m2.ghost)`,
    })
    .from(memberships)
    .innerJoin(groups, eq(groups.id, memberships.groupId))
    .where(and(eq(memberships.userId, userId), eq(memberships.ghost, false)))
    .orderBy(sql`${groups.createdAt} desc`);
  // раскрытие по времени: если у группы пора — раскрываем прямо сейчас, не дожидаясь cron
  const { now } = c.get('deps');
  for (const r of rows) if (revealDue(r.g, now())) r.g = await revealIfDue(db, r.g, now());
  const out: GroupSummary[] = rows.map(({ g, memberCount }) => ({
    id: g.id,
    name: g.name,
    status: g.status,
    budget: g.budget,
    currency: g.currency,
    exchangeDate: g.exchangeDate,
    memberCount: Number(memberCount),
    isOrganizer: g.organizerId === userId,
  }));
  return c.json(out);
});

groupsRoutes.post('/groups', requireAuth, async (c) => {
  const input = await body(c, GroupInput);
  const { db, rng, now } = c.get('deps');
  const userId = c.get('user').id;
  assertTz(input.tz);
  await rateLimit(db, `group-create:${userId}`, 30, 3600, now());
  assertExchangeHorizon(input.exchangeDate, now());
  if (new Date(input.drawAt).getTime() < now().getTime() - 10 * 60_000) {
    throw new HttpError(400, 'validation', 'Дата жеребьёвки уже прошла');
  }
  if (input.exchangeDate < todayIn(input.tz, new Date(input.drawAt))) {
    throw new HttpError(400, 'validation', 'Дата вручения не может быть раньше жеребьёвки');
  }
  const revealAt = input.revealAt ? new Date(input.revealAt) : null;
  if (revealAt) assertRevealAt(revealAt, new Date(input.drawAt), now());
  const id = await db.transaction(async (tx) => {
    let code = inviteCode(rng);
    for (let i = 0; i < 5; i++) {
      const clash = await tx.select({ id: groups.id }).from(groups).where(eq(groups.inviteCode, code));
      if (!clash.length) break;
      code = inviteCode(rng);
    }
    const [g] = await tx
      .insert(groups)
      .values({ ...input, drawAt: new Date(input.drawAt), revealAt, inviteCode: code, organizerId: userId })
      .returning();
    await tx.insert(memberships).values({ groupId: g.id, userId });
    return g.id;
  });
  return c.json(await groupDetail(db, id, userId), 201);
});

groupsRoutes.get('/groups/:id', requireAuth, async (c) => {
  const { db, rng, now } = c.get('deps');
  const { group } = await loadMember(db, c.req.param('id'), c.get('user').id);
  // «Ленивая» автожеребьёвка: если пора — проводим прямо сейчас, не дожидаясь cron.
  // В фоне после ответа: в большой группе жеребьёвка заметно дольше обычного запроса, участник не должен её ждать.
  // Клиент увидит пары на следующем запросе; двойной запуск отсекает блокировка строки группы в runDraw.
  if (group.status === 'open' && group.autoDraw && group.drawAt.getTime() <= now().getTime()) {
    c.get('deps').defer(runDueAutoDraws(db, rng, now(), group.id).catch((e) => console.error('lazy autodraw failed', e?.message)));
  }
  // «Ленивое» раскрытие: пришло revealAt — раскрываем все пары разом (атомарно, один раз), уведомления уходят в той же транзакции.
  await revealIfDue(db, group, now());
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});

groupsRoutes.patch('/groups/:id', requireAuth, async (c) => {
  const input = await body(c, PatchGroupInput);
  const { db, now } = c.get('deps');
  if (!Object.values(input).some((v) => v !== undefined)) throw new HttpError(400, 'validation', 'Нечего менять');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  await forbidDemoGroupChange(db, group.id);
  const openOnly = ['name', 'budget', 'drawAt', 'autoDraw'] as const;
  if (group.status !== 'open' && openOnly.some((k) => input[k] !== undefined)) {
    throw conflict('После жеребьёвки можно менять только дату вручения', 'already_drawn');
  }
  if (group.status === 'revealed' && (input.exchangeDate || input.revealAt !== undefined)) throw conflict('Раскрытие уже прошло');
  const drawAt = input.drawAt ? new Date(input.drawAt) : group.drawAt;
  const exchangeDate = input.exchangeDate ?? group.exchangeDate;
  if (input.drawAt && drawAt.getTime() < c.get('deps').now().getTime() - 10 * 60_000) {
    throw new HttpError(400, 'validation', 'Дата жеребьёвки уже прошла');
  }
  if (input.exchangeDate) assertExchangeHorizon(input.exchangeDate, now());
  if (group.status === 'open' && exchangeDate < todayIn(group.tz, drawAt)) {
    throw new HttpError(400, 'validation', 'Дата вручения не может быть раньше жеребьёвки');
  }
  const { revealAt: revealInput, ...rest } = input;
  let revealAt: Date | null | undefined;
  if (revealInput === null) revealAt = null; // вернуть значение по умолчанию (12:00 дня вручения)
  else if (revealInput) {
    revealAt = new Date(revealInput);
    // жеребьёвку провели раньше плана — сравниваем с фактическим временем, а не с плановым drawAt
    assertRevealAt(revealAt, group.status === 'drawn' && group.drawnAt ? group.drawnAt : drawAt, now());
  } else if (input.drawAt && group.revealAt && group.revealAt.getTime() < drawAt.getTime()) {
    // жеребьёвку перенесли позже уже выбранного времени раскрытия — так же нельзя, как и при создании
    throw new HttpError(400, 'validation', 'Раскрытие не может быть раньше жеребьёвки. Выберите время раскрытия позже или сбросьте его.');
  }
  if (group.status === 'drawn' && (input.exchangeDate || revealInput === null)) {
    // после жеребьёвки дата вручения не может уходить в прошлое, а итоговое время раскрытия — быть уже прошедшим
    if (exchangeDate < todayIn(group.tz, now())) throw new HttpError(400, 'validation', 'Дата вручения уже прошла');
    const eff = effectiveRevealAt({ revealAt: revealAt === undefined ? group.revealAt : revealAt, exchangeDate, tz: group.tz, drawAt, drawnAt: group.drawnAt });
    if (eff.getTime() < now().getTime() - 60_000) {
      throw new HttpError(400, 'validation', 'Время раскрытия уже прошло. Выберите время раскрытия позже или нажмите «Раскрыть сейчас».');
    }
  }
  await db
    .update(groups)
    .set({ ...rest, drawAt: input.drawAt ? drawAt : undefined, ...(revealAt !== undefined ? { revealAt } : {}) })
    .where(eq(groups.id, group.id));
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});

groupsRoutes.delete('/groups/:id', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  await forbidDemoGroupDeletion(db, group.id);
  if (group.status !== 'open') throw conflict('Нельзя удалить группу после жеребьёвки', 'already_drawn');
  await db.transaction(async (tx) => {
    await tx.delete(groups).where(eq(groups.id, group.id));
    await purgeBots(tx, [group.id]);
  });
  return c.body(null, 204);
});

// ---------- приглашения ----------
const normCode = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

groupsRoutes.get('/invites/:code', async (c) => {
  const { db, now } = c.get('deps');
  // против перебора кодов: 60 проверок в 10 минут с одного адреса
  await rateLimit(db, `invite:${clientIp(c)}`, 60, 600, now());
  const { group: g, personal } = await resolveCode(db, c.req.param('code'));
  if (!g) throw notFound('Приглашение не найдено — проверьте код');
  const [org] = await db.select({ name: users.name }).from(users).where(eq(users.id, g.organizerId));
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(memberships)
    .where(and(eq(memberships.groupId, g.id), eq(memberships.ghost, false)));
  const me = await currentUser(c);
  const isMember = me
    ? (await db.select().from(memberships).where(and(eq(memberships.groupId, g.id), eq(memberships.userId, me.id)))).length > 0
    : false;
  const out: InvitePreview = {
    groupId: g.id,
    name: g.name,
    budget: g.budget,
    currency: g.currency,
    exchangeDate: g.exchangeDate,
    organizerName: org?.name ?? '',
    memberCount: Number(n),
    status: g.status,
    isMember,
    personalName: personal?.name ?? null,
  };
  return c.json(out);
});

groupsRoutes.post('/invites/:code/join', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const userId = c.get('user').id;
  // тот же потолок, что у просмотра приглашения: иначе коды перебирались бы через вступление
  await rateLimit(db, `join:${userId}`, 60, 600, now());
  const groupId = await db.transaction(async (tx) => {
    const { group: found, personal } = await resolveCode(tx, c.req.param('code'));
    if (!found) throw notFound('Приглашение не найдено — проверьте код');
    // FOR UPDATE, а не SHARE: под SHARE два вступления параллельно увидели бы 499 и оба прошли за потолок
    const [g] = await tx.select().from(groups).where(eq(groups.id, found.id)).for('update');
    // персональная ссылка из списка организатора: отмечаем, что этот человек вступил (первый вступивший по ней)
    const markPersonal = async () => {
      if (!personal || personal.joinedUserId) return;
      await tx
        .update(groupInvites)
        .set({ joinedUserId: userId, joinedAt: new Date() })
        .where(and(eq(groupInvites.id, personal.id), sql`${groupInvites.joinedUserId} is null`));
    };
    const existing = await tx.select().from(memberships).where(and(eq(memberships.groupId, g.id), eq(memberships.userId, userId)));
    // уже участник (организатор проверяет ссылку, коллега открыл чужую) — чужую строку списка «вступившей» не отмечаем
    if (existing.length) return g.id; // идемпотентно
    if (g.status !== 'open') throw conflict('Жеребьёвка уже прошла — вступить нельзя', 'already_drawn');
    // Демо-аккаунты общие (при AUTH_MODE=mock в них входит кто угодно), поэтому демо и настоящие люди в одной группе
    // не смешиваются: иначе посторонний под демо-входом увидел бы получателя-человека, его вишлист и чат.
    const [org] = await tx.select({ isDemo: users.isDemo }).from(users).where(eq(users.id, g.organizerId));
    if (!!org?.isDemo !== c.get('user').isDemo) {
      throw forbidden(c.get('user').isDemo
        ? 'Демо-аккаунт может вступать только в демо-группы. Войдите под своим именем'
        : 'Это демо-группа: в неё входят только демо-аккаунты');
    }
    if ((await countMembers(tx, g.id)) >= MEMBERS_MAX) {
      throw conflict(`В группе уже ${MEMBERS_MAX} участников — это максимум. Попросите организатора создать ещё одну группу`);
    }
    await tx.insert(memberships).values({ groupId: g.id, userId });
    await markPersonal();
    return g.id;
  });
  return c.json({ groupId });
});

async function countMembers(db: DBorTx, groupId: string) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(memberships)
    .where(and(eq(memberships.groupId, groupId), eq(memberships.ghost, false)));
  return Number(n);
}

/** Код группы (6 символов) или персональный код из списка (8): оба ведут в группу. */
async function resolveCode(db: DBorTx, raw: string) {
  const code = normCode(raw);
  if (code.length === 8) {
    const [p] = await db.select().from(groupInvites).where(eq(groupInvites.code, code));
    if (!p) return { group: null, personal: null };
    const [g] = await db.select().from(groups).where(eq(groups.id, p.groupId));
    return { group: g ?? null, personal: p };
  }
  const [g] = await db.select().from(groups).where(eq(groups.inviteCode, code));
  return { group: g ?? null, personal: null };
}

// ---------- корпоративный режим: список участников (ADR-36) ----------
const personalCode = (rng: () => number) => Array.from({ length: 8 }, () => CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)]).join('');

/** Строки «Имя; контакт» из таблицы или письма. Заголовок, пустые строки и повторы пропускаем. */
export function parseInviteList(text: string): { rows: { name: string; contact: string | null }[]; skipped: number } {
  const rows: { name: string; contact: string | null }[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    // управляющие символы и переключатели направления текста: NUL Postgres не примет (500), U+202E подменяет видимое имя
    const line = raw.replace(/[\u0000-\u0008\u000a-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
    if (!line) continue;
    const looksContact = (x: string) => /@|^\+?\d[\d\s()-]{6,}$/.test(x);
    let parts = line.split(/[;\t]/);
    // CSV через запятую: запятая — разделитель, только если после последней стоит контакт («Иванов, Иван» — одно имя)
    if (parts.length === 1 && line.includes(',')) {
      const i = line.lastIndexOf(',');
      const tail = line.slice(i + 1).trim();
      if (looksContact(tail)) parts = [line.slice(0, i), tail];
    }
    parts = parts.map((x) => x.trim().replace(/^"|"$/g, '').trim()).filter(Boolean);
    let [name = '', contact = ''] = parts;
    // одна колонка с почтой или контакт первым — меняем местами
    if (looksContact(name) && contact && !looksContact(contact)) [name, contact] = [contact, name];
    if (!contact && looksContact(name) && name.includes('@') && !name.startsWith('@')) {
      contact = name;
      name = name.split('@')[0].replace(/[._-]+/g, ' ');
    }
    if (/^(имя|фио|name|аты-жөні|аты)$/i.test(name)) { skipped++; continue; }
    name = name.slice(0, 40).trim();
    contact = contact.slice(0, 100).trim();
    if (!name) { skipped++; continue; }
    const key = (contact || name).toLowerCase();
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    rows.push({ name, contact: contact || null });
  }
  return { rows, skipped };
}

async function inviteList(db: DBorTx, groupId: string, skipped?: number): Promise<InviteList> {
  const rows = await db
    .select({ i: groupInvites, joinedName: users.name })
    .from(groupInvites)
    .leftJoin(users, eq(users.id, groupInvites.joinedUserId))
    .where(eq(groupInvites.groupId, groupId))
    .orderBy(groupInvites.createdAt, groupInvites.name);
  const items = rows.map(({ i, joinedName }) => ({
    id: i.id,
    name: i.name,
    contact: i.contact,
    code: i.code,
    joined: !!i.joinedUserId,
    joinedName: i.joinedUserId ? joinedName ?? null : null,
  }));
  return { items, joined: items.filter((x) => x.joined).length, ...(skipped !== undefined ? { skipped } : {}) };
}

groupsRoutes.get('/groups/:id/invites', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  return c.json(await inviteList(db, group.id));
});

groupsRoutes.post('/groups/:id/invites/import', requireAuth, async (c) => {
  const { db, rng, now } = c.get('deps');
  const input = await body(c, InviteImportInput);
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'open') throw conflict('После жеребьёвки вступить уже нельзя', 'already_drawn');
  await rateLimit(db, `invites:${c.get('user').id}`, 30, 3600, now());
  const { rows, skipped } = parseInviteList(input.text);
  const out = await db.transaction(async (tx) => {
    await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, group.id)).for('update');
    const have = await tx
      .select({ name: groupInvites.name, contact: groupInvites.contact, joined: groupInvites.joinedUserId })
      .from(groupInvites)
      .where(eq(groupInvites.groupId, group.id));
    const keys = new Set(have.map((h) => (h.contact || h.name).toLowerCase()));
    const fresh = rows.filter((r) => !keys.has((r.contact || r.name).toLowerCase()));
    if (have.length + fresh.length > INVITES_MAX) {
      throw new HttpError(400, 'validation', `В списке группы может быть не больше ${INVITES_MAX} человек`);
    }
    // вступившие по списку уже среди участников, остальные займут места, когда перейдут по ссылке
    const members = await countMembers(tx, group.id);
    const waiting = have.filter((h) => !h.joined).length + fresh.length;
    if (fresh.length && members + waiting > MEMBERS_MAX) {
      throw conflict(`В группе может быть не больше ${MEMBERS_MAX} участников: сейчас ${members}, ещё ${waiting} в списке ждут вступления. Уберите часть строк`);
    }
    if (fresh.length) {
      await tx.insert(groupInvites).values(fresh.map((r) => ({ groupId: group.id, name: r.name, contact: r.contact, code: personalCode(rng) })));
    }
    return inviteList(tx, group.id, skipped + (rows.length - fresh.length));
  });
  return c.json(out);
});

groupsRoutes.delete('/groups/:id/invites/:inviteId', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const inviteId = c.req.param('inviteId');
  if (!isUuid(inviteId)) throw notFound();
  await db.delete(groupInvites).where(and(eq(groupInvites.id, inviteId), eq(groupInvites.groupId, group.id)));
  return c.json(await inviteList(db, group.id));
});

/** Удаление участника из открытой группы: чистим вишлист и исключения. */
export async function removeMember(tx: DBorTx, groupId: string, userId: string) {
  await tx.delete(wishlistItems).where(and(eq(wishlistItems.groupId, groupId), eq(wishlistItems.userId, userId)));
  await tx.delete(exclusions).where(and(eq(exclusions.groupId, groupId), or(eq(exclusions.userA, userId), eq(exclusions.userB, userId))));
  await tx.delete(deliveryPrefs).where(and(eq(deliveryPrefs.groupId, groupId), eq(deliveryPrefs.userId, userId)));
  await tx.delete(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.userId, userId)));
  // в списке организатора человек снова «ждём»: иначе удалённый из группы числился бы вступившим
  await tx.update(groupInvites).set({ joinedUserId: null, joinedAt: null }).where(and(eq(groupInvites.groupId, groupId), eq(groupInvites.joinedUserId, userId)));
  // бот существует только внутри своей группы — вместе с участием удаляем и его самого
  await tx.delete(users).where(and(eq(users.id, userId), eq(users.isBot, true), eq(users.botGroupId, groupId)));
}

groupsRoutes.delete('/groups/:id/members/:userId', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const target = c.req.param('userId');
  if (!isUuid(target)) throw notFound();
  const { group, isOrganizer } = await loadMember(db, c.req.param('id'), me);
  if (target === me && isOrganizer) throw conflict('Организатор не может выйти из группы — её можно только удалить');
  if (target !== me && !isOrganizer) throw forbidden('Удалять участников может только организатор');
  await forbidDemoMemberRemoval(db, group.id, target);
  await db.transaction(async (tx) => {
    const [g] = await tx.select().from(groups).where(eq(groups.id, group.id)).for('share');
    if (g.status !== 'open') throw conflict('После жеребьёвки состав группы менять нельзя', 'already_drawn');
    if (target !== me) {
      const [m] = await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, target)));
      if (!m) throw notFound();
    }
    await removeMember(tx, group.id, target);
  });
  return c.body(null, 204);
});

// ---------- исключения и жеребьёвка ----------
groupsRoutes.get('/groups/:id/exclusions', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const rows = await db.select().from(exclusions).where(eq(exclusions.groupId, group.id));
  return c.json({ pairs: rows.map((r) => [r.userA, r.userB]) });
});

groupsRoutes.put('/groups/:id/exclusions', requireAuth, async (c) => {
  const input = await body(c, ExclusionsBody);
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const pairs = new Map<string, [string, string]>();
  for (const [a, b] of input.pairs) {
    if (a === b) continue;
    const [x, y] = a < b ? [a, b] : [b, a];
    pairs.set(`${x}|${y}`, [x, y]);
  }
  const ids = [...new Set([...pairs.values()].flat())];
  await db.transaction(async (tx) => {
    const [g] = await tx.select().from(groups).where(eq(groups.id, group.id)).for('share');
    if (g.status !== 'open') throw conflict('После жеребьёвки исключения менять нельзя', 'already_drawn');
    if (ids.length) {
      const found = await tx
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(and(eq(memberships.groupId, group.id), inArray(memberships.userId, ids)));
      // кто-то успел выйти из группы — его пары молча отбрасываем, а не роняем сохранение
      const present = new Set(found.map((f: { userId: string }) => f.userId));
      for (const [k, [x, y]] of pairs) if (!present.has(x) || !present.has(y)) pairs.delete(k);
    }
    await tx.delete(exclusions).where(eq(exclusions.groupId, group.id));
    if (pairs.size) {
      await tx.insert(exclusions).values([...pairs.values()].map(([userA, userB]) => ({ groupId: group.id, userA, userB })));
    }
  });
  return c.json({ pairs: [...pairs.values()] });
});

// Перевыпуск кода приглашения (код утёк не туда). Только организатор и только до жеребьёвки.
groupsRoutes.post('/groups/:id/invite/reset', requireAuth, async (c) => {
  const { db, rng } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'open') throw conflict('После жеребьёвки вступить уже нельзя', 'already_drawn');
  let code = inviteCode(rng);
  for (let i = 0; i < 5; i++) {
    const clash = await db.select({ id: groups.id }).from(groups).where(eq(groups.inviteCode, code));
    if (!clash.length) break;
    code = inviteCode(rng);
  }
  await db.update(groups).set({ inviteCode: code }).where(eq(groups.id, group.id));
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});

groupsRoutes.post('/groups/:id/draw/check', requireAuth, async (c) => {
  const { db, rng } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'open') throw conflict('Жеребьёвка уже проведена', 'already_drawn');
  return c.json(await checkDraw(db, group.id, rng));
});

groupsRoutes.post('/groups/:id/draw', requireAuth, async (c) => {
  const { db, rng, now } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  await runDraw(db, group.id, rng, now());
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});

/** Сколько раз в час можно отменить жеребьёвку в одной группе. */
export const DRAW_CANCEL_PER_HOUR = 5;

groupsRoutes.post('/groups/:id/draw/cancel', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  // раунд атак №41: каждый цикл «провести → отменить» шлёт всем участникам два уведомления в Telegram — без лимита это рассылка спама руками организатора
  await forbidDemoGroupChange(db, group.id);
  await rateLimit(db, `draw-cancel:${group.id}`, DRAW_CANCEL_PER_HOUR, 3600, now());
  await cancelDraw(db, group.id);
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});
