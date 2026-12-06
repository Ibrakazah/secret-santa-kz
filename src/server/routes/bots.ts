// Боты-участники (для показа функций): организатор добавляет до 6 штук до жеребьёвки и заполняет им вишлисты.
// Больше организатор ничего за бота не может: пара бота, его получатель и чаты ему недоступны (инварианты анонимности).
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import { AVATARS, ASBOT_PARAM, BOTS_MAX, BotInput, type Member } from '../../shared/api.js';
import { MEMBERS_MAX } from '../../shared/limits.js';
import { groups, memberships, users } from '../db/schema.js';
import { body, requireAuth, loadMember, loadOrganizer, conflict, notFound, countMembers, type C, type AppEnv } from '../http.js';
import { BOT_NAMES, loadGroupBot } from '../bots/store.js';
import { forbidDemoMemberRemoval } from '../bots/demoGuard.js';
import { removeMember } from './members.js';

export const botsRoutes = new Hono<AppEnv>();

botsRoutes.post('/groups/:id/bots', requireAuth, async (c) => {
  const input = await body(c, BotInput);
  const { db, rng } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const member = await db.transaction(async (tx) => {
    // блокировка группы: два одновременных запроса не обойдут лимит, а жеребьёвка не пройдёт посередине
    const [g] = await tx.select().from(groups).where(eq(groups.id, group.id)).for('update');
    if (g.status !== 'open') throw conflict('После жеребьёвки добавлять ботов нельзя', 'already_drawn');
    const bots = await tx
      .select({ name: users.name })
      .from(users)
      .innerJoin(memberships, and(eq(memberships.userId, users.id), eq(memberships.groupId, group.id)))
      .where(and(eq(users.isBot, true), eq(users.botGroupId, group.id)));
    if (bots.length >= BOTS_MAX) throw conflict(`Ботов в группе не больше ${BOTS_MAX}`);
    if ((await countMembers(tx, group.id)) >= MEMBERS_MAX) throw conflict(`В группе уже ${MEMBERS_MAX} участников — это максимум`);
    const taken = new Set(bots.map((b) => b.name));
    const free = BOT_NAMES.filter((n) => !taken.has(n));
    const name = input.name ?? free[Math.floor(rng() * free.length)] ?? `Бот ${bots.length + 1}`;
    const avatar = AVATARS[Math.floor(rng() * AVATARS.length)];
    const [u] = await tx.insert(users).values({ name, avatar, isBot: true, botGroupId: group.id }).returning();
    // бот заранее «согласен на раскрытие»: иначе общий список в конце был бы недоступен из-за участника, который не может нажать кнопку
    await tx.insert(memberships).values({ groupId: group.id, userId: u.id, revealConsent: true });
    const out: Member = { userId: u.id, name: u.name, avatar, isOrganizer: false, gone: false, isBot: true };
    return out;
  });
  return c.json(member, 201);
});

botsRoutes.delete('/groups/:id/bots/:botId', requireAuth, async (c) => {
  const { db } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const bot = await loadGroupBot(db, group.id, c.req.param('botId'));
  await forbidDemoMemberRemoval(db, group.id, bot.id);
  await db.transaction(async (tx) => {
    const [g] = await tx.select().from(groups).where(eq(groups.id, group.id)).for('share');
    if (g.status !== 'open') throw conflict('После жеребьёвки состав группы менять нельзя', 'already_drawn');
    await removeMember(tx, group.id, bot.id);
  });
  return c.body(null, 204);
});

/**
 * Чьим вишлистом занимается запрос: своим или (с ?asBot=<botId>) вишлистом бота этой группы.
 * Бот доступен только организатору, создавшему его в этой группе; всем остальным — 404, как у чужой группы.
 */
export async function wishlistOwner(c: C, db: Parameters<typeof loadMember>[0]) {
  const me = c.get('user').id;
  const { group, isOrganizer } = await loadMember(db, c.req.param('id') ?? '', me);
  const asBot = c.req.query(ASBOT_PARAM);
  if (asBot === undefined || asBot === '') return { group, userId: me, isBot: false };
  if (!isOrganizer) throw notFound('Группа не найдена');
  const bot = await loadGroupBot(db, group.id, asBot);
  // ADR-44: после жеребьёвки организатор (он же Санта) мог бы сверить вишлисты ботов со своим /recipient
  // и узнать получателя. Поэтому вишлисты ботов доступны только до жеребьёвки (и снова после её отмены; после раскрытия — нет, править там уже нечего).
  // 409 already_drawn: клиент покажет «Жеребьёвка уже прошла — обновите страницу» на языке интерфейса.
  if (group.status !== 'open') {
    throw conflict('После жеребьёвки вишлисты ботов закрыты: по ним можно было бы узнать своего получателя', 'already_drawn');
  }
  return { group, userId: bot.id, isBot: true };
}
