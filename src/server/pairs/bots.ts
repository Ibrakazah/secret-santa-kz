// Поведение ботов после жеребьёвки. Тексты — детерминированные заготовки, без ИИ.
// Боты нужны, чтобы организатор мог пройти все экраны один. Ради анонимности бот действует только в парах самого организатора
// (бот — его получатель; бот-Санта отвечает только в группе из одних ботов). Пары «бот ↔ кто-то ещё» остаются немыми: иначе по активности было бы видно, кто чей Санта.
// Модуль читает assignments, поэтому живёт в pairs/ (инвариант кода в tests/features.test.ts).
import { and, eq, sql } from 'drizzle-orm';
import type { DBorTx } from '../db/index.js';
import { assignments, memberships, messages, users, wishlistItems } from '../db/schema.js';
import { onMessage } from '../notify/events.js';
import { redactForGroup } from './redact.js';
import { readerLang, sx } from '../i18n.js';
import type { Lang } from '../../shared/api.js';

export const BOT_PHRASES = () => [...SANTA_REPLIES, SANTA_LATE, ...REPLIES, ...COLORS, ...ALLERGY, ...SIZES, ...THANKS, LATE, 'Люблю {color} 🎨', 'Давно мечтаю: «{wish}». Но любой подарок от души обрадует!'];

const REPLIES = [
  'Ой, как приятно получить сообщение от Санты! Спасибо, что стараешься — я люблю сюрпризы, жду с нетерпением!',
  'Привет, Санта! Рад(а) общению. Из пожеланий — всё, что есть в моём вишлисте, остальное доверяю твоему вкусу.',
  'Спасибо за сообщение! Не переживай насчёт выбора — любой подарок от души мне понравится.',
];

// Ответы на заготовки вопросов из чата (и похожие вопросы своими словами). Бот всегда отвечает одинаково — детерминированно.
const COLORS = ['тёмно-зелёный, как ёлка', 'бордовый и всё винное', 'небесно-голубой', 'тёплый бежевый', 'чёрный — классика', 'горчичный жёлтый'];
const ALLERGY = [
  'Аллергии нет, но не люблю резкие запахи — духи и свечи лучше не надо.',
  'Есть аллергия на орехи, так что сладости — осторожно 🙏',
  'Аллергий нет! Разве что на шерсть немного — колючие свитера не моё.',
  'Ничего такого, ем и пользуюсь всем. Только не цитрусы 🍊',
];
const SIZES = ['Одежда M, обувь 38.', 'Одежда L, обувь 42.', 'Одежда S, обувь 37.', 'Одежда XL, обувь 44.'];
const THANKS = ['Тебе спасибо! 🎄', 'Это тебе спасибо, Санта! ✨', 'Взаимно! С наступающим! ❄️'];
const LATE = 'Больше ничего не скажу — пусть будет сюрприз! 🤫';
// Реплики бота-Санты: без намёков на личность и на сам подарок.
const SANTA_REPLIES = [
  'Хо-хо-хо! Письмо получил, вишлист изучаю. Кто я — узнаешь на раскрытии 🎅',
  'Записал! Постараюсь угадать с подарком. Подсказок о себе не дам 🤫',
  'Спасибо, это поможет с выбором. Подарок будет к дню вручения 🎁',
];
const SANTA_LATE = 'Остальное — сюрприз. До встречи на раскрытии! 🎄';
/** Сколько раз бот отвечает в одном чате: хватает, чтобы пройти заготовки, и чат не превращается в болтовню с ботом. */
const MAX_REPLIES = 6;

// Заготовки русские — это ключи серверного словаря (server/i18n.ts): бот отвечает на языке организатора (ADR-40).
// Вопросы ловим на трёх языках: заготовки чата на kk/en переведены.
async function topicReply(tx: DBorTx, groupId: string, botId: string, text: string, first: boolean, L: Lang): Promise<string> {
  const t = text.toLowerCase();
  if (/цвет|түс|colou?r/.test(t)) return sx(L, 'Люблю {color} 🎨', { color: sx(L, pick(COLORS, botId)) });
  if (/аллерг|нельзя|не ешь|непереносим|allerg/.test(t)) return sx(L, pick(ALLERGY, botId));
  if (/размер|носишь|одежд|обув|өлшем|киім|size|wear|cloth|shoe/.test(t)) return sx(L, pick(SIZES, botId));
  if (/хочешь|мечта|мечтаешь|подарить|подарок|нравится|желан|қала|арман|сыйла|ұна|тіле|want|wish|dream|gift|like/.test(t)) {
    const wish = await tx
      .select({ title: wishlistItems.title })
      .from(wishlistItems)
      .where(and(eq(wishlistItems.groupId, groupId), eq(wishlistItems.userId, botId)))
      .orderBy(wishlistItems.createdAt)
      .limit(1);
    return wish[0] ? sx(L, 'Давно мечтаю: «{wish}». Но любой подарок от души обрадует!', { wish: wish[0].title }) : sx(L, pick(REPLIES, botId));
  }
  if (/спасиб|благодар|рахмет|алғыс|thank/.test(t)) return sx(L, pick(THANKS, botId));
  return sx(L, first ? pick(REPLIES, botId) : pick(REPLIES, botId + text.length));
}

/** Один и тот же бот всегда выбирает одну и ту же заготовку (детерминированно, без rng). */
const pick = <T,>(list: T[], key: string): T => {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length];
};

/**
 * Сразу после жеребьёвки (в той же транзакции): боты «согласны на раскрытие». Приветствий боты не шлют:
 * иначе организатор-игрок по наличию/отсутствию первого сообщения от «своего Санты» отличал бы бота от человека
 * и в малой группе вычислял, кто его Санта. Диалог начинает организатор сам.
 */
export async function botsOnDrawn(tx: DBorTx, g: { id: string; name: string; organizerId: string }, _now: Date) {
  await tx
    .update(memberships)
    .set({ revealConsent: true })
    .where(and(eq(memberships.groupId, g.id), sql`${memberships.userId} in (select id from ${users} where ${users.isBot})`));
}

/**
 * Организатор написал своему получателю-боту: бот отвечает на каждое сообщение (до MAX_REPLIES раз), по смыслу —
 * на заготовки «цвет / аллергия / что хочешь», размер, спасибо; на остальное — дружелюбная заготовка.
 */
export async function botReply(tx: DBorTx, g: { id: string; name: string }, a: { id: string; giverId: string; receiverId: string }, now: Date, text: string) {
  const [bot] = await tx.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, a.receiverId), eq(users.isBot, true)));
  if (!bot) return;
  const [r] = await tx
    .select({ replied: sql<number>`count(*) filter (where not ${messages.fromGiver})::int`, last: sql<number>`coalesce(max(${messages.seq}), 0)::int` })
    .from(messages)
    .where(eq(messages.assignmentId, a.id));
  const replied = Number(r.replied);
  if (replied > MAX_REPLIES) return;
  const seq = Number(r.last) + 1;
  const [giver] = await tx.select({ lang: users.lang }).from(users).where(eq(users.id, a.giverId));
  // отвечаем на языке читателя-Санты: users.lang, а если там 'ru' по умолчанию — по языку его сообщения
  const L = readerLang(giver?.lang, text);
  const answer = replied === MAX_REPLIES ? sx(L, LATE) : await topicReply(tx, g.id, bot.id, text, replied === 0, L);
  // заготовка тоже идёт через скрытие имён: правило «в чате нет имён» не имеет исключений для ботов
  const clean = await redactForGroup(tx, g.id, answer);
  await tx.insert(messages).values({ assignmentId: a.id, seq, fromGiver: false, body: clean.text, masked: clean.count });
  await tx.update(assignments).set({ receiverLastReadSeq: seq }).where(eq(assignments.id, a.id));
  await onMessage(tx, g, a, false, now);
}

/**
 * Организатор написал своему Санте-боту. Бот отвечает только в группе, где все остальные участники — боты (пробная):
 * там и так ясно, что Санта — бот, а в смешанной группе мгновенный ответ выдал бы, что Санта не человек.
 */
export async function botSantaReply(tx: DBorTx, g: { id: string; name: string }, a: { id: string; giverId: string; receiverId: string }, now: Date, text: string) {
  const [bot] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, a.giverId), eq(users.isBot, true)));
  if (!bot) return;
  const [{ humans }] = await tx
    .select({ humans: sql<number>`count(*)::int` })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.groupId, g.id), eq(users.isBot, false)));
  if (Number(humans) !== 1) return;
  const [r] = await tx
    .select({ replied: sql<number>`count(*) filter (where ${messages.fromGiver})::int`, last: sql<number>`coalesce(max(${messages.seq}), 0)::int` })
    .from(messages)
    .where(eq(messages.assignmentId, a.id));
  const replied = Number(r.replied);
  if (replied > MAX_REPLIES) return;
  const seq = Number(r.last) + 1;
  const [reader] = await tx.select({ lang: users.lang }).from(users).where(eq(users.id, a.receiverId));
  const L = readerLang(reader?.lang, text);
  const answer = sx(L, replied === MAX_REPLIES ? SANTA_LATE : SANTA_REPLIES[replied % SANTA_REPLIES.length]);
  const clean = await redactForGroup(tx, g.id, answer);
  await tx.insert(messages).values({ assignmentId: a.id, seq, fromGiver: true, body: clean.text, masked: clean.count });
  await tx.update(assignments).set({ giverLastReadSeq: seq }).where(eq(assignments.id, a.id));
  await onMessage(tx, g, a, true, now);
}

/** Организатор отметил «подарок куплен», а получатель — бот: бот «получает» подарок. */
export async function botReceives(tx: DBorTx, groupId: string, giverId: string, value: boolean) {
  const [a] = await tx.select().from(assignments).where(and(eq(assignments.groupId, groupId), eq(assignments.giverId, giverId)));
  if (!a) return;
  await tx
    .update(memberships)
    .set({ received: value })
    .where(and(eq(memberships.groupId, groupId), eq(memberships.userId, a.receiverId), sql`${memberships.userId} in (select id from ${users} where ${users.isBot})`));
}

/**
 * Первый же запрос организатора к экрану «мой Санта» (после этого ответа) помечает бота-Санту купившим.
 * Вызывается и из /santa, и из чтения треда с Сантой; повторные вызовы ничего не меняют.
 */
export async function botSantaBuys(tx: DBorTx, a: { groupId: string; giverId: string }) {
  await tx
    .update(memberships)
    .set({ bought: true })
    .where(and(eq(memberships.groupId, a.groupId), eq(memberships.userId, a.giverId), eq(memberships.bought, false), sql`${memberships.userId} in (select id from ${users} where ${users.isBot})`));
}
