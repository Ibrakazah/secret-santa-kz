// Единственное место чтения пар для остального кода.
import { and, eq } from 'drizzle-orm';
import type { DBorTx } from '../db/index.js';
import { assignments } from '../db/schema.js';

export async function hasRecipient(db: DBorTx, groupId: string, userId: string) {
  const r = await db.select({ id: assignments.id }).from(assignments).where(and(eq(assignments.groupId, groupId), eq(assignments.giverId, userId)));
  return r.length > 0;
}

/** Пара, где я даритель. */
export async function asGiver(db: DBorTx, groupId: string, userId: string) {
  const [a] = await db.select().from(assignments).where(and(eq(assignments.groupId, groupId), eq(assignments.giverId, userId)));
  return a ?? null;
}

/** Пара, где я получатель. */
export async function asReceiver(db: DBorTx, groupId: string, userId: string) {
  const [a] = await db.select().from(assignments).where(and(eq(assignments.groupId, groupId), eq(assignments.receiverId, userId)));
  return a ?? null;
}
