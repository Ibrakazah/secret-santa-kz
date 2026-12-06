import { createDb } from '../src/server/db';
import { createApp } from '../src/server/app';
import { seedDemoUsers } from '../src/server/bootstrap';
import type { Deps, Env } from '../src/server/http';
import type { DB } from '../src/server/db';
import { sql } from 'drizzle-orm';

/** База приложения для тестового «оракула» пар: API до раскрытия не называет получателя даже дарителю (ADR-44). */
const dbByApp = new WeakMap<object, DB>();

export type Sent = { chatId: number; text: string; link?: string | null };

export async function setup(opts: { ai?: Deps['ai']; env?: Partial<Env>; now?: () => Date; fetchPage?: Deps['fetchPage']; rng?: () => number } = {}) {
  const db = await createDb('pglite:memory');
  await seedDemoUsers(db);
  const sent: Sent[] = [];
  const pending: Promise<unknown>[] = [];
  let clock = opts.now ?? (() => new Date());
  const deps: Deps = {
    db,
    env: {
      AUTH_MODE: 'mock',
      PUBLIC_URL: 'https://santa.test',
      AI_MODELS: ['test/model'],
      TELEGRAM_BOT_TOKEN: 'x',
      TELEGRAM_BOT_USERNAME: 'santa_test_bot',
      TELEGRAM_WEBHOOK_SECRET: 'hook-secret',
      CRON_SECRET: 'cron-secret',
      ...opts.env,
    },
    now: () => clock(),
    rng: opts.rng ?? Math.random,
    telegram: { send: async (chatId, text, link) => void sent.push({ chatId, text, link }) },
    ai: opts.ai ?? null,
    defer: (p) => void pending.push(p.catch(() => {})),
    fetchPage: opts.fetchPage,
  };
  const app = createApp(deps);
  dbByApp.set(app, db);
  const settle = async () => {
    while (pending.length) await Promise.all(pending.splice(0));
  };
  return { app, db, deps, sent, settle, setNow: (f: () => Date) => (clock = f) };
}

export type App = Awaited<ReturnType<typeof setup>>['app'];

/** Клиент с собственной cookie — как отдельный браузер. Записывает все ответы для оракула анонимности. */
export class Client {
  cookie = '';
  log: { method: string; path: string; status: number; text: string }[] = [];
  constructor(public app: App, public label = '') {}

  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.request('/api' + path, {
      method,
      headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const sid = setCookie.match(/sid=([^;]*)/)?.[1];
      this.cookie = sid ? `sid=${sid}` : '';
    }
    const text = await res.text();
    this.log.push({ method, path, status: res.status, text });
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not json */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown) => this.req('POST', p, b ?? {});
  put = (p: string, b?: unknown) => this.req('PUT', p, b ?? {});
  patch = (p: string, b?: unknown) => this.req('PATCH', p, b ?? {});
  del = (p: string) => this.req('DELETE', p);

  /**
   * Только для тестов: имя моего получателя прямо из базы (как бы «знает тест», а не клиент). Нужен, потому что
   * GET /recipient до раскрытия имя не отдаёт (ADR-44). Пары нет — undefined.
   */
  async recipientName(groupId: string): Promise<string | undefined> {
    const db = dbByApp.get(this.app);
    if (!db) throw new Error('recipientName: приложение создано не через setup()');
    const me = (await this.get('/me')).json?.id as string;
    const r = await db.execute(sql`select u.name from assignments a join users u on u.id = a.receiver_id where a.group_id = ${groupId}::uuid and a.giver_id = ${me}::uuid`);
    const rows = ((r as { rows?: { name: string }[] }).rows ?? (r as unknown as { name: string }[]));
    this.log.pop(); // служебный /me не должен попадать в журналы запросов тестов
    return rows[0]?.name;
  }

  async register(name: string, avatar = 'elf') {
    const r = await this.post('/auth/mock-register', { name, avatar });
    if (r.status !== 200) throw new Error(`register ${r.status} ${r.text}`);
    return r.json as { id: string; name: string };
  }
}

export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 2 ** 32;
  };
}

export const isoIn = (days: number, from = new Date()) => new Date(from.getTime() + days * 86400_000).toISOString();
export const dateIn = (days: number, from = new Date()) => isoIn(days, from).slice(0, 10);

/** Группа из n участников, все вступили. Первый — организатор. */
export async function makeGroup(app: App, names: string[], extra: Record<string, unknown> = {}) {
  const clients = names.map((n) => new Client(app, n));
  const users = [];
  for (let i = 0; i < clients.length; i++) users.push(await clients[i].register(names[i]));
  const created = await clients[0].post('/groups', {
    name: 'Офис 2026',
    budget: 10000,
    currency: 'KZT',
    drawAt: isoIn(1),
    exchangeDate: dateIn(7),
    tz: 'Asia/Almaty',
    autoDraw: false,
    ...extra,
  });
  if (created.status !== 201) throw new Error(`create ${created.status} ${created.text}`);
  const g = created.json.group;
  for (const c of clients.slice(1)) {
    const j = await c.post(`/invites/${g.inviteCode}/join`);
    if (j.status !== 200) throw new Error(`join ${j.status} ${j.text}`);
  }
  return { clients, users, group: g as { id: string; inviteCode: string } };
}
