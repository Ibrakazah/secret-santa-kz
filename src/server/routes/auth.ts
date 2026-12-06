import { Hono } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { scrypt, randomBytes, randomInt, timingSafeEqual, createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { asLang, sx } from '../i18n.js';
import { MockLoginInput, MockRegisterInput, PatchMeInput, RegisterInput, LoginInput, ChangePasswordInput, ResetRequestInput, ResetConfirmInput, type Me, type AuthConfig } from '../../shared/api.js';
import { users, tgLinkTokens, groups, memberships, sessions, passwordResets } from '../db/schema.js';
import { body, createSession, currentUser, destroySession, requireAuth, notFound, conflict, rateLimit, clientIp, HttpError, isCurator, type AppEnv, type C, type Env, type SessionUser } from '../http.js';
import { deleteAccount } from '../account/index.js';
import { forbidDemoAccountDeletion } from '../bots/demoGuard.js';

export const DEMO_USERS = [
  { name: 'Алия', avatar: 'snowman' },
  { name: 'Бекзат', avatar: 'reindeer' },
  { name: 'Дана', avatar: 'fox' },
  { name: 'Ерлан', avatar: 'bear' },
  { name: 'Жанар', avatar: 'owl' },
  { name: 'Тимур', avatar: 'penguin' },
] as const;

type MeSource = Omit<SessionUser, 'hasPassword'> & { hasPassword?: boolean; passwordHash?: string | null };
export const toMe = (u: MeSource, env: Env): Me => ({
  id: u.id,
  name: u.name,
  avatar: u.avatar as Me['avatar'],
  telegramLinked: u.tgChatId != null,
  isDemo: u.isDemo,
  isCurator: isCurator(env, u),
  hasPassword: u.hasPassword ?? !!u.passwordHash,
  lang: asLang(u.lang),
});

export const auth = new Hono<AppEnv>();

const mockOnly = (c: C) => {
  if (c.get('deps').env.AUTH_MODE !== 'mock') throw notFound();
};

auth.get('/auth/mock-users', async (c) => {
  mockOnly(c);
  const { db } = c.get('deps');
  const rows = await db
    .select({ id: users.id, name: users.name, avatar: users.avatar })
    .from(users)
    .where(and(eq(users.isDemo, true), isNull(users.deletedAt)))
    .orderBy(users.name);
  return c.json(rows);
});

auth.post('/auth/mock-login', async (c) => {
  mockOnly(c);
  const { userId } = await body(c, MockLoginInput);
  const { db } = c.get('deps');
  // Только демо-аккаунты: иначе любой участник вошёл бы под чужим userId из списка группы.
  const [u] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.isDemo, true), isNull(users.deletedAt)));
  if (!u) throw notFound('Пользователь не найден');
  await createSession(c, u.id);
  return c.json(toMe(u, c.get('deps').env));
});

// Регистраций с одного IP в час. Не 20: корпоративная группа — 30–100 коллег за одним офисным NAT в первый час после рассылки.
export const REGISTER_PER_IP_HOUR = 100;

auth.post('/auth/mock-register', async (c) => {
  mockOnly(c);
  const input = await body(c, MockRegisterInput);
  const { db, now } = c.get('deps');
  await rateLimit(db, `register:${clientIp(c)}`, REGISTER_PER_IP_HOUR, 3600, now());
  const [u] = await db.insert(users).values({ name: input.name, avatar: input.avatar, ...(input.lang ? { lang: input.lang } : {}) }).returning();
  await createSession(c, u.id);
  return c.json(toMe(u, c.get('deps').env));
});

// ---------- вход по почте и паролю ----------
const scryptAsync = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((res, rej) => scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return ['scrypt', salt.toString('base64'), (await scryptAsync(pw, salt)).toString('base64')].join('$');
}

export async function verifyPassword(pw: string, stored: string | null) {
  if (!stored?.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const got = await scryptAsync(pw, Buffer.from(salt, 'base64'));
  const want = Buffer.from(hash, 'base64');
  return got.length === want.length && timingSafeEqual(got, want);
}


auth.get('/auth/config', (c) => {
  const out: AuthConfig = { mock: c.get('deps').env.AUTH_MODE === 'mock', password: true };
  return c.json(out);
});

auth.post('/auth/register', async (c) => {
  const input = await body(c, RegisterInput);
  const { db, now } = c.get('deps');
  await rateLimit(db, `register:${clientIp(c)}`, REGISTER_PER_IP_HOUR, 3600, now());
  const exists = await db.select({ id: users.id }).from(users).where(and(sql`lower(${users.email}) = ${input.email}`, isNull(users.deletedAt)));
  if (exists.length) throw new HttpError(409, 'conflict', 'Эта почта уже зарегистрирована — войдите');
  const passwordHash = await hashPassword(input.password);
  // две одновременные регистрации одной почты: обе прошли проверку выше, вторую останавливает уникальный индекс — это тот же 409, а не 500
  const u = await db
    .insert(users)
    .values({ email: input.email, passwordHash, name: input.name, avatar: input.avatar })
    .returning()
    .then((r) => r[0])
    .catch((e: unknown) => {
      const code = (e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code;
      if (code === '23505') throw new HttpError(409, 'conflict', 'Эта почта уже зарегистрирована — войдите');
      throw e;
    });
  await createSession(c, u.id);
  return c.json(toMe(u, c.get('deps').env));
});

auth.post('/auth/login', async (c) => {
  const input = await body(c, LoginInput);
  const { db, now } = c.get('deps');
  await rateLimit(db, `login:${clientIp(c)}:${input.email}`, 10, 60, now());
  const [u] = await db.select().from(users).where(and(sql`lower(${users.email}) = ${input.email}`, isNull(users.deletedAt)));
  // Одинаковый ответ для «нет такой почты» и «неверный пароль».
  if (!u || !(await verifyPassword(input.password, u.passwordHash))) {
    throw new HttpError(401, 'unauthorized', 'Неверная почта или пароль');
  }
  await createSession(c, u.id);
  return c.json(toMe(u, c.get('deps').env));
});

auth.post('/auth/logout', async (c) => {
  await destroySession(c);
  return c.body(null, 204);
});

// ?soft=1 — «кто я», для гостя 200 null вместо 401: главная гостя не сыплет ошибками в консоль браузера.
auth.get('/me', async (c) => {
  const u = await currentUser(c);
  if (!u) {
    if (c.req.query('soft')) return c.json(null);
    throw new HttpError(401, 'unauthorized', 'Войдите, чтобы продолжить');
  }
  return c.json(toMe(u, c.get('deps').env));
});

auth.patch('/me', requireAuth, async (c) => {
  const input = await body(c, PatchMeInput);
  const { db } = c.get('deps');
  // Скрытие имён в чате держится на списке имён группы: между жеребьёвкой и раскрытием имя менять нельзя
  // (иначе можно назваться «Привет» и портить чужие сообщения, а старое имя перестало бы скрываться).
  if (input.name !== undefined && input.name !== c.get('user').name) {
    const [busy] = await db
      .select({ id: groups.id })
      .from(memberships)
      .innerJoin(groups, eq(groups.id, memberships.groupId))
      .where(and(eq(memberships.userId, c.get('user').id), eq(groups.status, 'drawn')))
      .limit(1);
    if (busy) throw conflict('Имя нельзя менять, пока идёт игра: после жеребьёвки и до раскрытия оно скрывается в чатах. Аватар поменять можно.');
  }
  // Язык общего демо-героя не сохраняем — иначе один проверяющий переключил KZ, и следующий
  // на чистом браузере получал казахский интерфейс. Язык демо-входа живёт только на устройстве.
  const set = c.get('user').isDemo ? { ...input, lang: undefined } : input;
  if (!Object.values(set).some((v) => v !== undefined)) return c.json(toMe(c.get('user'), c.get('deps').env));
  const [u] = await db.update(users).set(set).where(eq(users.id, c.get('user').id)).returning();
  return c.json(toMe(u, c.get('deps').env));
});

auth.delete('/me', requireAuth, async (c) => {
  const { db } = c.get('deps');
  forbidDemoAccountDeletion(c.get('user'));
  await deleteAccount(db, c.get('user').id);
  await destroySession(c);
  return c.body(null, 204);
});

auth.post('/me/telegram', requireAuth, async (c) => {
  const { db, env, now } = c.get('deps');
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_BOT_USERNAME) return c.json({ url: null, configured: false });
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('base64url');
  await db.insert(tgLinkTokens).values({ token, userId: c.get('user').id, expiresAt: new Date(now().getTime() + 30 * 60_000) });
  return c.json({ url: `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=${token}`, configured: true, code: token, bot: env.TELEGRAM_BOT_USERNAME });
});

/** Пробное сообщение в привязанный чат — чтобы пользователь сам убедился, что доставка работает. */
auth.post('/me/telegram/test', requireAuth, async (c) => {
  const { db, telegram, now } = c.get('deps');
  const u = c.get('user');
  if (!telegram || u.tgChatId == null) throw new HttpError(409, 'conflict', 'Сначала подключите Telegram');
  await rateLimit(db, `tg-test:${u.id}`, 3, 600, now());
  try {
    await telegram.send(u.tgChatId, sx(asLang(u.lang), '✅ Проверка связи: уведомления «Тайного Санты» доходят.'));
  } catch {
    throw new HttpError(502, 'internal', 'Telegram не принял сообщение — возможно, бот заблокирован. Подключите заново.');
  }
  return c.body(null, 204);
});

// ---------- смена и сброс пароля (ADR-39) ----------
// Почтового сервиса нет (бюджет 0), поэтому код сброса присылает Telegram-бот — тем, кто его привязал.
// Ответ на запрос кода всегда одинаковый: по нему не узнать, зарегистрирована ли почта и привязан ли Telegram.

const RESET_TTL_MS = 15 * 60_000;
const RESET_ATTEMPTS = 5;
const codeHash = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code}`).digest('hex');

/** Все сессии пользователя закрываются, кроме новой: сменили пароль — чужие входы (если были) больше не действуют. */
async function relogin(c: C, userId: string) {
  await c.get('deps').db.delete(sessions).where(eq(sessions.userId, userId));
  await createSession(c, userId);
}

auth.post('/me/password', requireAuth, async (c) => {
  const input = await body(c, ChangePasswordInput);
  const { db, now } = c.get('deps');
  const u = c.get('user');
  await rateLimit(db, `pw-change:${u.id}`, 10, 3600, now());
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, u.id));
  if (!row?.hash) throw conflict('У этого аккаунта нет пароля — он входит без него');
  if (!(await verifyPassword(input.current, row.hash))) throw new HttpError(400, 'validation', 'Текущий пароль неверный');
  const [fresh] = await db.update(users).set({ passwordHash: await hashPassword(input.password) }).where(eq(users.id, u.id)).returning();
  await db.delete(passwordResets).where(eq(passwordResets.userId, u.id));
  await relogin(c, u.id);
  return c.json(toMe(fresh, c.get('deps').env));
});

auth.post('/auth/reset/request', async (c) => {
  const { email } = await body(c, ResetRequestInput);
  const { db, now, telegram } = c.get('deps');
  await rateLimit(db, `reset-ip:${clientIp(c)}`, 10, 3600, now());
  await rateLimit(db, `reset:${email}`, 3, 3600, now());
  const [u] = await db.select().from(users).where(and(sql`lower(${users.email}) = ${email}`, isNull(users.deletedAt)));
  if (u?.passwordHash && u.tgChatId != null && telegram) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const row = { codeHash: codeHash(u.id, code), expiresAt: new Date(now().getTime() + RESET_TTL_MS), attempts: 0 };
    await db.insert(passwordResets).values({ userId: u.id, ...row }).onConflictDoUpdate({ target: passwordResets.userId, set: row });
    try {
      await telegram.send(u.tgChatId, sx(asLang(u.lang), '🔑 Код для нового пароля: {code}\nДействует 15 минут. Если вы не просили сброс — просто не вводите его.', { code }));
    } catch {
      /* бот заблокирован — ответ всё равно одинаковый */
    }
  }
  return c.body(null, 204);
});

auth.post('/auth/reset/confirm', async (c) => {
  const input = await body(c, ResetConfirmInput);
  const { db, now } = c.get('deps');
  await rateLimit(db, `reset-confirm:${clientIp(c)}`, 20, 3600, now());
  const bad = () => new HttpError(400, 'validation', 'Код неверный или устарел — запросите новый');
  const [u] = await db.select().from(users).where(and(sql`lower(${users.email}) = ${input.email}`, isNull(users.deletedAt)));
  if (!u) throw bad();
  // Попытка списывается атомарным UPDATE ДО сравнения кода: параллельные запросы не могут обойти лимит.
  const [r] = await db.update(passwordResets).set({ attempts: sql`${passwordResets.attempts} + 1` })
    .where(and(eq(passwordResets.userId, u.id), sql`${passwordResets.attempts} < ${RESET_ATTEMPTS}`, sql`${passwordResets.expiresAt} > ${now()}`)).returning();
  if (!r) throw bad();
  const want = Buffer.from(r.codeHash, 'hex');
  const got = Buffer.from(codeHash(u.id, input.code), 'hex');
  if (!timingSafeEqual(want, got)) throw bad();
  // Код одноразовый и под гонкой: строку сброса «забирает» ровно один запрос (DELETE … RETURNING), второй параллельный — 400.
  const claimed = await db.delete(passwordResets).where(and(eq(passwordResets.userId, u.id), eq(passwordResets.codeHash, r.codeHash))).returning();
  if (!claimed.length) throw bad();
  const [fresh] = await db.update(users).set({ passwordHash: await hashPassword(input.password) }).where(eq(users.id, u.id)).returning();
  await relogin(c, u.id);
  return c.json(toMe(fresh, c.get('deps').env));
});
