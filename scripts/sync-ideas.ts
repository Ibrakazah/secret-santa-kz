// Ручной запуск синхронизации базы идей: DATABASE_URL=<прод> npm run sync:ideas
// Источник — IDEAS_SOURCE_URL (по умолчанию https://santa-ideas.vercel.app/api/data). Идемпотентно: повторный запуск ничего не меняет.
import { createDb } from '../src/server/db';
import { syncIdeas } from '../src/server/ideas/service';
import { envFromProcess } from '../src/server/app';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Укажите DATABASE_URL (postgres://… или pglite:<папка>)');
  process.exit(1);
}
const db = await createDb(url, { migrate: true });
const r = await syncIdeas({ db, env: envFromProcess(), now: () => new Date() });
console.log(JSON.stringify(r, null, 2));
process.exit(0);
