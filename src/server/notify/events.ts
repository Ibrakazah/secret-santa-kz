// События → строки notifications (outbox) в переданной транзакции.
// Получателю НИКОГДА не пишем имя Санты (инвариант №7).
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import type { DBorTx, DB } from '../db/index.js';
import { notifications, users } from '../db/schema.js';
import { botIdsAmong } from '../bots/store.js';

type N = { userId: string; groupId: string | null; kind: string; title: string; body: string; link: string | null; dedupeKey?: string; createdAt?: Date };

async function push(tx: DBorTx, items: N[]) {
  // ботам уведомления не нужны: они не входят в приложение и не получают Telegram
  const bots = await botIdsAmong(tx, [...new Set(items.map((n) => n.userId))]);
  items = items.filter((n) => !bots.has(n.userId));
  if (!items.length) return;
  await tx
    .insert(notifications)
    .values(items.map((n) => ({ ...n, dedupeKey: n.dedupeKey ?? null })))
    .onConflictDoNothing({ target: notifications.dedupeKey });
}

const fmtDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
};

export async function onDrawn(tx: DBorTx, g: { id: string; name: string }, memberIds: string[]) {
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'drawn',
      title: 'Жеребьёвка прошла 🎲',
      body: `В группе «${g.name}» определились пары — посмотрите, кому вы дарите подарок.`,
      link: `/g/${g.id}/give`,
      // жеребьёвку можно отменить и провести заново — тогда снова нужно уведомить
      dedupeKey: `drawn:${g.id}:${userId}:${Date.now()}`,
    })),
  );
}

/**
 * Новое сообщение в анонимном чате. Не спамим: если у адресата уже висит непрочитанное уведомление
 * об этом треде за последние 10 минут — новое не создаём. Прочитал — следующее сообщение снова уведомит.
 */
export async function onMessage(
  tx: DBorTx,
  g: { id: string; name: string },
  a: { id: string; giverId: string; receiverId: string },
  fromGiver: boolean,
  receiverName: string,
  now: Date,
) {
  const to = fromGiver ? a.receiverId : a.giverId;
  const dir = fromGiver ? 'r' : 'g';
  const [pending] = await tx
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, to),
        isNull(notifications.readAt),
        sql`${notifications.dedupeKey} like ${`msg:${a.id}:${dir}:%`}`,
        sql`${notifications.createdAt} > ${new Date(now.getTime() - 10 * 60_000)}`,
      ),
    )
    .limit(1);
  if (pending) return;
  const key = `msg:${a.id}:${dir}:${now.getTime()}`;
  if (fromGiver) {
    await push(tx, [{
      userId: a.receiverId,
      groupId: g.id,
      kind: 'message',
      title: 'Тайный Санта написал вам ✉️',
      body: `Новое сообщение от вашего Тайного Санты в группе «${g.name}».`,
      link: `/g/${g.id}/chat?side=santa`,
      dedupeKey: key,
      createdAt: now,
    }]);
  } else {
    await push(tx, [{
      userId: a.giverId,
      groupId: g.id,
      kind: 'message',
      title: `${receiverName} ответил(а) ✉️`,
      body: `Ваш получатель в группе «${g.name}» прислал сообщение.`,
      link: `/g/${g.id}/chat?side=recipient`,
      dedupeKey: key,
      createdAt: now,
    }]);
  }
}

export async function onReminder(
  tx: DBorTx,
  g: { id: string; name: string; exchangeDate: string },
  memberIds: string[],
  kind: 'd3' | 'd1' | 'd0' | 'manual',
  dedupeSuffix: string,
) {
  const when = { d3: 'через 3 дня', d1: 'завтра', d0: 'сегодня', manual: fmtDate(g.exchangeDate) }[kind];
  const title = kind === 'manual' ? 'Напоминание от организатора 🔔' : kind === 'd0' ? 'Сегодня день вручения! 🎁' : 'Скоро вручение подарков 🎄';
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'reminder',
      title,
      body: `Вручение подарков в группе «${g.name}» — ${when}. Не забудьте отметить «подарок куплен».`,
      link: `/g/${g.id}`,
      dedupeKey: `remind:${g.id}:${kind}:${dedupeSuffix}:${userId}`,
    })),
  );
}

/** Все пары раскрыты (в назначенное время или по кнопке организатора): одно уведомление каждому участнику. */
export async function onRevealed(tx: DBorTx, g: { id: string; name: string }, memberIds: string[]) {
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'reveal',
      title: 'Раскрытие! Кто чей Санта 🎅',
      body: `Сейчас раскроются все пары в группе «${g.name}» — загляните, кто был вашим Тайным Сантой.`,
      link: `/g/${g.id}/reveal`,
      dedupeKey: `reveal:${g.id}:${userId}`,
    })),
  );
}

export async function onAutodrawFail(tx: DBorTx, g: { id: string; name: string; organizerId: string }, reason: string) {
  await push(tx, [{
    userId: g.organizerId,
    groupId: g.id,
    kind: 'autodraw_fail',
    title: 'Автожеребьёвка не прошла ⚠️',
    body: `Группа «${g.name}»: ${reason} Автожеребьёвка выключена — проведите жеребьёвку вручную.`,
    link: `/g/${g.id}`,
    dedupeKey: `autodraw_fail:${g.id}:${Date.now()}`,
  }]);
}

export async function onDrawCancelled(tx: DBorTx, g: { id: string; name: string }, memberIds: string[]) {
  const stamp = Date.now();
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'draw_cancelled',
      title: 'Жеребьёвку проведут заново 🔄',
      body: `Организатор группы «${g.name}» отменил жеребьёвку. Скоро будут новые пары — прежние больше не действуют.`,
      link: `/g/${g.id}`,
      dedupeKey: `undraw:${g.id}:${userId}:${stamp}`,
    })),
  );
}

export async function onRecipientGone(tx: DBorTx, g: { id: string; name: string }, giverId: string) {
  await push(tx, [{
    userId: giverId,
    groupId: g.id,
    kind: 'gone',
    title: 'Получатель удалил аккаунт',
    body: `Ваш получатель в группе «${g.name}» удалил аккаунт. Организатор может провести жеребьёвку заново.`,
    link: `/g/${g.id}`,
  }]);
}

/** Досылка outbox в Telegram. Возвращает число отправленных. */
export async function flushOutbox(db: DB, send: ((chatId: number, text: string, link: string | null) => Promise<void>) | null, publicUrl: string) {
  if (!send) return 0;
  const pending = await db
    .select({ n: notifications, chat: users.tgChatId })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))
    .where(and(isNull(notifications.tgSentAt), lt(notifications.tgAttempts, 5), sql`${users.tgChatId} is not null`))
    .limit(50);
  let sent = 0;
  for (const { n, chat } of pending) {
    // Сначала «забираем» уведомление атомарно: параллельные досылки (после запроса, ленивый тик, cron) не отправят его дважды.
    const claimed = await db
      .update(notifications)
      .set({ tgSentAt: new Date() })
      .where(and(eq(notifications.id, n.id), isNull(notifications.tgSentAt)))
      .returning({ id: notifications.id });
    if (!claimed.length) continue;
    try {
      await send(chat!, `<b>${escapeHtml(n.title)}</b>\n${escapeHtml(n.body)}`, n.link ? publicUrl + n.link : null);
      sent++;
    } catch {
      await db.update(notifications).set({ tgSentAt: null, tgAttempts: sql`${notifications.tgAttempts} + 1` }).where(eq(notifications.id, n.id));
    }
  }
  return sent;
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
