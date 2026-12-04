// Демо-данные через публичный API (мок-вход): npm run seed:demo -- http://localhost:8787
// Идемпотентно: если у Алии уже есть демо-группы — ничего не делает. Сама логика — в src/server/demo.ts
// (её же раз в сутки вызывает cron, чтобы вернуть общие демо-аккаунты в исходное состояние).
//
// Полный пересев (удалить демо-группы и мусор демо-аккаунтов, создать заново, с датами «вчера/позавчера» у переписки):
//   DATABASE_URL=postgres://... AUTH_MODE=mock npm run seed:demo -- --reset
// Работает с базой напрямую (Postgres), поэтому НЕ запускайте с прод-адресом без ревью. Для локального PGlite: DATABASE_URL=pglite:.data/db
// при остановленном dev-сервере (файл базы один).
import { seedDemo, resetDemo } from '../src/server/demo.js';

if (process.argv.includes('--reset')) {
  const url = process.env.DATABASE_URL ?? 'pglite:.data/db';
  const { createDb } = await import('../src/server/db/index.js');
  const { createApp, envFromProcess } = await import('../src/server/app.js');
  const { seedDemoUsers } = await import('../src/server/bootstrap.js');
  const { cryptoRng } = await import('../src/server/draw/algorithm.js');
  const env = envFromProcess();
  if (env.AUTH_MODE !== 'mock') throw new Error('Нужен AUTH_MODE=mock: сид входит под демо-аккаунтами');
  const db = await createDb(url, { migrate: url.startsWith('pglite:') });
  await seedDemoUsers(db);
  const app = createApp({ db, env, now: () => new Date(), rng: cryptoRng, telegram: null, ai: null, defer: () => {} });
  const removed = await resetDemo(db, (path, init) => Promise.resolve(app.fetch(new Request('http://internal' + path, init))));
  console.log(`Готово. Удалено старых групп демо-аккаунтов: ${removed}. Демо создано заново.`);
  process.exit(0);
}

const base = (process.argv[2] ?? process.env.SEED_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const codes = await seedDemo((path, init) => fetch(base + path, init));
console.log(codes ? `Готово. Код «до жеребьёвки»: ${codes.before}, «после»: ${codes.after}` : 'Демо-группы уже есть — пропускаю');
