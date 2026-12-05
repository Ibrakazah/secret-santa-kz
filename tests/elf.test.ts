// Эльф-разведчик (ADR-41): анкета с отвлекающими вопросами, вывод для Санты, анонимность.
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { setup, makeGroup, Client } from './helpers';
import { assignments, notifications } from '../src/server/db/schema';
import { parseSurvey, BOT_ANSWER_DELAY_MS } from '../src/server/pairs/elf';
import { ELF_MAX } from '../src/shared/limits';

const TOPIC = 'любит кофе или чай, и какой именно';
const SURVEY = {
  questions: [
    { q: 'Чем согреться в морозный вечер?', options: ['Кофе', 'Чай', 'Какао'] },
    { q: 'Как встречаете Новый год?', options: ['С семьёй', 'С друзьями'] },
    { q: 'Любимый зимний фильм?', options: ['Один дома', 'Ирония судьбы'] },
  ],
  target: 0,
};
const fakeAi = (calls: string[] = []) => ({
  complete: async ({ system, user }: { system: string; user: string }) => {
    calls.push(user);
    if (system.includes('анкету из ровно 3')) return JSON.stringify(SURVEY);
    return JSON.stringify({ report: 'Скорее чай — выбрал его среди тёплых напитков.' });
  },
});

/** Пары в группе из трёх: кто кому дарит. */
async function pairsOf(db: any, groupId: string) {
  return db.select().from(assignments).where(eq(assignments.groupId, groupId));
}

async function drawn(opts: Parameters<typeof setup>[0] = {}) {
  const env = await setup(opts);
  const g = await makeGroup(env.app, ['Аня', 'Боря', 'Вика']);
  expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
  const pairs = await pairsOf(env.db, g.group.id);
  const idx = (id: string) => g.users.findIndex((u) => u.id === id);
  const santa = g.clients[idx(pairs[0].giverId)];
  const receiver = g.clients[idx(pairs[0].receiverId)];
  const third = g.clients.find((c) => c !== santa && c !== receiver)!;
  return { ...env, ...g, santa, receiver, third, pair: pairs[0] };
}

describe('эльф-разведчик', () => {
  it('Санта отправляет эльфа → получатель видит только вопросы → Санта получает вывод', async () => {
    const calls: string[] = [];
    const e = await drawn({ ai: fakeAi(calls) });
    const gid = e.group.id;
    const sent = await e.santa.post(`/groups/${gid}/elf`, { topic: TOPIC });
    expect(sent.status, sent.text).toBe(201);
    expect(sent.json).toMatchObject({ left: ELF_MAX - 1, canAsk: false });
    expect(sent.json.missions[0]).toMatchObject({ topic: TOPIC, status: 'asked', report: null });

    // получатель: анкета без темы и без номера «настоящего» вопроса
    const inbox = await e.receiver.get(`/groups/${gid}/elf/inbox`);
    expect(inbox.json.mission.questions).toHaveLength(3);
    expect(Object.keys(inbox.json.mission).sort()).toEqual(['id', 'questions']);
    expect(inbox.text).not.toContain('кофе или чай');
    expect(inbox.text).not.toContain('target');
    // нужный вопрос где-то среди трёх (место случайное)
    expect(inbox.json.mission.questions.map((q: any) => q.q)).toContain('Чем согреться в морозный вечер?');
    // третий участник анкеты не видит, Санта — тоже (он не получатель этой пары)
    expect((await e.third.get(`/groups/${gid}/elf/inbox`)).json.mission).toBeNull();
    const notesR = (await e.receiver.get('/notifications')).json.items.filter((n: any) => n.kind === 'elf_ask');
    expect(notesR).toHaveLength(1);
    expect(JSON.stringify(notesR)).not.toContain(TOPIC);

    const qs = inbox.json.mission.questions;
    const answers = qs.map((q: any) => ({ choice: q.q.includes('согреться') ? 'Чай' : q.options[0], note: '' }));
    const mid = inbox.json.mission.id;
    expect((await e.third.post(`/groups/${gid}/elf/${mid}/answer`, { answers })).status).toBe(404);
    expect((await e.santa.post(`/groups/${gid}/elf/${mid}/answer`, { answers })).status).toBe(404);
    expect((await e.receiver.post(`/groups/${gid}/elf/${mid}/answer`, { answers: [{ choice: 'Пиво', note: '' }, ...answers.slice(1)] })).status).toBe(400);
    expect((await e.receiver.post(`/groups/${gid}/elf/${mid}/answer`, { answers: answers.slice(1) })).status).toBe(400);
    const ok = await e.receiver.post(`/groups/${gid}/elf/${mid}/answer`, { answers });
    expect(ok.status, ok.text).toBe(204);
    expect((await e.receiver.post(`/groups/${gid}/elf/${mid}/answer`, { answers })).status).toBe(409);
    expect((await e.receiver.get(`/groups/${gid}/elf/inbox`)).json.mission).toBeNull();

    const page = await e.santa.get(`/groups/${gid}/elf`);
    expect(page.json.missions[0]).toMatchObject({ status: 'answered', report: 'Скорее чай — выбрал его среди тёплых напитков.' });
    expect(page.json.canAsk).toBe(true);
    expect((await e.santa.get('/notifications')).json.items.some((n: any) => n.kind === 'elf_report')).toBe(true);
    // модели ушли тема и ответы, но не имена
    expect(calls.join('\n')).toContain('Чай');
    for (const name of ['Аня', 'Боря', 'Вика']) expect(calls.join('\n')).not.toContain(name);
  });

  it('без ИИ — запасная анкета и честный пересказ ответа', async () => {
    const e = await drawn();
    const gid = e.group.id;
    expect((await e.santa.post(`/groups/${gid}/elf`, { topic: TOPIC })).status).toBe(201);
    const m = (await e.receiver.get(`/groups/${gid}/elf/inbox`)).json.mission;
    expect(m.questions).toHaveLength(3);
    const answers = m.questions.map((q: any) => ({ choice: q.q.startsWith('Эльфы собирают') ? null : q.options[1], note: q.q.startsWith('Эльфы собирают') ? 'Настолки' : '' }));
    expect((await e.receiver.post(`/groups/${gid}/elf/${m.id}/answer`, { answers })).status).toBe(204);
    const report = (await e.santa.get(`/groups/${gid}/elf`)).json.missions[0].report;
    expect(report).toContain('Настолки');
    expect(report).toContain('Эльфы собирают пожелания');
  });

  it('одна открытая миссия за раз, всего ELF_MAX; пропуск возвращает эльфа ни с чем', async () => {
    const e = await drawn({ ai: fakeAi() });
    const gid = e.group.id;
    expect((await e.santa.post(`/groups/${gid}/elf`, { topic: TOPIC })).status).toBe(201);
    expect((await e.santa.post(`/groups/${gid}/elf`, { topic: 'размер одежды' })).status).toBe(409);
    for (let i = 0; i < ELF_MAX; i++) {
      if (i > 0) expect((await e.santa.post(`/groups/${gid}/elf`, { topic: `вопрос ${i}` })).status).toBe(201);
      const m = (await e.receiver.get(`/groups/${gid}/elf/inbox`)).json.mission;
      expect((await e.receiver.post(`/groups/${gid}/elf/${m.id}/skip`)).status).toBe(204);
    }
    const page = (await e.santa.get(`/groups/${gid}/elf`)).json;
    expect(page).toMatchObject({ left: 0, canAsk: false });
    expect(page.missions.every((m: any) => m.status === 'skipped' && m.report === null)).toBe(true);
    expect((await e.santa.post(`/groups/${gid}/elf`, { topic: 'ещё' })).status).toBe(409);
    const notes = (await e.santa.get('/notifications')).json.items.filter((n: any) => n.kind === 'elf_report');
    expect(notes[0].title).toContain('ни с чем');
  });

  it('до жеребьёвки и после раскрытия эльфа не отправить; чужим — 404', async () => {
    const env = await setup({ ai: fakeAi() });
    const g = await makeGroup(env.app, ['Аня', 'Боря', 'Вика']);
    expect((await g.clients[0].post(`/groups/${g.group.id}/elf`, { topic: TOPIC })).status).toBe(409);
    const stranger = new Client(env.app);
    await stranger.register('Чужой');
    expect((await stranger.get(`/groups/${g.group.id}/elf`)).status).toBe(404);
    expect((await g.clients[0].post(`/groups/${g.group.id}/draw`)).status).toBe(200);
    expect((await g.clients[0].post(`/groups/${g.group.id}/reveal/open`, { confirmEarly: true })).status).toBe(204);
    const late = await g.clients[1].post(`/groups/${g.group.id}/elf`, { topic: TOPIC });
    expect(late.status).toBe(409);
  });

  it('имена участников в вопросах скрываются — Санта не может подписаться через тему', async () => {
    const e = await drawn({
      ai: {
        complete: async ({ system }: { system: string }) =>
          system.includes('анкету из ровно 3')
            ? JSON.stringify({ ...SURVEY, questions: [{ q: 'Привет от Ани и Бори и Вики! Кофе или чай?', options: ['Кофе', 'Чай'] }, ...SURVEY.questions.slice(1)] })
            : JSON.stringify({ report: 'ok' }),
      },
    });
    expect((await e.santa.post(`/groups/${e.group.id}/elf`, { topic: TOPIC })).status).toBe(201);
    const text = (await e.receiver.get(`/groups/${e.group.id}/elf/inbox`)).text;
    for (const name of ['Аня', 'Ани', 'Бори', 'Вики']) expect(text).not.toContain(name);
  });

  it('получатель-бот отвечает сам, когда Санта заглядывает к эльфу', async () => {
    let now = new Date('2026-12-10T10:00:00Z');
    const env = await setup({ ai: fakeAi(), now: () => now });
    const org = new Client(env.app);
    await org.register('Орг');
    const created = await org.post('/groups', { name: 'Проба', budget: 5000, currency: 'KZT', drawAt: '2026-12-11T10:00:00Z', exchangeDate: '2026-12-20', tz: 'Asia/Almaty', autoDraw: false });
    const gid = created.json.group.id;
    await org.post(`/groups/${gid}/bots`, {});
    await org.post(`/groups/${gid}/bots`, {});
    expect((await org.post(`/groups/${gid}/draw`)).status).toBe(200);
    expect((await org.post(`/groups/${gid}/elf`, { topic: TOPIC })).status).toBe(201);
    expect((await org.get(`/groups/${gid}/elf`)).json.missions[0].status).toBe('asked'); // бот ещё «читает»
    now = new Date(now.getTime() + BOT_ANSWER_DELAY_MS + 1);
    const page = (await org.get(`/groups/${gid}/elf`)).json;
    expect(page.missions[0]).toMatchObject({ status: 'answered', report: 'Скорее чай — выбрал его среди тёплых напитков.' });
    const n = await env.db.select().from(notifications).where(eq(notifications.kind, 'elf_ask'));
    expect(n).toHaveLength(0); // боту уведомления не пишутся
  });

  it('разбор ответа модели отбраковывает кривые анкеты', () => {
    expect(parseSurvey(JSON.stringify(SURVEY))?.questions).toHaveLength(3);
    expect(parseSurvey('```json\n' + JSON.stringify(SURVEY) + '\n```')?.target).toBe(0);
    expect(parseSurvey(JSON.stringify({ ...SURVEY, target: 3 }))).toBeNull();
    expect(parseSurvey(JSON.stringify({ ...SURVEY, questions: SURVEY.questions.slice(0, 2) }))).toBeNull();
    expect(parseSurvey(JSON.stringify({ ...SURVEY, questions: [{ q: 'x', options: ['один'] }, ...SURVEY.questions.slice(1)] }))).toBeNull();
    expect(parseSurvey('не json')).toBeNull();
    // лишний вопрос: главный сохраняется, лишний отвлекающий отбрасывается
    const four = parseSurvey(JSON.stringify({ questions: [...SURVEY.questions, { q: 'Ещё?', options: ['да', 'нет'] }], target: 2 }));
    expect(four?.questions).toHaveLength(3);
    expect(four?.questions[four.target].q).toBe('Любимый зимний фильм?');
  });
});

describe('эльф: раунд атак №21 (ИИ)', () => {
  it('гонка ответов получателя: модель вызывается один раз, а не на каждый параллельный запрос', async () => {
    const calls: string[] = [];
    const base = fakeAi(calls);
    // настоящая модель отвечает секунды — пока она думает, приходят остальные запросы
    const slow = { complete: async (x: { system: string; user: string }) => (await new Promise((r) => setTimeout(r, 50)), base.complete(x)) };
    const e = await drawn({ ai: slow });
    const gid = e.group.id;
    expect((await e.santa.post(`/groups/${gid}/elf`, { topic: TOPIC })).status).toBe(201);
    const m = (await e.receiver.get(`/groups/${gid}/elf/inbox`)).json.mission;
    const answers = m.questions.map((q: any) => ({ choice: q.options[0], note: '' }));
    const before = calls.length;
    const res = await Promise.all(Array.from({ length: 15 }, () => e.receiver.post(`/groups/${gid}/elf/${m.id}/answer`, { answers })));
    expect(res.filter((r) => r.status === 204)).toHaveLength(1);
    expect(res.filter((r) => r.status === 409)).toHaveLength(14);
    // до починки: 11 вызовов модели на квоте Санты
    expect(calls.length - before).toBe(1);
    const page = await e.santa.get(`/groups/${gid}/elf`);
    expect(page.json.missions[0]).toMatchObject({ status: 'answered', report: 'Скорее чай — выбрал его среди тёплых напитков.' });
  });

  it('модель упала при выводе — Санта получает честный пересказ, а не пустоту', async () => {
    const ai = {
      complete: async ({ system }: { system: string }) => {
        if (system.includes('анкету из ровно 3')) return JSON.stringify(SURVEY);
        throw new Error('model down');
      },
    };
    const e = await drawn({ ai });
    const gid = e.group.id;
    await e.santa.post(`/groups/${gid}/elf`, { topic: TOPIC });
    const m = (await e.receiver.get(`/groups/${gid}/elf/inbox`)).json.mission;
    const answers = m.questions.map((q: any) => ({ choice: q.q.includes('согреться') ? 'Чай' : q.options[0], note: '' }));
    expect((await e.receiver.post(`/groups/${gid}/elf/${m.id}/answer`, { answers })).status).toBe(204);
    const r = (await e.santa.get(`/groups/${gid}/elf`)).json.missions[0];
    expect(r.status).toBe('answered');
    expect(r.report).toContain('Чем согреться в морозный вечер?');
    expect(r.report).toContain('Чай');
  });

  it('без ИИ эльф честно говорит Санте, что задал общий вопрос, а с ИИ — нет', async () => {
    const off = await drawn();
    const a = await off.santa.post(`/groups/${off.group.id}/elf`, { topic: TOPIC });
    expect(a.status).toBe(201);
    expect(a.json.generic).toBe(true);
    const on = await drawn({ ai: fakeAi() });
    const b = await on.santa.post(`/groups/${on.group.id}/elf`, { topic: TOPIC });
    expect(b.json.generic).toBe(false);
  });
});
