// Фоновые задачи. Вызываются суточным Vercel Cron через /api/cron и «лениво» — не чаще раза в минуту после запросов к API.
import { and, eq, sql } from 'drizzle-orm';
import type { DB } from './db/index.js';
import { groups, memberships, jobState } from './db/schema.js';
import { runDueAutoDraws } from './draw/service.js';
import { runDueReveals } from './pairs/reveal.js';
import { onReminder, flushOutbox } from './notify/events.js';
import { todayIn, type Deps } from './http.js';
import { purgeOrphanGroups } from './account/orphans.js';

function daysBetween(fromIso: string, toIso: string) {
  return Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / 86400_000);
}

function hourIn(tz: string, now: Date) {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(now));
  } catch {
    return now.getUTCHours();
  }
}

/**
 * Напоминания: за 3 дня, за 1 день, в день вручения — не раньше 08:00 по tz группы (ночью не будим).
 * Гарантированный запуск — Vercel Cron в 05:00 UTC (08:00–10:00 для UTC+3…UTC+5), остальное подхватывает «ленивый» запуск.
 * Пропущенные не шлём пачкой; повтор в тот же день отсекает dedupeKey.
 */
export async function runReminders(db: DB, now: Date) {
  const active = await db.select().from(groups).where(eq(groups.status, 'drawn'));
  let count = 0;
  for (const g of active) {
    const today = todayIn(g.tz, now);
    const left = daysBetween(today, g.exchangeDate);
    const kind = left === 3 ? 'd3' : left === 1 ? 'd1' : left === 0 ? 'd0' : null;
    if (!kind || hourIn(g.tz, now) < 8) continue;
    const members = await db
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.groupId, g.id), eq(memberships.ghost, false)));
    await db.transaction(async (tx) => onReminder(tx, g, members.map((m) => m.userId), kind, g.exchangeDate));
    count++;
  }
  return count;
}

export async function runAllJobs(deps: Deps) {
  const now = deps.now();
  const ran: string[] = [];
  const draws = await runDueAutoDraws(deps.db, deps.rng, now);
  if (draws.length) ran.push(`autodraw:${draws.length}`);
  const reveals = await runDueReveals(deps.db, now);
  if (reveals) ran.push(`reveal:${reveals}`);
  const r = await runReminders(deps.db, now);
  if (r) ran.push(`reminders:${r}`);
  const orphans = await purgeOrphanGroups(deps.db);
  if (orphans) ran.push(`orphans:${orphans}`);
  const sent = await flushOutbox(deps.db, deps.telegram ? (id, t, l, b) => deps.telegram!.send(id, t, l, b) : null, deps.env.PUBLIC_URL);
  if (sent) ran.push(`telegram:${sent}`);
  return ran;
}

/** Не чаще раза в `everySec` — атомарно через upsert, чтобы параллельные запросы не запускали задачи дважды. */
export async function shouldRun(db: DB, name: string, everySec: number, now: Date) {
  const cutoff = new Date(now.getTime() - everySec * 1000).toISOString();
  const res = await db
    .insert(jobState)
    .values({ name, lastRunAt: now })
    .onConflictDoUpdate({
      target: jobState.name,
      set: { lastRunAt: now },
      setWhere: sql`${jobState.lastRunAt} < ${cutoff}::timestamptz`,
    })
    .returning({ name: jobState.name });
  return res.length > 0;
}
