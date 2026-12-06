// События → строки notifications (outbox) в переданной транзакции.
// Получателю никогда не пишем имя Санты (инвариант №7).
import { and, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { DBorTx, DB } from '../db/index.js';
import { notifications, users } from '../db/schema.js';
import type { Lang } from '../../shared/api.js';
import { asLang, sx } from '../i18n.js';

type Var = string | number | ((l: Lang) => string);
/** title и body — русские шаблоны (ключи перевода из server/i18n.ts); переводятся на язык каждого получателя при записи. */
type N = { userId: string; groupId: string | null; kind: string; title: string; body: string; vars?: Record<string, Var>; link: string | null; dedupeKey?: string; createdAt?: Date };

async function push(tx: DBorTx, items: N[]) {
  const ids = [...new Set(items.map((n) => n.userId))];
  if (!ids.length) return;
  const rows = await tx.select({ id: users.id, isBot: users.isBot, lang: users.lang }).from(users).where(inArray(users.id, ids));
  const who = new Map(rows.map((r) => [r.id, r]));
  // ботам уведомления не нужны: они не входят в приложение и не получают Telegram
  items = items.filter((n) => who.get(n.userId) && !who.get(n.userId)!.isBot);
  if (!items.length) return;
  await tx
    .insert(notifications)
    .values(
      items.map(({ vars, ...n }) => {
        const l = asLang(who.get(n.userId)!.lang);
        const i18n = Object.fromEntries(
          LANGS.map((x) => {
            const v = vars && Object.fromEntries(Object.entries(vars).map(([k, val]) => [k, typeof val === 'function' ? val(x) : val]));
            return [x, { title: sx(x, n.title, v), body: sx(x, n.body, v) }];
          }),
        ) as Record<Lang, { title: string; body: string }>;
        // title/body — на языке получателя на момент записи: их же получает Telegram
        return { ...n, title: i18n[l].title, body: i18n[l].body, i18n, dedupeKey: n.dedupeKey ?? null };
      }),
    )
    .onConflictDoNothing({ target: notifications.dedupeKey });
}

const LANGS: Lang[] = ['ru', 'kk', 'en'];
const LOCALE: Record<Lang, string> = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-GB' };
const fmtDate = (d: string, l: Lang) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString(LOCALE[l], { day: 'numeric', month: 'long', timeZone: 'UTC' });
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
          inArray(notifications.kind, ['drawn', 'message', 'gone', 'pool', 'parcel', 'parcel_got', 'elf_ask', 'elf_report']),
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
      body: 'В группе «{group}» определились пары — откройте вишлист своего получателя. Кто он — тайна до раскрытия.',
      vars: { group: g.name },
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
      body: 'Новое сообщение от вашего Тайного Санты в группе «{group}».',
      vars: { group: g.name },
      link: `/g/${g.id}/chat?side=santa`,
      dedupeKey: key,
      createdAt: now,
    }]);
  } else {
    await push(tx, [{
      userId: a.giverId,
      groupId: g.id,
      kind: 'message',
      // ADR-44: имя получателя Санте до раскрытия не называем
      title: 'Ваш получатель ответил(а)',
      body: 'Ваш получатель в группе «{group}» прислал сообщение.',
      vars: { group: g.name },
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
  const when = (l: Lang) => (kind === 'manual' ? fmtDate(g.exchangeDate, l) : sx(l, { d3: 'через 3 дня', d1: 'завтра', d0: 'сегодня' }[kind]));
  const title = kind === 'manual' ? 'Напоминание от организатора' : kind === 'd0' ? 'Сегодня день вручения!' : 'Скоро вручение подарков';
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'reminder',
      title,
      body: 'Вручение подарков в группе «{group}» — {when}. Не забудьте отметить «подарок куплен».',
      vars: { group: g.name, when },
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
      body: 'Сейчас раскроются все пары в группе «{group}» — загляните, кто был вашим Тайным Сантой.',
      vars: { group: g.name },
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
    body: 'Группа «{group}»: {reason}. Автожеребьёвка выключена — проведите жеребьёвку вручную.',
    vars: { group: g.name, reason: (l: Lang) => sx(l, reason) },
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
      body: 'Организатор группы «{group}» отменил жеребьёвку. Скоро будут новые пары — прежние больше не действуют.',
      vars: { group: g.name },
      link: `/g/${g.id}`,
      dedupeKey: `undraw:${g.id}:${userId}:${stamp}`,
    })),
  );
}

/** Открыт сбор-складчина. Кто ведёт — не пишем: это Санта получателя. */
export async function onPoolOpened(tx: DBorTx, g: { id: string; name: string }, receiverName: string, memberIds: string[], leaderId?: string) {
  const stamp = Date.now();
  await push(
    tx,
    memberIds.map((userId) => ({
      userId,
      groupId: g.id,
      kind: 'pool',
      title: 'Складчина на подарок 🎁',
      // ведущему — своя формулировка и без имени (ADR-44: Санта не знает, кому дарит, до раскрытия): «можно скинуться» про его же сбор нелепо, а отсутствие уведомления выдало бы Санту
      body: userId === leaderId
        ? 'Вы открыли сбор на подарок для вашего получателя в группе «{group}». Остальные участники смогут скинуться.'
        : 'В группе «{group}» собирают на подарок для {name}. Можно скинуться — получатель не узнает до раскрытия.',
      vars: { group: g.name, name: receiverName },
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
    body: 'Группа «{group}»: где забрать и код — во вкладке «Мой Санта».',
    vars: { group: g.name },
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
    body: 'Ваш получатель в группе «{group}» забрал посылку.',
    vars: { group: g.name },
    link: `/g/${g.id}/give`,
  }]);
}

export async function onRecipientGone(tx: DBorTx, g: { id: string; name: string }, giverId: string) {
  await push(tx, [{
    userId: giverId,
    groupId: g.id,
    kind: 'gone',
    title: 'Получатель удалил аккаунт',
    body: 'Ваш получатель в группе «{group}» удалил аккаунт. Организатор может провести жеребьёвку заново.',
    vars: { group: g.name },
    link: `/g/${g.id}`,
  }]);
}

/** Сколько досылка может работать за один вызов: функция на Vercel живёт 10 с, waitUntil — в том же лимите. */
export const OUTBOX_BUDGET_MS = 6000;
/** Через сколько «забранное», но не подтверждённое уведомление снова считается неотправленным (функцию могли убить). */
export const OUTBOX_LEASE_MS = 60_000;
const OUTBOX_CONCURRENCY = 5;
/** Сколько раз пробуем отправить уведомление в Telegram; после стольких попыток (или 403) больше не шлём. */
export const OUTBOX_MAX_ATTEMPTS = 5;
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
  send: ((chatId: number, text: string, link: string | null, button?: string) => Promise<void>) | null,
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
    .select({ n: notifications, chat: users.tgChatId, lang: users.lang })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))
    .where(and(available, lt(notifications.tgAttempts, OUTBOX_MAX_ATTEMPTS), sql`${users.tgChatId} is not null`))
    .limit(50);
  let sent = 0;
  let next = 0;
  const worker = async () => {
    while (next < pending.length && Date.now() < deadline) {
      const { n, chat, lang } = pending[next++];
      const lease = new Date(clock().getTime() + (Date.now() - startedAt) + LEASE_SHIFT_MS);
      // попытка считается при заборе: уведомление, на котором функция каждый раз умирает, не крутится вечно
      const claimed = await db
        .update(notifications)
        .set({ tgSentAt: lease, tgAttempts: sql`${notifications.tgAttempts} + 1` })
        .where(and(eq(notifications.id, n.id), available, lt(notifications.tgAttempts, OUTBOX_MAX_ATTEMPTS)))
        .returning({ id: notifications.id });
      if (!claimed.length) continue;
      const left = deadline - Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const outcome = await Promise.race([
        send(chat!, `<b>${escapeHtml(n.i18n?.[asLang(lang)]?.title ?? n.title)}</b>\n${escapeHtml(n.i18n?.[asLang(lang)]?.body ?? n.body)}`, n.link ? publicUrl + n.link : null, sx(asLang(lang), 'Открыть')).then(
          () => 'ok' as const,
          // 403 — пользователь заблокировал бота: повторы бессмысленны. tg_chat_id не трогаем — это ключ входа в Mini App
          (e: unknown) => ((e as { status?: unknown } | null)?.status === 403 ? ('blocked' as const) : ('fail' as const)),
        ),
        new Promise<'late'>((res) => (timer = setTimeout(() => res('late'), Math.max(left, 0)))),
      ]).finally(() => clearTimeout(timer));
      const mine = and(eq(notifications.id, n.id), eq(notifications.tgSentAt, lease));
      if (outcome === 'ok') {
        await db.update(notifications).set({ tgSentAt: new Date() }).where(mine);
        sent++;
      } else if (outcome === 'fail') {
        await db.update(notifications).set({ tgSentAt: null }).where(mine);
      } else if (outcome === 'blocked') {
        // сдаёмся сразу: попытки — в максимум, как после 5 неудач
        await db.update(notifications).set({ tgSentAt: null, tgAttempts: OUTBOX_MAX_ATTEMPTS }).where(mine);
      }
      // 'late': не знаем, дошло ли — аренду не трогаем, через OUTBOX_LEASE_MS уведомление попробуют снова
    }
  };
  await Promise.all(Array.from({ length: Math.min(OUTBOX_CONCURRENCY, pending.length) }, worker));
  return sent;
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Эльф Санты принёс получателю анкету. Получателю — ни имени Санты, ни темы (инвариант №7). */
export async function onElfAsked(tx: DBorTx, g: { id: string; name: string }, a: { receiverId: string }, missionId: string) {
  await push(tx, [{
    userId: a.receiverId,
    groupId: g.id,
    kind: 'elf_ask',
    title: '🧝 Эльф Тайного Санты принёс вопросы',
    body: 'Ответьте на 3 коротких вопроса в группе «{group}» — так ваш Санта точнее выберет подарок.',
    vars: { group: g.name },
    link: `/g/${g.id}/santa`,
    dedupeKey: `elf_ask:${missionId}`,
  }]);
}

/** Эльф вернулся к Санте с выводом (или с пустыми руками, если получатель пропустил анкету). */
export async function onElfReport(tx: DBorTx, g: { id: string; name: string }, a: { giverId: string }, missionId: string, skipped: boolean) {
  await push(tx, [{
    userId: a.giverId,
    groupId: g.id,
    kind: 'elf_report',
    title: skipped ? '🧝 Эльф вернулся ни с чем' : '🧝 Эльф вернулся с разведки',
    body: skipped ? 'Получатель в группе «{group}» пропустил анкету. Можно отправить эльфа ещё раз с другим вопросом.' : 'Вывод по вашему вопросу готов — загляните в группу «{group}».',
    vars: { group: g.name },
    link: `/g/${g.id}/give`,
    dedupeKey: `elf_report:${missionId}`,
  }]);
}
