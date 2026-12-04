// Vercel: одна функция на все /api/* (rewrite в vercel.json).
// Node runtime с Web-API обработчиком: экспортируем объект с fetch(Request) → Response.
import { waitUntil } from '@vercel/functions';
import { bootstrap } from '../src/server/bootstrap.js';

const appPromise = bootstrap((p) => waitUntil(p.catch(() => {})));

export default {
  async fetch(req: Request) {
    const app = await appPromise;
    return app.fetch(req);
  },
};
