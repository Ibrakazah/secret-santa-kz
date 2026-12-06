// Группа целиком: список моих групп, создание, карточка, правка и удаление.
// Приглашения — invites.ts и inviteList.ts, состав и исключения — members.ts, жеребьёвка — draw.ts.
import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import { GroupInput, PatchGroupInput, type Avatar, type GroupDetail, type GroupSummary } from '../../shared/api.js';
import type { DBorTx } from '../db/index.js';
import { groups, memberships, users } from '../db/schema.js';
import { hasRecipient as hasRecipientFn } from '../pairs/store.js';
import { body, requireAuth, loadMember, loadOrganizer, notFound, conflict, HttpError, rateLimit, todayIn, type AppEnv, type GroupRow } from '../http.js';
import { purgeBots } from '../bots/store.js';
import { forbidDemoGroupChange, forbidDemoGroupDeletion } from '../bots/demoGuard.js';
import { runDueAutoDraws } from '../draw/service.js';
import { revealDue, revealIfDue } from '../pairs/reveal.js';
import { effectiveRevealAt } from '../../shared/time.js';
import { GONE_NAME } from '../pairs/context.js';

export const groupsRoutes = new Hono<AppEnv>();

/** Без похожих символов (0/O, 1/I/L): код диктуют голосом и переписывают с экрана. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function randomCode(rng: () => number, length: number) {
  return Array.from({ length }, () => CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)]).join('');
}

/** Код приглашения группы (6 символов). Пять попыток избежать совпадения; при неудаче спасёт уникальный индекс. */
export async function freshInviteCode(db: DBorTx, rng: () => number) {
  let code = randomCode(rng, 6);
  for (let i = 0; i < 5; i++) {
    const clash = await db.select({ id: groups.id }).from(groups).where(eq(groups.inviteCode, code));
    if (!clash.length) break;
    code = randomCode(rng, 6);
  }
  return code;
}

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
  const [mine] = await db.select().from(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.userId, userId)));
  const hasRecipient = g.status !== 'open' ? await hasRecipientFn(db, groupId, userId) : false;
  return {
    group: serializeGroup(g),
    members: rows.map((r) => ({
      userId: r.userId,
      name: r.ghost ? GONE_NAME : r.name,
      avatar: r.avatar as Avatar, // в базе text, но пишется только из zod-перечня AVATARS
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
  const { db, now } = c.get('deps');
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
    const code = await freshInviteCode(tx, rng);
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
  if (input.drawAt && drawAt.getTime() < now().getTime() - 10 * 60_000) {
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
    const finalRevealAt = effectiveRevealAt({ revealAt: revealAt === undefined ? group.revealAt : revealAt, exchangeDate, tz: group.tz, drawAt, drawnAt: group.drawnAt });
    if (finalRevealAt.getTime() < now().getTime() - 60_000) {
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
  // после жеребьёвки, но до раскрытия группу не трогаем (идёт игра); раскрытие — событие окончено, организатор может прибраться
  if (group.status === 'drawn') throw conflict('Пока пары не раскрыты, группу удалить нельзя: сначала отмените жеребьёвку или дождитесь раскрытия', 'conflict');
  await db.transaction(async (tx) => {
    await tx.delete(groups).where(eq(groups.id, group.id));
    await purgeBots(tx, [group.id]);
  });
  return c.body(null, 204);
});
