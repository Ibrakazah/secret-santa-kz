// Vercel: одна функция на все /api/* (rewrite в vercel.json).
// Node runtime с Web-API обработчиком: экспортируем объект с fetch(Request) → Response.
import { waitUntil } from '@vercel/functions';
import { bootstrap } from '../src/server/bootstrap.js';

type App = Awaited<ReturnType<typeof bootstrap>>;
let appPromise: Promise<App> | null = null;

// Если холодный старт не достучался до базы (сетевой сбой Neon), не кешируем упавший промис:
// иначе инстанс отвечал бы ошибкой на всё до перезапуска. Следующий запрос попробует заново.
function getApp() {
  appPromise ??= bootstrap((p) => waitUntil(p.catch(() => {}))).catch((e) => {
    appPromise = null;
    throw e;
  });
  return appPromise;
}
getApp().catch(() => {});

export default {
  async fetch(req: Request) {
    try {
      const app = await getApp();
      return app.fetch(req);
    } catch (e) {
      console.error('bootstrap failed', e);
      return Response.json({ error: { code: 'internal', message: 'Сервер просыпается, повторите через секунду' } }, { status: 503, headers: { 'x-santa-booting': '1' } }); // клиент (lib/api.ts) повторит запрос сам
    }
  },
};
