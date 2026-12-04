// Демо-данные через публичный API (мок-вход): npm run seed:demo -- http://localhost:8787
// Идемпотентно: если у Алии уже есть демо-группы — ничего не делает. Сама логика — в src/server/demo.ts
// (её же раз в сутки вызывает cron, чтобы вернуть общие демо-аккаунты в исходное состояние).
import { seedDemo } from '../src/server/demo.js';

const base = (process.argv[2] ?? process.env.SEED_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const codes = await seedDemo((path, init) => fetch(base + path, init));
console.log(codes ? `Готово. Код «до жеребьёвки»: ${codes.before}, «после»: ${codes.after}` : 'Демо-группы уже есть — пропускаю');
