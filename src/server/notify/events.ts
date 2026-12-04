// События → строки notifications (outbox) в переданной транзакции.
// Получателю НИКОГДА не пишем имя Санты (инвариант №7).
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import type { DBorTx, DB } from '../db/index.js';
import { notifications, users } from '../db/schema.js';

type N = { userId: string; groupId: string | null; kind: string; title: string; body: string; link: string | null; dedupeKey?: string };

async function push(tx: DBorTx, items: N[]) {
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
      link: `/g/${g.id}?tab=give`,
      dedupeKey: `drawn:${g.id}:${userId}`,
    })),
  );
}

/** side: кто получает уведомление — 'receiver' (ему написал Санта) или 'giver' (ему ответил получатель). */
export async function onMessage(
  tx: DBorTx,
  g: { id: string; name: string },
  a: { id: string; giverId: string; receiverId: string },
  fromGiver: boolean,
  receiverName: string,
  now: Date,
) {
  const bucket = Math.floor(now.getTime() / (10 * 60_000));
  if (fromGiver) {
    await push(tx, [{
      userId: a.receiverId,
      groupId: g.id,
      kind: 'message',
      title: 'Тайный Санта написал вам ✉️',
      body: `Новое сообщение от вашего Тайного Санты в группе «${g.name}».`,
      link: `/g/${g.id}?tab=santa`,
      dedupeKey: `msg:${a.id}:r:${bucket}`,
    }]);
  } else {
    await push(tx, [{
      userId: a.giverId,
      groupId: g.id,
      kind: 'message',
      title: `${receiverName} ответил(а) ✉️`,
      body: `Ваш получатель в группе «${g.name}» прислал сообщение.`,
      link: `/g/${g.id}?tab=give`,
      dedupeKey: `msg:${a.id}:g:${bucket}`,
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

export async function onRecipientGone(tx: DBorTx, g: { id: string; name: string }, giverId: string) {
  await push(tx, [{
    userId: giverId,
    groupId: g.id,
    kind: 'gone',
    title: 'Получатель удалил аккаунт',
    body: `Ваш получатель в группе «${g.name}» удалил аккаунт. Свяжитесь с организатором.`,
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
    try {
      await send(chat!, `<b>${escapeHtml(n.title)}</b>\n${escapeHtml(n.body)}`, n.link ? publicUrl + n.link : null);
      await db.update(notifications).set({ tgSentAt: new Date() }).where(eq(notifications.id, n.id));
      sent++;
    } catch {
      await db.update(notifications).set({ tgAttempts: sql`${notifications.tgAttempts} + 1` }).where(eq(notifications.id, n.id));
    }
  }
  return sent;
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
