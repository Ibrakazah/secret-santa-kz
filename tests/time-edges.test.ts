import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, makeGroup, seeded } from './helpers';
import { groups, notifications } from '../src/server/db/schema';
import { runReminders } from '../src/server/jobs';
import { revealStatus } from '../src/server/pairs/reveal';

const cron = (app: any) => app.request('/api/cron', { method: 'POST', headers: { authorization: 'Bearer cron-secret' } });

describe('round15 time', () => {
  it('A: ранний ручной draw — раскрытие по умолчанию считается от ПЛАНОВОГО drawAt', async () => {
    let clock = new Date('2026-12-20T05:00:00Z');
    const env = await setup({ rng: seeded(5), now: () => clock });
    const g = await makeGroup(env.app, ['А', 'Б', 'В'], { drawAt: '2026-12-31T15:00:00Z', exchangeDate: '2026-12-31', tz: 'Asia/Almaty' });
    expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
    const [row] = await env.db.select().from(groups).where(eq(groups.id, g.group.id));
    const st = revealStatus(row, clock);
    console.log('A revealAt', st.revealAt, 'expected 2026-12-31T07:00:00.000Z', 'row.revealAt', row.revealAt);
    expect(st.revealAt).toBe('2026-12-31T07:00:00.000Z');
  });

  it('B: hourIn в полночь не даёт 24 (напоминание ночью)', async () => {
    const env = await setup({ rng: seeded(5), now: () => new Date('2026-12-20T05:00:00Z') });
    const g = await makeGroup(env.app, ['А', 'Б', 'В'], { drawAt: '2026-12-20T05:30:00Z', exchangeDate: '2026-12-23', tz: 'Asia/Almaty' });
    await g.clients[0].post(`/groups/${g.group.id}/draw`);
    // 00:30 Almaty 2026-12-20 => d3 date, hour 0
    const n = await runReminders(env.db, new Date('2026-12-19T19:30:00Z'));
    console.log('B reminders at 00:30 local:', n);
    expect(n).toBe(0);
  });

  it('C: два параллельных cron при <3 участниках — уведомление организатору один раз', async () => {
    let clock = new Date('2026-12-20T05:00:00Z');
    const env = await setup({ rng: seeded(5), now: () => clock });
    const g = await makeGroup(env.app, ['А', 'Б'], { drawAt: '2026-12-20T05:30:00Z', exchangeDate: '2026-12-31', autoDraw: true });
    clock = new Date('2026-12-20T06:00:00Z');
    await Promise.all([cron(env.app), cron(env.app), cron(env.app)]);
    const ns = (await env.db.select().from(notifications)).filter((n) => n.kind === 'autodraw_fail');
    console.log('C autodraw_fail count', ns.length);
    expect(ns.length).toBe(1);
  });

  it('D: два параллельных cron при 3 участниках — одна жеребьёвка, одно уведомление', async () => {
    let clock = new Date('2026-12-20T05:00:00Z');
    const env = await setup({ rng: seeded(5), now: () => clock });
    const g = await makeGroup(env.app, ['А', 'Б', 'В'], { drawAt: '2026-12-20T05:30:00Z', exchangeDate: '2026-12-31', autoDraw: true });
    clock = new Date('2026-12-20T06:00:00Z');
    await Promise.all([cron(env.app), cron(env.app), cron(env.app)]);
    const ns = (await env.db.select().from(notifications)).filter((n) => n.kind === 'drawn');
    console.log('D kinds', [...new Set((await env.db.select().from(notifications)).map((n) => n.kind))], ns.length);
    expect(ns.length).toBe(3);
  });

  it('E: напоминание d3 повторно в тот же день не дублируется; после PATCH той же даты — нет', async () => {
    let clock = new Date('2026-12-20T05:00:00Z');
    const env = await setup({ rng: seeded(5), now: () => clock });
    const g = await makeGroup(env.app, ['А', 'Б', 'В'], { drawAt: '2026-12-20T05:30:00Z', exchangeDate: '2026-12-23' });
    await g.clients[0].post(`/groups/${g.group.id}/draw`);
    clock = new Date('2026-12-20T06:00:00Z');
    await runReminders(env.db, clock); await runReminders(env.db, clock);
    const r = (await env.db.select().from(notifications)).filter((n) => n.kind === 'reminder');
    expect(r.length).toBe(3);
  });

  it('F: PATCH exchangeDate после draw на сегодня, раскрытие уже сегодня 12:00 прошло', async () => {
    let clock = new Date('2026-12-20T09:00:00Z'); // 14:00 Almaty
    const env = await setup({ rng: seeded(5), now: () => clock });
    const g = await makeGroup(env.app, ['А', 'Б', 'В'], { drawAt: '2026-12-20T09:30:00Z', exchangeDate: '2026-12-25' });
    await g.clients[0].post(`/groups/${g.group.id}/draw`);
    const r = await g.clients[0].patch(`/groups/${g.group.id}`, { exchangeDate: '2026-12-20' });
    console.log('F status', r.status, r.text.slice(0, 200));
  });

  it('G: невалидные даты', async () => {
    const env = await setup({ now: () => new Date('2026-12-20T05:00:00Z') });
    for (const ex of ['2026-02-30', '2026-13-01', '0000-01-01', '9999-12-31']) {
      try {
        await makeGroup(env.app, ['А'], { drawAt: '2026-12-20T05:30:00Z', exchangeDate: ex });
        console.log('G accepted', ex);
      } catch (e: any) { console.log('G rejected', ex, String(e.message).slice(0, 60)); }
    }
  });

  it('H: tz экзотика', async () => {
    const env = await setup({ now: () => new Date('2026-12-20T05:00:00Z') });
    for (const tz of ['Pacific/Kiritimati', 'America/Los_Angeles', '+05:00', 'utc', 'Etc/GMT+12', 'Asia/Qostanay', 'Asia/Almaty']) {
      try {
        const g = await makeGroup(env.app, ['А'], { drawAt: '2026-12-20T05:30:00Z', exchangeDate: '2026-12-20', tz });
        const [row] = await env.db.select().from(groups).where(eq(groups.id, g.group.id));
        console.log('H', tz, revealStatus(row, new Date('2026-12-20T05:00:00Z')).revealAt);
      } catch (e: any) { console.log('H rejected', tz, String(e.message).slice(0, 80)); }
    }
  });
});
