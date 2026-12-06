// Вступление по коду: предпросмотр приглашения, вступление и перевыпуск кода группы.
// Код бывает общим (6 символов, у группы) или персональным (8, строка корпоративного списка — inviteList.ts).
import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import type { InvitePreview } from '../../shared/api.js';
import { MEMBERS_MAX } from '../../shared/limits.js';
import type { DBorTx } from '../db/index.js';
import { groups, memberships, users, groupInvites } from '../db/schema.js';
import {
  requireAuth, loadOrganizer, currentUser, notFound, conflict, forbidden, rateLimit, clientIp, countMembers, type AppEnv,
} from '../http.js';
import { freshInviteCode, groupDetail } from './groups.js';

export const invitesRoutes = new Hono<AppEnv>();

const INVITE_NOT_FOUND = 'Приглашение не найдено — проверьте код';
const normCode = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Код группы (6 символов) или персональный код из списка (8): оба ведут в группу. */
async function resolveCode(db: DBorTx, raw: string) {
  const code = normCode(raw);
  if (code.length === 8) {
    const [personal] = await db.select().from(groupInvites).where(eq(groupInvites.code, code));
    if (!personal) return { group: null, personal: null };
    const [g] = await db.select().from(groups).where(eq(groups.id, personal.groupId));
    return { group: g ?? null, personal };
  }
  const [g] = await db.select().from(groups).where(eq(groups.inviteCode, code));
  return { group: g ?? null, personal: null };
}

invitesRoutes.get('/invites/:code', async (c) => {
  const { db, now } = c.get('deps');
  // против перебора кодов: 60 проверок в 10 минут с одного адреса
  await rateLimit(db, `invite:${clientIp(c)}`, 60, 600, now());
  const { group: g, personal } = await resolveCode(db, c.req.param('code'));
  if (!g) throw notFound(INVITE_NOT_FOUND);
  const [org] = await db.select({ name: users.name }).from(users).where(eq(users.id, g.organizerId));
  const memberCount = await countMembers(db, g.id);
  // ручка открыта без входа: участие проверяем, только если сессия есть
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
    memberCount,
    status: g.status,
    isMember,
    personalName: personal?.name ?? null,
  };
  return c.json(out);
});

invitesRoutes.post('/invites/:code/join', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const user = c.get('user');
  // тот же потолок, что у просмотра приглашения: иначе коды перебирались бы через вступление
  await rateLimit(db, `join:${user.id}`, 60, 600, now());
  const groupId = await db.transaction(async (tx) => {
    const { group: found, personal } = await resolveCode(tx, c.req.param('code'));
    if (!found) throw notFound(INVITE_NOT_FOUND);
    // FOR UPDATE, а не SHARE: под SHARE два вступления параллельно увидели бы 499 и оба прошли за потолок
    const [g] = await tx.select().from(groups).where(eq(groups.id, found.id)).for('update');
    const existing = await tx.select().from(memberships).where(and(eq(memberships.groupId, g.id), eq(memberships.userId, user.id)));
    // уже участник (организатор проверяет ссылку, коллега открыл чужую) — чужую строку списка «вступившей» не отмечаем
    if (existing.length) return g.id;
    if (g.status !== 'open') throw conflict('Жеребьёвка уже прошла — вступить нельзя', 'already_drawn');
    // Демо-аккаунты общие (при AUTH_MODE=mock в них входит кто угодно), поэтому демо и настоящие люди в одной группе
    // не смешиваются: иначе посторонний под демо-входом увидел бы получателя-человека, его вишлист и чат.
    const [org] = await tx.select({ isDemo: users.isDemo }).from(users).where(eq(users.id, g.organizerId));
    if (!!org?.isDemo !== user.isDemo) {
      throw forbidden(user.isDemo
        ? 'Демо-аккаунт может вступать только в демо-группы. Войдите под своим именем'
        : 'Это демо-группа: в неё входят только демо-аккаунты');
    }
    if ((await countMembers(tx, g.id)) >= MEMBERS_MAX) {
      throw conflict(`В группе уже ${MEMBERS_MAX} участников — это максимум. Попросите организатора создать ещё одну группу`);
    }
    await tx.insert(memberships).values({ groupId: g.id, userId: user.id });
    // персональная ссылка из списка организатора: строку занимает первый вступивший по ней
    if (personal && !personal.joinedUserId) {
      await tx
        .update(groupInvites)
        .set({ joinedUserId: user.id, joinedAt: new Date() })
        .where(and(eq(groupInvites.id, personal.id), sql`${groupInvites.joinedUserId} is null`));
    }
    return g.id;
  });
  return c.json({ groupId });
});

// Перевыпуск кода приглашения (код утёк не туда). Только организатор и только до жеребьёвки.
invitesRoutes.post('/groups/:id/invite/reset', requireAuth, async (c) => {
  const { db, rng } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'open') throw conflict('После жеребьёвки вступить уже нельзя', 'already_drawn');
  const code = await freshInviteCode(db, rng);
  await db.update(groups).set({ inviteCode: code }).where(eq(groups.id, group.id));
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});
