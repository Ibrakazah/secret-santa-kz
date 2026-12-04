// Идеи подарков: подборка по интересам и ответам опросника и синхронизация базы идей (куратор).
import { Hono } from 'hono';
import { IdeasSyncResult, SuggestInput, SuggestResult } from '../../shared/api.js';
import { body, rateLimit, requireAuth, requireCurator, type AppEnv } from '../http.js';
import { suggestForRequest, syncIdeas } from '../ideas/service.js';

export const ideasRoutes = new Hono<AppEnv>();

ideasRoutes.post('/ideas', requireAuth, async (c) => {
  const input = await body(c, SuggestInput);
  const { db, now } = c.get('deps');
  await rateLimit(db, `ideas:${c.get('user').id}`, 120, 60, now());
  return c.json(SuggestResult.parse(await suggestForRequest(db, input)));
});

ideasRoutes.post('/catalog/sync-ideas', requireAuth, requireCurator, async (c) => {
  const deps = c.get('deps');
  await rateLimit(deps.db, `ideasync:${c.get('user').id}`, 12, 3600, deps.now());
  return c.json(IdeasSyncResult.parse(await syncIdeas(deps)));
});
