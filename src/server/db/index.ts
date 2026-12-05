import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as schema from './schema.js';

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
export type DBorTx = DB | Tx;
export { schema };

function migrationsDir() {
  const fromCwd = resolve(process.cwd(), 'drizzle');
  if (existsSync(fromCwd)) return fromCwd;
  return fileURLToPath(new URL('../../../drizzle', import.meta.url));
}

/** DATABASE_URL: `pglite:<dir>` | `pglite:memory` | postgres://… */
export async function createDb(url: string, opts: { migrate?: boolean } = {}): Promise<DB> {
  const migrationsFolder = process.env.MIGRATIONS_DIR ?? migrationsDir();
  if (url.startsWith('pglite:')) {
    const { PGlite } = await import('@electric-sql/pglite');
    const { drizzle } = await import('drizzle-orm/pglite');
    const path = url.slice('pglite:'.length);
    if (path !== 'memory') mkdirSync(dirname(resolve(path)), { recursive: true });
    const client = path === 'memory' ? new PGlite() : new PGlite(path);
    const db = drizzle(client, { schema });
    if (opts.migrate !== false) {
      const { migrate } = await import('drizzle-orm/pglite/migrator');
      await migrate(db, { migrationsFolder });
    }
    return db as unknown as DB;
  }
  const { Pool } = await import('pg');
  const { drizzle } = await import('drizzle-orm/node-postgres');
  // база просыпается (Neon) — не ждём бесконечно: через 5 с ошибка соединения уходит клиенту как 503 «просыпаемся», и он повторит
  const pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 5000, ssl: url.includes('localhost') ? undefined : { rejectUnauthorized: false } });
  const db = drizzle(pool, { schema });
  if (opts.migrate) {
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    await migrate(db, { migrationsFolder });
  }
  return db as unknown as DB;
}
