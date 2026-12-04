import { Hono } from 'hono';
import { and, eq, or, sql, inArray } from 'drizzle-orm';
import {
  GroupInput, PatchGroupInput, ExclusionsBody,
  type GroupDetail, type GroupSummary, type InvitePreview,
} from '../../shared/api.js';
import type { DB, DBorTx } from '../db/index.js';
import { groups, memberships, users, exclusions, wishlistItems } from '../db/schema.js';
import { hasRecipient as hasRecipientFn } from '../pairs/store.js';
import {
  body, requireAuth, loadMember, loadOrganizer, currentUser, notFound, conflict, forbidden, HttpError,
  isUuid, rateLimit, clientIp, todayIn, type AppEnv, type GroupRow,
} from '../http.js';
import { purgeBots } from '../bots/store.js';
import { forbidDemoGroupDeletion, forbidDemoMemberRemoval } from '../bots/demoGuard.js';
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
  if (group.status === 'open' && group.autoDraw && group.drawAt.getTime() <= now().getTime()) {
    await runDueAutoDraws(db, rng, now());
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
  if (group.status === 'open' && exchangeDate < todayIn(group.tz, drawAt)) {
    throw new HttpError(400, 'validation', 'Дата вручения не может быть раньше жеребьёвки');
  }
  const { revealAt: revealInput, ...rest } = input;
  let revealAt: Date | null | undefined;
  if (revealInput === null) revealAt = null; // вернуть значение по умолчанию (12:00 дня вручения)
  else if (revealInput) {
    revealAt = new Date(revealInput);
    assertRevealAt(revealAt, drawAt, now());
  } else if (input.drawAt && group.revealAt && group.revealAt.getTime() < drawAt.getTime()) {
    // жеребьёвку перенесли позже уже выбранного времени раскрытия — так же нельзя, как и при создании
    throw new HttpError(400, 'validation', 'Раскрытие не может быть раньше жеребьёвки. Выберите время раскрытия позже или сбросьте его.');
  }
  if (group.status === 'drawn' && (input.exchangeDate || revealInput === null)) {
    // после жеребьёвки дата вручения не может уходить в прошлое, а итоговое время раскрытия — быть уже прошедшим
    if (exchangeDate < todayIn(group.tz, now())) throw new HttpError(400, 'validation', 'Дата вручения уже прошла');
    const eff = effectiveRevealAt({ revealAt: revealAt === undefined ? group.revealAt : revealAt, exchangeDate, tz: group.tz, drawAt });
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
  const [g] = await db.select().from(groups).where(eq(groups.inviteCode, normCode(c.req.param('code'))));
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
  };
  return c.json(out);
});

groupsRoutes.post('/invites/:code/join', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const userId = c.get('user').id;
  const groupId = await db.transaction(async (tx) => {
    const [g] = await tx.select().from(groups).where(eq(groups.inviteCode, normCode(c.req.param('code')))).for('share');
    if (!g) throw notFound('Приглашение не найдено — проверьте код');
    const existing = await tx.select().from(memberships).where(and(eq(memberships.groupId, g.id), eq(memberships.userId, userId)));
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
    await tx.insert(memberships).values({ groupId: g.id, userId });
    return g.id;
  });
  return c.json({ groupId });
});

/** Удаление участника из открытой группы: чистим вишлист и исключения. */
export async function removeMember(tx: DBorTx, groupId: string, userId: string) {
  await tx.delete(wishlistItems).where(and(eq(wishlistItems.groupId, groupId), eq(wishlistItems.userId, userId)));
  await tx.delete(exclusions).where(and(eq(exclusions.groupId, groupId), or(eq(exclusions.userA, userId), eq(exclusions.userB, userId))));
  await tx.delete(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.userId, userId)));
  // бот существует только внутри своей группы — вместе с участием удаляем и его самого
  await tx.delete(users).where(and(eq(users.id, userId), eq(users.isBot, true), eq(users.botGroupId, groupId)));
}

groupsRoutes.delete('/groups/:id/members/:userId', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const target = c.req.param('userId');
  if (!isUuid(target)) throw notFound();
  const { group, isOrganizer } = await loadMember(db, c.req.param('id'), me);
  if (target === me && isOrganizer) throw conflict('Организатор не может выйти из группы — удалите группу или передайте её');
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

groupsRoutes.post('/groups/:id/draw/cancel', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  await cancelDraw(db, group.id);
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});
