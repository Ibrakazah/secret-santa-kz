import { serve } from '@hono/node-server';
import { readFileSync, existsSync } from 'node:fs';
import { bootstrap } from './bootstrap.js';

// Простейшая загрузка .env без зависимостей
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const app = await bootstrap((p) => void p.catch(() => {}));
// Не PORT: его выставляют запускалки фронта (Vite на 5173), и API занял бы чужой порт.
const port = Number(process.env.API_PORT ?? 8787);
serve({ fetch: app.fetch, port });
console.log(`API: http://localhost:${port}/api/health`);
