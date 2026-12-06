// Раскрытие пар — единое для всех: в group.revealAt или по кнопке организатора.
// До этого пары не видит никто, даже организатор (docs/DECISIONS.md, ADR-31). Логика самого раскрытия — reveal.ts.
import { Hono } from 'hono';
import { and, eq, sql, inArray } from 'drizzle-orm';
import { FlagInput, RevealOpenInput, type Avatar, type RevealResult } from '../../shared/api.js';
import { effectiveRevealAt } from '../../shared/time.js';
import { assignments, memberships, users, thanks } from '../db/schema.js';
import { body, requireAuth, loadMember, loadOrganizer, conflict, HttpError, type AppEnv } from '../http.js';
import { DEMO_FINALE_NAME, forbidDemoGroupChange } from '../bots/demoGuard.js';
import { revealIfDue, revealNow, revealStatus } from './reveal.js';
import { guessBoard } from './guess.js';
import { GONE_NAME } from './context.js';

export const revealRoutes = new Hono<AppEnv>();

revealRoutes.get('/groups/:id/reveal/status', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group } = await loadMember(db, c.req.param('id'), c.get('user').id);
  const fresh = await revealIfDue(db, group, now());
  return c.json(revealStatus(fresh, now()));
});

// Устарело: согласие по парам больше не влияет на раскрытие (раскрываются все сразу). Ручка оставлена, чтобы старые клиенты не падали.
revealRoutes.post('/groups/:id/reveal/consent', requireAuth, async (c) => {
  const { value } = await body(c, FlagInput);
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  if (group.status === 'revealed') throw conflict('Раскрытие уже открыто — решение изменить нельзя');
  await db.update(memberships).set({ revealConsent: value }).where(and(eq(memberships.groupId, group.id), eq(memberships.userId, me)));
  return c.body(null, 204);
});

// «Раскрыть сейчас» — для всех сразу. Раньше назначенного времени — только с подтверждением.
revealRoutes.post('/groups/:id/reveal/open', requireAuth, async (c) => {
  const { confirmEarly } = await body(c, RevealOpenInput);
  const { db, now } = c.get('deps');
  const { group: loaded } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  const group = await revealIfDue(db, loaded, now());
  if (group.status === 'open') throw conflict('Сначала проведите жеребьёвку');
  if (group.status === 'revealed') return c.body(null, 204);
  if (now().getTime() < effectiveRevealAt(group).getTime()) {
    if (group.name !== DEMO_FINALE_NAME) await forbidDemoGroupChange(db, group.id); // общая демо-группа раскрывается только по расписанию
    if (!confirmEarly) throw conflict('Время раскрытия ещё не наступило. Раскрыть всем раньше?', 'conflict');
  }
  await revealNow(db, group.id, now());
  return c.body(null, 204);
});

type Card = { name: string; avatar: Avatar };

revealRoutes.get('/groups/:id/reveal', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const me = c.get('user').id;
  const { group: loaded } = await loadMember(db, c.req.param('id'), me);
  const group = await revealIfDue(db, loaded, now());
  if (group.status !== 'revealed') {
    throw new HttpError(409, 'not_revealed', 'Раскрытие ещё не открыто', { revealAt: effectiveRevealAt(group).toISOString() });
  }
  // Раскрыто всё сразу: вся цепочка «Санта → получатель» одним списком — в этом и смысл раскрытия.
  // Само фото не читаем: только хеш как версию адреса, чтобы замена фото не застряла в кеше браузера.
  const rows = await db
    .select({ a: assignments, thanks: thanks.text, photoVer: sql<string | null>`left(md5(${thanks.photo}), 12)` })
    .from(assignments)
    .leftJoin(thanks, eq(thanks.assignmentId, assignments.id))
    .where(eq(assignments.groupId, group.id));

  // аватар в базе — text, но пишется только из zod-перечня AVATARS
  const toCard = (u: { name: string; avatar: string; deletedAt: Date | null }): Card => ({ name: u.deletedAt ? GONE_NAME : u.name, avatar: u.avatar as Avatar });
  const cards = new Map<string, Card>();
  const bots = new Set<string>();
  const ids = [...new Set(rows.flatMap((r) => [r.a.giverId, r.a.receiverId]))];
  if (ids.length) {
    for (const u of await db.select({ id: users.id, name: users.name, avatar: users.avatar, deletedAt: users.deletedAt, isBot: users.isBot }).from(users).where(inArray(users.id, ids))) {
      cards.set(u.id, toCard(u));
      if (u.isBot) bots.add(u.id);
    }
  }
  const board = await guessBoard(db, group.id);
  // догадка может указывать на человека вне цепочки пар — его карточку дочитываем отдельно
  for (const g of board.byReceiver.values()) {
    if (cards.has(g.guessId)) continue;
    const [u] = await db.select({ name: users.name, avatar: users.avatar, deletedAt: users.deletedAt }).from(users).where(eq(users.id, g.guessId));
    if (u) cards.set(g.guessId, toCard(u));
  }
  const card = (id: string): Card => cards.get(id) ?? { name: GONE_NAME, avatar: 'gift' };
  const guessFor = (receiverId: string) => {
    const g = board.byReceiver.get(receiverId);
    if (g) return { ...card(g.guessId), right: g.right };
    // бот гадать не умеет: «не стал(а) гадать» про бота звучит странно — поле опускаем
    return bots.has(receiverId) ? undefined : null;
  };

  const pairs: RevealResult['pairs'] = rows.map(({ a, thanks: text, photoVer }) => ({
    giver: card(a.giverId),
    receiver: card(a.receiverId),
    thanks: text ?? null,
    thanksPhotoUrl: text != null && photoVer != null ? `/api/groups/${group.id}/thanks/${a.id}/photo?v=${photoVer}` : null,
    toMe: a.receiverId === me,
    guess: guessFor(a.receiverId),
  }));
  pairs.sort((x, y) => x.giver.name.localeCompare(y.giver.name, 'ru'));
  const out: RevealResult = {
    pairs,
    someHidden: false,
    revealedAt: group.revealedAt ? group.revealedAt.toISOString() : null,
    guesses: { guessed: board.guessed, right: board.right },
  };
  return c.json(out);
});
