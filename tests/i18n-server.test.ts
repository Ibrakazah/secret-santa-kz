// Язык пользователя (ADR-40): хранится в профиле, уведомления пишутся на нём; серверный словарь полный.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { setup, makeGroup } from './helpers';
import { serverKeys } from '../src/server/i18n';

const NAMES = ['Алия', 'Бекзат', 'Дана'];

describe('язык пользователя на сервере', () => {
  it('PATCH /me {lang} сохраняется и отдаётся в /me; мусор отклоняется', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, NAMES);
    expect((await g.clients[1].get('/me')).json.lang).toBe('ru');
    expect((await g.clients[1].patch('/me', { lang: 'kk' })).json.lang).toBe('kk');
    expect((await g.clients[1].get('/me')).json.lang).toBe('kk');
    expect((await g.clients[1].patch('/me', { lang: 'de' })).status).toBe(400);
  });

  it('уведомление о жеребьёвке приходит каждому на его языке, имя группы подставлено', async () => {
    const env = await setup();
    const g = await makeGroup(env.app, NAMES);
    await g.clients[1].patch('/me', { lang: 'kk' });
    await g.clients[2].patch('/me', { lang: 'en' });
    expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
    const first = async (i: number) => (await g.clients[i].get('/notifications')).json.items.find((n: any) => n.kind === 'drawn');
    expect((await first(0)).title).toBe('Жеребьёвка прошла');
    expect((await first(1)).title).toBe('Жеребе тартылды');
    const en = await first(2);
    expect(en.title).toBe('The draw is done');
    expect(en.body).toContain(g.group.name);
    expect(en.body).not.toMatch(/\{group\}/);
  });

  it('каждый русский шаблон уведомлений и бота есть в kk и en', () => {
    const src = ['src/server/notify/events.ts', 'src/server/notify/routes.ts', 'src/server/routes/auth.ts']
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const used = new Set<string>();
    // title/body в events.ts и sx(L, '...') в боте
    for (const m of src.matchAll(/(?:title|body): '([^']+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/sx\([^,]+, '([^']+)'/g)) used.add(m[1].replace(/\\n/g, '\n'));
    for (const m of src.matchAll(/title: kind === 'manual' \? '([^']+)' : kind === 'd0' \? '([^']+)' : '([^']+)'/g)) used.add(m[1]).add(m[2]).add(m[3]);
    for (const m of src.matchAll(/title: edited \? '([^']+)' : '([^']+)'/g)) used.add(m[1]).add(m[2]);
    const { kk, en } = serverKeys();
    expect(used.size).toBeGreaterThan(25);
    expect([...used].filter((k) => !kk.includes(k))).toEqual([]);
    expect([...used].filter((k) => !en.includes(k))).toEqual([]);
  });
});
