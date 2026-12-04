import { createDb } from './index.js';
const url = process.env.DATABASE_URL ?? 'pglite:.data/db';
await createDb(url, { migrate: true });
console.log('migrations applied');
process.exit(0);
