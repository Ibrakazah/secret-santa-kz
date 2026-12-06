// «Попробовать за минуту»: личная пробная группа одним запросом — организатор + 5 ботов с вишлистами.
// Всё в одной транзакции, чтобы не осталось «полугруппы». Повторное нажатие в течение минуты возвращает ту же группу.
// Пары не создаём: жеребьёвку организатор проводит сам обычной кнопкой.
import { Hono } from 'hono';
import { and, desc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { AVATARS, type Lang } from '../../shared/api.js';
import { asLang } from '../i18n.js';
import { BOTS_MAX, MEMBERS_MAX } from '../../shared/limits.js';
import { deliveryPrefs, groups, memberships, users, wishlistItems } from '../db/schema.js';
import type { DBorTx } from '../db/index.js';
import { body, requireAuth, forbidden, rateLimit, type AppEnv } from '../http.js';
import { BOT_NAMES } from '../bots/store.js';
import { freshInviteCode, groupDetail } from './groups.js';

export const sandboxRoutes = new Hono<AppEnv>();

export const SANDBOX_BOTS = 5;
// новая группа: организатор + боты — заведомо под потолками участников и ботов (member-cap.test.ts)
if (SANDBOX_BOTS > BOTS_MAX || SANDBOX_BOTS + 1 > MEMBERS_MAX) throw new Error('SANDBOX_BOTS выше лимитов');
export const SANDBOX_BUDGET = 10000;
/** Повторный вызов в это окно (двойное нажатие, «назад» и снова) отдаёт уже собранную группу. */
export const SANDBOX_REUSE_MS = 60_000;

const Wish = z.object({
  title: z.string().trim().min(1).max(120),
  comment: z.string().trim().max(200).optional(),
  price: z.number().int().min(0).max(SANDBOX_BUDGET).optional(),
});
/** Тексты берём на языке пользователя (users.lang); name и wishes от старых клиентов принимаем, но не используем. */
export const SandboxInput = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  tz: z.string().max(64).optional(),
  wishes: z.array(z.array(Wish).max(3)).max(SANDBOX_BOTS).optional(),
});

type W = { title: string; comment: string; price: number };
/** Вишлисты ботов на трёх языках (те же переводы, что в src/web/i18n/kk.ts и en.ts). Цены — в пределах бюджета 10 000 ₸. */
export const SANDBOX_TEXT: Record<Lang, { name: string; pickup: { city: string; point: string }; wishes: W[][] }> = {
  ru: {
    name: 'Пробная группа',
    pickup: { city: 'Астана', point: 'Постамат Kaspi, ТРЦ Хан Шатыр' },
    wishes: [
      [{ title: 'Настольная игра «Каркассон»', comment: 'Люблю играть с друзьями по выходным', price: 8500 }, { title: 'Тёплый плед', comment: 'Серый или бежевый', price: 6000 }],
      [{ title: 'Книга «Мастер и Маргарита» в подарочном издании', comment: 'С иллюстрациями', price: 7000 }, { title: 'Набор хорошего чая', comment: 'Улун или пуэр', price: 4500 }],
      [{ title: 'Термокружка', comment: 'Чтобы влезала в подстаканник машины', price: 5500 }, { title: 'Пазл на 1000 деталей', comment: 'Пейзаж или город', price: 4000 }],
      [{ title: 'Наушники-вкладыши', comment: 'Белые, без проводов', price: 9900 }, { title: 'Свеча с ароматом хвои', comment: 'Без резкого запаха', price: 3000 }],
      [{ title: 'Скетчбук и линеры', comment: 'Рисую по вечерам', price: 5000 }, { title: 'Комнатное растение', comment: 'Неприхотливое, например замиокулькас', price: 6500 }],
    ],
  },
  kk: {
    name: 'Сынақ тобы',
    pickup: { city: 'Астана', point: 'Kaspi постаматы, «Хан Шатыр» СОО' },
    wishes: [
      [{ title: '«Каркассон» үстел ойыны', comment: 'Демалыс күндері достарыммен ойнағанды жақсы көремін', price: 8500 }, { title: 'Жылы плед', comment: 'Сұр немесе беж түсті', price: 6000 }],
      [{ title: '«Мастер мен Маргарита» кітабы, сыйлық басылымы', comment: 'Суреттерімен', price: 7000 }, { title: 'Сапалы шай жинағы', comment: 'Улун немесе пуэр', price: 4500 }],
      [{ title: 'Термокесе', comment: 'Көліктің стақан ұстағышына сыятындай', price: 5500 }, { title: '1000 бөлшектен тұратын пазл', comment: 'Табиғат көрінісі немесе қала', price: 4000 }],
      [{ title: 'Қыстырмалы құлаққап', comment: 'Ақ, сымсыз', price: 9900 }, { title: 'Қылқан жапырақ иісті шам', comment: 'Өткір иіссіз', price: 3000 }],
      [{ title: 'Скетчбук пен лайнерлер', comment: 'Кешкісін сурет саламын', price: 5000 }, { title: 'Бөлме өсімдігі', comment: 'Күтімі жеңіл, мысалы, замиокулькас', price: 6500 }],
    ],
  },
  en: {
    name: 'Trial group',
    pickup: { city: 'Astana', point: 'Kaspi parcel locker, Khan Shatyr mall' },
    wishes: [
      [{ title: 'Board game "Carcassonne"', comment: 'I love playing with friends at weekends', price: 8500 }, { title: 'A warm blanket', comment: 'Grey or beige', price: 6000 }],
      [{ title: '"The Master and Margarita" in a gift edition', comment: 'With illustrations', price: 7000 }, { title: 'A set of good tea', comment: 'Oolong or pu-erh', price: 4500 }],
      [{ title: 'Travel mug', comment: 'One that fits a car cup holder', price: 5500 }, { title: '1000-piece jigsaw puzzle', comment: 'Landscape or cityscape', price: 4000 }],
      [{ title: 'Earbuds', comment: 'White, wireless', price: 9900 }, { title: 'Pine-scented candle', comment: 'Nothing too strong', price: 3000 }],
      [{ title: 'Sketchbook and fineliners', comment: 'I draw in the evenings', price: 5000 }, { title: 'A houseplant', comment: 'Low-maintenance, like a ZZ plant', price: 6500 }],
    ],
  },
};
export const SANDBOX_WISHES = SANDBOX_TEXT.ru.wishes;

function validTz(tz: string | undefined) {
  if (!tz) return 'Asia/Almaty';
  try {
    new Intl.DateTimeFormat('ru', { timeZone: tz });
    return tz;
  } catch {
    return 'Asia/Almaty';
  }
}

const ymdIn = (tz: string, d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/**
 * POST /groups/sandbox {name?, tz?, wishes?} → GroupDetail.
 * 201 — собрана новая группа, 200 — возвращена собранная этим же пользователем за последнюю минуту.
 * Демо-аккаунтам — 403: аккаунт общий, и «личная» группа стала бы общей.
 */
sandboxRoutes.post('/groups/sandbox', requireAuth, async (c) => {
  const input = await body(c, SandboxInput);
  const { db, rng, now } = c.get('deps');
  const user = c.get('user');
  if (user.isDemo) throw forbidden('Это общий демо-аккаунт. Чтобы собрать свою пробную группу, войдите как гость — «Попробовать за минуту» на экране входа.');
  const tz = validTz(input.tz);
  // имена ботов остаются «Бот Айгерим»: клиент сам показывает их на языке интерфейса (lib/api.ts, «Bot Aigerim» в EN)
  const text = SANDBOX_TEXT[asLang(user.lang)];
  const wishes = text.wishes;
  const t0 = now();
  const recentTrial = async (q: DBorTx) => {
    const [row] = await q
      .select({ id: groups.id })
      .from(groups)
      .innerJoin(users, and(eq(users.botGroupId, groups.id), eq(users.isBot, true)))
      .where(and(eq(groups.organizerId, user.id), eq(groups.status, 'open'), gte(groups.createdAt, new Date(t0.getTime() - SANDBOX_REUSE_MS))))
      .orderBy(desc(groups.createdAt))
      .limit(1);
    return row?.id ?? null;
  };
  const existingId = await recentTrial(db);
  if (existingId) return c.json(await groupDetail(db, existingId, user.id), 200);

  const result = await db.transaction(async (tx) => {
    // блокировка своей строки users: два одновременных нажатия выполняются по очереди, второе увидит группу первого
    await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');
    const recent = await recentTrial(tx);
    if (recent) return { id: recent, reused: true };
    // лимит общий с POST /groups; списываем после проверки повтора, чтобы возврат готовой группы его не тратил
    await rateLimit(tx, `group-create:${user.id}`, 30, 3600, t0);

    const code = await freshInviteCode(tx, rng);
    const [g] = await tx
      .insert(groups)
      .values({
        name: text.name,
        budget: SANDBOX_BUDGET,
        currency: 'KZT',
        // жеребьёвка «вот-вот» (проводит сам организатор кнопкой), вручение — через 3 дня: в раскрытии «дарит», а не «подарил»
        drawAt: new Date(t0.getTime() + 5 * 60_000),
        exchangeDate: ymdIn(tz, new Date(t0.getTime() + 3 * 86_400_000)),
        tz,
        autoDraw: false,
        inviteCode: code,
        organizerId: user.id,
        createdAt: t0,
      })
      .returning();
    await tx.insert(memberships).values({ groupId: g.id, userId: user.id });

    const names = [...BOT_NAMES];
    const bots = [];
    for (let i = 0; i < SANDBOX_BOTS; i++) {
      const name = names.splice(Math.floor(rng() * names.length), 1)[0] ?? `Бот ${i + 1}`;
      bots.push({ name, avatar: AVATARS[Math.floor(rng() * AVATARS.length)], isBot: true, botGroupId: g.id });
    }
    const botRows = await tx.insert(users).values(bots).returning({ id: users.id });
    // боты заранее «согласны на раскрытие» — как и у ботов из routes/bots.ts
    await tx.insert(memberships).values(botRows.map((b) => ({ groupId: g.id, userId: b.id, revealConsent: true })));
    const items = botRows.flatMap((b, i) =>
      (wishes[i] ?? []).map((w, pos) => ({
        groupId: g.id,
        userId: b.id,
        title: w.title,
        comment: w.comment || null,
        price: w.price ?? null,
        currency: w.price == null ? null : 'KZT',
        position: pos,
      })),
    );
    if (items.length) await tx.insert(wishlistItems).values(items);
    // пункт выдачи у КАЖДОГО бота (ADR-44: одинаковый у всех — не подсказывает, кто получатель),
    // чтобы в пробе работала отправка посылкой. Та же таблица и форма, что у PUT /groups/:id/delivery/me.
    await tx.insert(deliveryPrefs).values(botRows.map((b) => ({ groupId: g.id, userId: b.id, city: text.pickup.city, point: text.pickup.point, note: null, updatedAt: t0 })));
    return { id: g.id, reused: false };
  });

  return c.json(await groupDetail(db, result.id, user.id), result.reused ? 200 : 201);
});

