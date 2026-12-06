// Ручки жеребьёвки организатора: проверка, запуск и отмена. Сам алгоритм и транзакции — draw/service.ts.
import { Hono } from 'hono';
import { requireAuth, loadOrganizer, conflict, rateLimit, type AppEnv } from '../http.js';
import { forbidDemoGroupChange } from '../bots/demoGuard.js';
import { cancelDraw, checkDraw, runDraw } from '../draw/service.js';
import { groupDetail } from './groups.js';

export const drawRoutes = new Hono<AppEnv>();

/** Сколько раз в час можно отменить жеребьёвку в одной группе. */
export const DRAW_CANCEL_PER_HOUR = 5;

drawRoutes.post('/groups/:id/draw/check', requireAuth, async (c) => {
  const { db, rng } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  if (group.status !== 'open') throw conflict('Жеребьёвка уже проведена', 'already_drawn');
  return c.json(await checkDraw(db, group.id, rng));
});

drawRoutes.post('/groups/:id/draw', requireAuth, async (c) => {
  const { db, rng, now } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  await runDraw(db, group.id, rng, now());
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});

drawRoutes.post('/groups/:id/draw/cancel', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const { group } = await loadOrganizer(db, c.req.param('id'), c.get('user').id);
  // каждый цикл «провести → отменить» шлёт всем участникам два уведомления в Telegram — без лимита это рассылка спама руками организатора
  await forbidDemoGroupChange(db, group.id);
  await rateLimit(db, `draw-cancel:${group.id}`, DRAW_CANCEL_PER_HOUR, 3600, now());
  await cancelDraw(db, group.id);
  return c.json(await groupDetail(db, group.id, c.get('user').id));
});
