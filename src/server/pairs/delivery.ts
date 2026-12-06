// Анонимная доставка (бонус ТЗ, ADR-38): даритель не знает адрес получателя, но может отправить подарок.
// Получатель указывает не дом, а пункт выдачи или постамат (публичное место) — его видит только его Санта.
// Санта заказывает подарок туда и оставляет код получения; получатель видит посылку без имени отправителя.
// Никто, кроме этой пары, ничего о доставке не видит; пункт выдачи стирается при раскрытии.
import { Hono } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { DeliveryPrefInput, ParcelInput, type DeliveryPref, type DeliveryState, type Parcel } from '../../shared/api.js';
import type { DBorTx } from '../db/index.js';
import { deliveryPrefs, memberships, parcels } from '../db/schema.js';
import { body, conflict, loadMember, notFound, rateLimit, requireAuth, type AppEnv, type GroupRow } from '../http.js';
import { asGiver, asReceiver } from './store.js';
import { revealIfDue } from './reveal.js';
import { redactForGroup } from './redact.js';
import { onParcelReceived, onParcelSent } from '../notify/events.js';

export const deliveryRoutes = new Hono<AppEnv>();

const pref = (r: typeof deliveryPrefs.$inferSelect | undefined): DeliveryPref | null =>
  r ? { city: r.city, point: r.point, note: r.note } : null;
const parcel = (r: typeof parcels.$inferSelect | undefined): Parcel | null =>
  r ? { place: r.place, code: r.code, note: r.note, sentAt: r.sentAt.toISOString(), receivedAt: r.receivedAt?.toISOString() ?? null } : null;

async function prefOf(db: DBorTx, groupId: string, userId: string) {
  const [r] = await db.select().from(deliveryPrefs).where(and(eq(deliveryPrefs.groupId, groupId), eq(deliveryPrefs.userId, userId)));
  return r;
}

async function receiverGone(db: DBorTx, groupId: string, userId: string) {
  const [m] = await db.select({ ghost: memberships.ghost }).from(memberships).where(and(eq(memberships.groupId, groupId), eq(memberships.userId, userId)));
  return !m || m.ghost;
}

async function state(db: DBorTx, group: GroupRow, me: string): Promise<DeliveryState> {
  const mine = pref(await prefOf(db, group.id, me));
  if (group.status === 'open') return { mine, recipient: null, sent: null, incoming: null };
  const give = await asGiver(db, group.id, me);
  const get = await asReceiver(db, group.id, me);
  let recipient: DeliveryPref | null = null;
  let sent: Parcel | null = null;
  if (give) {
    // ушедшему получателю отправлять некуда — его пункт выдачи не показываем
    if (!(await receiverGone(db, group.id, give.receiverId))) recipient = pref(await prefOf(db, group.id, give.receiverId));
    // ADR-44: до раскрытия Санта не знает, кому дарит — имя/контакт в заметке к пункту выдачи маскируем, как в чате
    if (recipient?.note && group.status !== 'revealed') recipient = { ...recipient, note: (await redactForGroup(db, group.id, recipient.note)).text };
    sent = parcel((await db.select().from(parcels).where(eq(parcels.assignmentId, give.id)))[0]);
  }
  const incoming = get ? parcel((await db.select().from(parcels).where(eq(parcels.assignmentId, get.id)))[0]) : null;
  return { mine, recipient, sent, incoming };
}

deliveryRoutes.get('/groups/:id/delivery', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  return c.json(await state(db, group, me));
});

/** Мой пункт выдачи. После раскрытия не принимаем: подарки уже вручены, а адрес мы стёрли. */
deliveryRoutes.put('/groups/:id/delivery/me', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const input = await body(c, DeliveryPrefInput);
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  if (group.status === 'revealed') throw conflict('Пары уже раскрыты — доставка больше не нужна', 'conflict');
  await rateLimit(db, `delivery:${me}`, 30, 3600, now());
  const row = { city: input.city, point: input.point, note: input.note || null, updatedAt: now() };
  await db
    .insert(deliveryPrefs)
    .values({ groupId: group.id, userId: me, ...row })
    .onConflictDoUpdate({ target: [deliveryPrefs.groupId, deliveryPrefs.userId], set: row });
  return c.json(await state(db, group, me));
});

deliveryRoutes.delete('/groups/:id/delivery/me', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  await db.delete(deliveryPrefs).where(and(eq(deliveryPrefs.groupId, group.id), eq(deliveryPrefs.userId, me)));
  return c.json(await state(db, group, me));
});

/** Санта: «отправил, забрать там-то, код такой-то». Повторный вызов правит данные. */
deliveryRoutes.post('/groups/:id/delivery/parcel', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const input = await body(c, ParcelInput);
  const { group } = await loadMember(db, c.req.param('id'), me);
  if (group.status !== 'drawn') throw conflict(group.status === 'open' ? 'Отправить подарок можно после жеребьёвки' : 'Пары уже раскрыты', 'conflict');
  await rateLimit(db, `parcel:${me}`, 20, 3600, now());
  const a = await asGiver(db, group.id, me);
  if (!a) throw notFound();
  // Записка от Санты чистится так же, как чат: имя или контакт выдали бы отправителя. Код и пункт не трогаем —
  // в них цифры, которые маскировка приняла бы за телефон.
  const note = input.note ? (await redactForGroup(db, group.id, input.note)).text : null;
  const row = { place: input.place, code: input.code || null, note: note || null };
  if (await receiverGone(db, group.id, a.receiverId)) throw conflict('Получатель вышел из группы — отправлять некому', 'conflict');
  await db.transaction(async (tx) => {
    const [old] = await tx.select({ at: parcels.receivedAt }).from(parcels).where(eq(parcels.assignmentId, a.id));
    if (old?.at) throw conflict('Получатель уже забрал посылку', 'conflict');
    // условный upsert: если получатель успел нажать «Забрал(а)» между чтением и записью, код не вернётся
    const done = await tx
      .insert(parcels)
      .values({ assignmentId: a.id, groupId: group.id, ...row, sentAt: now() })
      .onConflictDoUpdate({ target: parcels.assignmentId, set: row, where: isNull(parcels.receivedAt) })
      .returning({ id: parcels.assignmentId });
    if (!done.length) throw conflict('Получатель уже забрал посылку', 'conflict');
    // отправил посылку — значит, купил: та же отметка, что переключатель «Подарок куплен»
    await tx.update(memberships).set({ bought: true }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
    await onParcelSent(tx, group, a.receiverId, !!old);
  });
  return c.json(await state(db, group, me));
});

deliveryRoutes.delete('/groups/:id/delivery/parcel', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  // после раскрытия посылку не отозвать: у получателя пропала бы ещё не забранная посылка с кодом (как и отправка — только до раскрытия)
  if (group.status !== 'drawn') throw conflict(group.status === 'open' ? 'Посылки ещё нет' : 'Пары уже раскрыты', 'conflict');
  const a = await asGiver(db, group.id, me);
  if (!a) throw notFound();
  // забранную посылку не стереть: у получателя пропала бы отметка «Вы забрали», а повторная отправка дала бы второе уведомление
  const [p] = await db.select({ at: parcels.receivedAt }).from(parcels).where(eq(parcels.assignmentId, a.id));
  if (p?.at) throw conflict('Получатель уже забрал посылку', 'conflict');
  await db.delete(parcels).where(eq(parcels.assignmentId, a.id));
  return c.json(await state(db, group, me));
});

/** Получатель: «забрал(а)». Код больше не нужен — стираем; Санте приходит уведомление. Работает и после раскрытия. */
deliveryRoutes.post('/groups/:id/delivery/received', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group } = await loadMember(db, c.req.param('id'), me);
  const a = await asReceiver(db, group.id, me);
  if (!a) throw notFound();
  await db.transaction(async (tx) => {
    const done = await tx
      .update(parcels)
      .set({ receivedAt: now(), code: null })
      .where(and(eq(parcels.assignmentId, a.id), isNull(parcels.receivedAt)))
      .returning({ id: parcels.assignmentId });
    if (done.length) {
      // забрал посылку — значит, подарок у него: та же отметка, что переключатель «Подарок получен»
      await tx.update(memberships).set({ received: true }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
      // ушедшему Санте уведомление не пишем: войти и прочитать его некому
      if (await receiverGone(tx, group.id, a.giverId)) return;
      return onParcelReceived(tx, group, a.giverId);
    }
    // повторное нажатие — не ошибка и не второе уведомление; посылки нет совсем — 404
    const [any] = await tx.select({ id: parcels.assignmentId }).from(parcels).where(eq(parcels.assignmentId, a.id));
    if (!any) throw notFound('Посылки нет');
  });
  return c.json(await state(db, group, me));
});
