// Складчина (бонус ТЗ, ADR-37): несколько человек скидываются на крупный подарок. Без платежей — учёт и статусы.
// Анонимность: сбор открывает только Санта своего получателя, но наружу он не виден — у сбора нет поля «кто ведёт»,
// ведущий узнаёт себя по mine=true. Получатель не видит сбор до раскрытия. Имена скинувшихся видит только ведущий.
import { Hono } from 'hono';
import { and, eq, inArray } from 'drizzle-orm';
import { PoolInput, PledgeInput, PoolPaidInput, PoolStatusInput, type Pool, type PoolList } from '../../shared/api.js';
import type { DBorTx } from '../db/index.js';
import { assignments, memberships, poolContributions, pools, users } from '../db/schema.js';
import { body, conflict, isUuid, loadMember, notFound, rateLimit, requireAuth, type AppEnv, type GroupRow } from '../http.js';
import { asGiver } from './store.js';
import { revealIfDue } from './reveal.js';
import { onPoolOpened } from '../notify/events.js';

export const poolsRoutes = new Hono<AppEnv>();

const GONE = { name: 'Участник вышел', avatar: 'gift' as const };
/** ADR-44: ведущий сбора — Санта этого получателя; до раскрытия он не должен узнать, кому дарит. */
const HIDDEN = { name: '', avatar: 'gift' as const, hidden: true };

async function listPools(db: DBorTx, group: GroupRow, me: string): Promise<PoolList> {
  if (group.status === 'open') return { pools: [] };
  const rows = await db
    .select({ p: pools, giverId: assignments.giverId, receiverId: assignments.receiverId })
    .from(pools)
    .innerJoin(assignments, eq(assignments.id, pools.assignmentId))
    .where(eq(pools.groupId, group.id))
    .orderBy(pools.createdAt);
  // получателю сбор не показываем, пока пары не раскрыты: это сюрприз
  const visible = rows.filter((r) => r.receiverId !== me || group.status === 'revealed');
  if (!visible.length) return { pools: [] };
  const ids = visible.map((r) => r.p.id);
  const contrib = await db
    .select({ c: poolContributions, name: users.name, ghost: memberships.ghost })
    .from(poolContributions)
    .innerJoin(users, eq(users.id, poolContributions.userId))
    .leftJoin(memberships, and(eq(memberships.userId, poolContributions.userId), eq(memberships.groupId, group.id)))
    .where(inArray(poolContributions.poolId, ids));
  const receivers = await db
    .select({ id: users.id, name: users.name, avatar: users.avatar, ghost: memberships.ghost })
    .from(users)
    .leftJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.groupId, group.id)))
    .where(inArray(users.id, visible.map((r) => r.receiverId)));
  const card = new Map(receivers.map((u) => [u.id, u.ghost || u.ghost === null ? GONE : { name: u.name, avatar: u.avatar as Pool['receiver']['avatar'] }]));
  return {
    pools: visible.map(({ p, giverId, receiverId }) => {
      const cs = contrib.filter((x) => x.c.poolId === p.id);
      const mine = giverId === me;
      const my = cs.find((x) => x.c.userId === me)?.c;
      return {
        id: p.id,
        receiver: mine && group.status !== 'revealed' ? HIDDEN : card.get(receiverId) ?? GONE,
        title: p.title,
        url: p.url,
        target: p.target,
        pledged: cs.reduce((n, x) => n + x.c.amount, 0),
        paid: cs.filter((x) => x.c.paid).reduce((n, x) => n + x.c.amount, 0),
        contributors: cs.length,
        status: p.status as Pool['status'],
        mine,
        forMe: receiverId === me,
        myAmount: my?.amount ?? 0,
        myPaid: my?.paid ?? false,
        people: mine
          ? cs
              .map((x) => ({ userId: x.c.userId, name: x.ghost ? GONE.name : x.name, amount: x.c.amount, paid: x.c.paid }))
              .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
          : null,
      };
    }),
  };
}

/** Сбор этой группы, видимый мне. Чужой, несуществующий и «свой как получатель» — одинаковый 404. */
async function loadPool(db: DBorTx, group: GroupRow, poolId: string, me: string) {
  if (!isUuid(poolId)) throw notFound();
  const [r] = await db
    .select({ p: pools, giverId: assignments.giverId, receiverId: assignments.receiverId })
    .from(pools)
    .innerJoin(assignments, eq(assignments.id, pools.assignmentId))
    .where(and(eq(pools.id, poolId), eq(pools.groupId, group.id)));
  if (!r || (r.receiverId === me && group.status !== 'revealed')) throw notFound();
  return r;
}

/** Сколько раз в сутки Санта может открыть сбор в одной группе (каждое открытие — уведомление всем, кроме получателя). */
export const POOL_OPENS_PER_DAY = 3;

const drawnOnly = (g: GroupRow) => {
  if (g.status !== 'drawn') throw conflict(g.status === 'open' ? 'Складчина открывается после жеребьёвки' : 'Пары уже раскрыты — сбор закрыт', 'conflict');
};

poolsRoutes.get('/groups/:id/pools', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  return c.json(await listPools(db, group, me));
});

poolsRoutes.post('/groups/:id/pools', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const input = await body(c, PoolInput);
  const { group } = await loadMember(db, c.req.param('id'), me);
  drawnOnly(group);
  await rateLimit(db, `pool:${me}`, 20, 3600, now());
  // «удалить и открыть заново» каждый раз уведомляет всю группу — не больше 3 открытий в сутки на Санту в группе
  await rateLimit(db, `pool-open:${group.id}:${me}`, POOL_OPENS_PER_DAY, 86400, now());
  const a = await asGiver(db, group.id, me);
  if (!a) throw notFound('Сначала нужна жеребьёвка');
  const [rm] = await db.select({ ghost: memberships.ghost }).from(memberships).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, a.receiverId)));
  if (!rm || rm.ghost) throw conflict('Получатель вышел из группы — собирать не для кого', 'conflict');
  await db.transaction(async (tx) => {
    const [made] = await tx
      .insert(pools)
      .values({ groupId: group.id, assignmentId: a.id, title: input.title, url: input.url ?? null, target: input.target })
      .onConflictDoNothing({ target: pools.assignmentId })
      .returning({ id: pools.id });
    if (!made) throw conflict('Сбор для вашего получателя уже открыт', 'conflict');
    // Уведомляем ВСЕХ, кроме получателя, — и самого ведущего тоже: иначе по тому, кому уведомление не пришло, вычислили бы Санту.
    const members = await tx.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.groupId, group.id), eq(memberships.ghost, false)));
    const [rec] = await tx.select({ name: users.name }).from(users).where(eq(users.id, a.receiverId));
    // имя уходит только остальным участникам; ведущему (Санте) — формулировка без имени (ADR-44)
    await onPoolOpened(tx, group, rec?.name ?? 'участника', members.map((m) => m.id).filter((id) => id !== a.receiverId), me);
  });
  return c.json(await listPools(db, group, me), 201);
});

poolsRoutes.post('/groups/:id/pools/:poolId/pledge', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { amount } = await body(c, PledgeInput);
  const { group } = await loadMember(db, c.req.param('id'), me);
  drawnOnly(group);
  const { p, receiverId } = await loadPool(db, group, c.req.param('poolId'), me);
  if (p.status !== 'collecting') throw conflict('Подарок уже куплен — сбор закрыт', 'conflict');
  // получатель ушёл — карточка сбора и так показывает «Участник вышел» всем, отказ ничего нового не выдаёт
  const [rm] = await db.select({ ghost: memberships.ghost }).from(memberships).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, receiverId)));
  if (amount > 0 && (!rm || rm.ghost)) throw conflict('Получатель вышел из группы — собирать не для кого', 'conflict');
  if (amount === 0) {
    // отданные деньги молча не стираем: ведущий отметил «получил», отказ — только через него
    const [mine] = await db.select({ paid: poolContributions.paid }).from(poolContributions).where(and(eq(poolContributions.poolId, p.id), eq(poolContributions.userId, me)));
    if (mine?.paid) throw conflict('Ведущий уже отметил, что вы отдали деньги, — отменить взнос можно только через него', 'conflict');
    await db.delete(poolContributions).where(and(eq(poolContributions.poolId, p.id), eq(poolContributions.userId, me)));
  } else {
    await db
      .insert(poolContributions)
      .values({ poolId: p.id, userId: me, amount })
      // сумма изменилась — прежняя отметка «отдал» к ней не относится
      .onConflictDoUpdate({ target: [poolContributions.poolId, poolContributions.userId], set: { amount, paid: false } });
  }
  return c.json(await listPools(db, group, me));
});

poolsRoutes.post('/groups/:id/pools/:poolId/paid', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const input = await body(c, PoolPaidInput);
  const { group } = await loadMember(db, c.req.param('id'), me);
  const { p, giverId } = await loadPool(db, group, c.req.param('poolId'), me);
  if (giverId !== me) throw notFound();
  const hit = await db
    .update(poolContributions)
    .set({ paid: input.paid })
    .where(and(eq(poolContributions.poolId, p.id), eq(poolContributions.userId, input.userId)))
    .returning({ id: poolContributions.userId });
  if (!hit.length) throw notFound('Этот участник не скидывался');
  return c.json(await listPools(db, group, me));
});

poolsRoutes.post('/groups/:id/pools/:poolId/status', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const input = await body(c, PoolStatusInput);
  const { group } = await loadMember(db, c.req.param('id'), me);
  drawnOnly(group);
  const { p, giverId } = await loadPool(db, group, c.req.param('poolId'), me);
  if (giverId !== me) throw notFound();
  await db.update(pools).set({ status: input.status }).where(eq(pools.id, p.id));
  return c.json(await listPools(db, group, me));
});

poolsRoutes.delete('/groups/:id/pools/:poolId', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  drawnOnly(group);
  const { p, giverId } = await loadPool(db, group, c.req.param('poolId'), me);
  if (giverId !== me) throw notFound();
  await db.delete(pools).where(eq(pools.id, p.id));
  return c.json(await listPools(db, group, me));
});
