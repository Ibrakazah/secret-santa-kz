// События → строки notifications (outbox) в переданной транзакции.
// Получателю НИКОГДА не пишем имя Санты (инвариант №7).
import { and, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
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

/**
 * Пары сменились (новая жеребьёвка или отмена): уведомления о прошлых парах устарели —
 * «жеребьёвка прошла», «отменили», сообщения старых чатов. Убираем их, чтобы колокольчик не копил
 * по уведомлению на каждую перепробу и в Telegram не ушло то, что уже неправда.
 */
async function dropStale(tx: DBorTx, groupId: string) {
  await tx
    .delete(notifications)
    .where(
      and(
        eq(notifications.groupId, groupId),
        or(
          // о прошлых парах и их чатах (чаты при отмене удаляются) — даже прочитанные: ссылки ведут в пустоту
          inArray(notifications.kind, ['drawn', 'message', 'gone', 'pool', 'parcel', 'parcel_got']),
          // «жеребьёвку отменили» — история; убираем только непрочитанные, чтобы не копились
          and(eq(notifications.kind, 'draw_cancelled'), isNull(notifications.readAt)),
        ),
      ),
    );
}

export async function onDrawn(tx: DBorTx, g: { id: string; name: string }, memberIds: string[]) {
  await dropStale(tx, g.id);
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'drawn',
      title: 'Жеребьёвка прошла',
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
      title: 'Тайный Санта написал вам',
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
      title: `${receiverName} ответил(а)`,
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
  const title = kind === 'manual' ? 'Напоминание от организатора' : kind === 'd0' ? 'Сегодня день вручения!' : 'Скоро вручение подарков';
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
      title: 'Раскрытие! Кто чей Санта',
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
    title: 'Автожеребьёвка не прошла',
    body: `Группа «${g.name}»: ${reason} Автожеребьёвка выключена — проведите жеребьёвку вручную.`,
    link: `/g/${g.id}`,
    dedupeKey: `autodraw_fail:${g.id}:${Date.now()}`,
  }]);
}

export async function onDrawCancelled(tx: DBorTx, g: { id: string; name: string }, memberIds: string[]) {
  await dropStale(tx, g.id);
  const stamp = Date.now();
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'draw_cancelled',
      title: 'Жеребьёвку проведут заново',
      body: `Организатор группы «${g.name}» отменил жеребьёвку. Скоро будут новые пары — прежние больше не действуют.`,
      link: `/g/${g.id}`,
      dedupeKey: `undraw:${g.id}:${userId}:${stamp}`,
    })),
  );
}

/** Открыт сбор-складчина. Кто ведёт — не пишем: это Санта получателя. */
export async function onPoolOpened(tx: DBorTx, g: { id: string; name: string }, receiverName: string, memberIds: string[]) {
  const stamp = Date.now();
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'pool',
      title: 'Складчина на подарок 🎁',
      body: `В группе «${g.name}» собирают на подарок для ${receiverName}. Можно скинуться — получатель не узнает до раскрытия.`,
      link: `/g/${g.id}/give`,
      dedupeKey: `pool:${g.id}:${userId}:${stamp}`,
    })),
  );
}

/** Санта отправил посылку — получателю, без имени отправителя. */
export async function onParcelSent(tx: DBorTx, g: { id: string; name: string }, receiverId: string, edited: boolean) {
  await push(tx, [{
    userId: receiverId,
    groupId: g.id,
    kind: 'parcel',
    title: edited ? 'Санта обновил данные посылки 📦' : 'Тайный Санта отправил вам подарок 📦',
    body: `Группа «${g.name}»: где забрать и код — во вкладке «Мой Санта».`,
    link: `/g/${g.id}/santa`,
  }]);
}

/** Получатель забрал посылку — его Санте. */
export async function onParcelReceived(tx: DBorTx, g: { id: string; name: string }, giverId: string) {
  await push(tx, [{
    userId: giverId,
    groupId: g.id,
    kind: 'parcel_got',
    title: 'Подарок забрали 🎉',
    body: `Ваш получатель в группе «${g.name}» забрал посылку.`,
    link: `/g/${g.id}/give`,
  }]);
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

/** Сколько досылка может работать за один вызов: функция на Vercel живёт 10 с, waitUntil — в том же лимите. */
export const OUTBOX_BUDGET_MS = 6000;
/** Через сколько «забранное», но не подтверждённое уведомление снова считается неотправленным (функцию могли убить). */
export const OUTBOX_LEASE_MS = 60_000;
const OUTBOX_CONCURRENCY = 5;
// Аренда хранится в том же tg_sent_at, без новой колонки: «забранное» = метка далеко в будущем (момент забора + 100 лет).
// Подтверждённая отправка ставит настоящее время. Так строки, забранные убитой функцией, не теряются навсегда.
const LEASE_SHIFT_MS = 100 * 365 * 86400_000;

/**
 * Досылка outbox в Telegram. Возвращает число отправленных.
 * Не дольше budgetMs; параллельно до 5 отправок; каждое уведомление сначала берётся «в аренду» атомарно,
 * поэтому параллельные досылки (после запроса, ленивый тик, cron) не отправят его дважды, а аренда,
 * не подтверждённая за OUTBOX_LEASE_MS, снова становится доступной.
 */
export async function flushOutbox(
  db: DB,
  send: ((chatId: number, text: string, link: string | null) => Promise<void>) | null,
  publicUrl: string,
  opts: { budgetMs?: number; now?: () => Date } = {},
) {
  if (!send) return 0;
  const clock = opts.now ?? (() => new Date());
  const startedAt = Date.now();
  const deadline = startedAt + (opts.budgetMs ?? OUTBOX_BUDGET_MS);
  const t0 = clock().getTime();
  // аренда протухла, если взята раньше, чем OUTBOX_LEASE_MS назад
  const staleBefore = new Date(t0 - OUTBOX_LEASE_MS + LEASE_SHIFT_MS);
  const leased = new Date(t0 + LEASE_SHIFT_MS / 2);
  const available = or(isNull(notifications.tgSentAt), and(gt(notifications.tgSentAt, leased), lt(notifications.tgSentAt, staleBefore)));
  const pending = await db
    .select({ n: notifications, chat: users.tgChatId })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))
    .where(and(available, lt(notifications.tgAttempts, 5), sql`${users.tgChatId} is not null`))
    .limit(50);
  let sent = 0;
  let next = 0;
  const worker = async () => {
    while (next < pending.length && Date.now() < deadline) {
      const { n, chat } = pending[next++];
      const lease = new Date(clock().getTime() + (Date.now() - startedAt) + LEASE_SHIFT_MS);
      // попытка считается при заборе: уведомление, на котором функция каждый раз умирает, не крутится вечно
      const claimed = await db
        .update(notifications)
        .set({ tgSentAt: lease, tgAttempts: sql`${notifications.tgAttempts} + 1` })
        .where(and(eq(notifications.id, n.id), available, lt(notifications.tgAttempts, 5)))
        .returning({ id: notifications.id });
      if (!claimed.length) continue;
      const left = deadline - Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const outcome = await Promise.race([
        send(chat!, `<b>${escapeHtml(n.title)}</b>\n${escapeHtml(n.body)}`, n.link ? publicUrl + n.link : null).then(
          () => 'ok' as const,
          () => 'fail' as const,
        ),
        new Promise<'late'>((res) => (timer = setTimeout(() => res('late'), Math.max(left, 0)))),
      ]).finally(() => clearTimeout(timer));
      const mine = and(eq(notifications.id, n.id), eq(notifications.tgSentAt, lease));
      if (outcome === 'ok') {
        await db.update(notifications).set({ tgSentAt: new Date() }).where(mine);
        sent++;
      } else if (outcome === 'fail') {
        await db.update(notifications).set({ tgSentAt: null }).where(mine);
      }
      // 'late': не знаем, дошло ли — аренду не трогаем, через OUTBOX_LEASE_MS уведомление попробуют снова
    }
  };
  await Promise.all(Array.from({ length: Math.min(OUTBOX_CONCURRENCY, pending.length) }, worker));
  return sent;
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
