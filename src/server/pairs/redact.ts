// Скрытие имён в анонимном чате (серверная часть): имена берём у всех участников группы, текст чистим до записи в БД.
// Сам алгоритм — shared/redact.ts (чистая функция).
import { eq } from 'drizzle-orm';
import type { DBorTx } from '../db/index.js';
import { memberships, users } from '../db/schema.js';
import { redactIdentity, type RedactResult } from '../../shared/redact.js';

/** Имена участников группы для маскировки. Удалённых аккаунтов (имя стёрто) и приставки «Бот » у ботов нет. */
export async function groupNames(db: DBorTx, groupId: string): Promise<string[]> {
  const rows = await db
    .select({ name: users.name, isBot: users.isBot, deletedAt: users.deletedAt })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.groupId, groupId));
  return rows.filter((r) => !r.deletedAt).map((r) => (r.isBot ? r.name.replace(/^бот\s+/i, '') : r.name));
}

export async function redactForGroup(db: DBorTx, groupId: string, text: string): Promise<RedactResult> {
  return redactIdentity(text, await groupNames(db, groupId));
}
