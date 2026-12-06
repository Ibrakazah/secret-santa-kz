// Бот и эльф отвечают на языке человека-читателя: пробная группа (главное демо) на kk/en — от входа до ответов бота.
import { describe, it, expect } from 'vitest';
import { setup, Client } from './helpers';
import { BOT_NAMES } from '../src/server/bots/store';
import { BOT_ANSWER_DELAY_MS } from '../src/server/pairs/elf';
import { readerLang } from '../src/server/i18n';

type L = 'ru' | 'kk' | 'en' | undefined;

/** Гость «Попробовать за минуту» с интерфейсом на языке lang: пробная группа, жеребьёвка. */
async function trial(lang: L, now?: () => Date) {
  const env = await setup(now ? { now } : {});
  const me = new Client(env.app);
  const reg = await me.post('/auth/mock-register', { name: 'Гость', avatar: 'elf', ...(lang ? { lang } : {}) });
  expect(reg.status, reg.text).toBe(200);
  const r = await me.post('/groups/sandbox', { tz: 'Asia/Almaty' });
  expect(r.status, r.text).toBe(201);
  const gid = r.json.group.id as string;
  expect((await me.post(`/groups/${gid}/draw`)).status).toBe(200);
  return { env, me, gid };
}

async function chat(me: Client, gid: string, texts: string[]) {
  for (const text of texts) expect((await me.post(`/groups/${gid}/chat/recipient`, { text })).status).toBe(201);
  const m = (await me.get(`/groups/${gid}/chat/recipient`)).json.messages as { mine: boolean; text: string }[];
  return m.filter((x) => !x.mine).map((x) => x.text);
}

const CYR = /[а-яё]/i;
const KK_ONLY = /[әғқңөұүһі]/i;
/** Ни полного имени бота, ни его имени без «Бот» (ADR-44: Санта не видит имя получателя до раскрытия). */
const noBotNames = (texts: string[]) => {
  for (const t of texts) for (const n of BOT_NAMES) expect(t).not.toContain(n.replace(/^Бот\s+/, ''));
};

describe('бот пробной группы отвечает на языке Санты', () => {
  it('en: английские ответы на все заготовки, без кириллицы и без имени бота', async () => {
    const { me, gid } = await trial('en');
    const replies = await chat(me, gid, ['Hi!', "What's your favourite colour?", 'Any allergies?', 'What size do you wear?', 'What have you wanted for a long time?', 'Thank you!']);
    expect(replies).toHaveLength(6);
    for (const t of replies) expect(t).not.toMatch(CYR);
    expect(replies[1]).toMatch(/^I love /);
    expect(replies[3]).toMatch(/^Clothes [SMLX]+, shoes \d+ \(EU\)\.$/);
    expect(replies[4]).toMatch(/^I’ve long dreamed of “.+”/);
    noBotNames(replies);
  });

  it('kk: казахские ответы, без имени бота', async () => {
    const { me, gid } = await trial('kk');
    const replies = await chat(me, gid, ['Сәлем!', 'Сенің сүйікті түсің қандай?', 'Аллергияң бар ма?', 'Қандай өлшем киесің?', 'Көптен бері нені қалап жүрсің?', 'Рахмет!']);
    expect(replies).toHaveLength(6);
    for (const t of replies) expect(t).toMatch(KK_ONLY);
    expect(replies[1]).toMatch(/^Маған .* ұнайды 🎨$/);
    expect(replies[3]).toMatch(/^Киім [SMLX]+, аяқ киім \d+\.$/);
    expect(replies[4]).toMatch(/^Көптен армандаймын: «.+»/);
    expect(replies[5]).toMatch(/рахмет|Өзіңе де/i);
    noBotNames(replies);
  });

  it('kk: после лимита — казахское «больше ничего не скажу», всего не больше 7 ответов', async () => {
    const { me, gid } = await trial('kk');
    const replies = await chat(me, gid, Array.from({ length: 9 }, (_, i) => `Сұрақ ${i}`));
    expect(replies).toHaveLength(7);
    expect(replies[6]).toBe('Басқа ештеңе айтпаймын — тосынсый болсын! 🤫');
    noBotNames(replies);
  });

  it('язык по умолчанию (ru), а Санта пишет по-казахски или по-английски — ответ на языке его сообщения', async () => {
    const { me, gid } = await trial(undefined);
    const [kk] = await chat(me, gid, ['Сенің сүйікті түсің қандай?']);
    expect(kk).toMatch(/ұнайды/);
    const ru = await trial(undefined);
    const [r] = await chat(ru.me, ru.gid, ['Какой у тебя любимый цвет?']);
    expect(r).toMatch(/^Люблю /);
    const en = await trial(undefined);
    const [e] = await chat(en.me, en.gid, ['What is your favourite colour?']);
    expect(e).toMatch(/^I love /);
  });

  it('readerLang: сохранённый kk/en важнее текста; ru уточняется по тексту', () => {
    expect(readerLang('en', 'Привет')).toBe('en');
    expect(readerLang('kk', 'Hello')).toBe('kk');
    expect(readerLang('ru', 'Сәлем')).toBe('kk');
    expect(readerLang('ru', 'Hello there')).toBe('en');
    expect(readerLang('ru', 'Hello, Санта')).toBe('ru');
    expect(readerLang(undefined, '🎄')).toBe('ru');
  });
});

describe('эльф в пробной группе: вывод на языке Санты', () => {
  async function elf(lang: L, topic: string) {
    let t = new Date('2026-12-10T10:00:00Z');
    const { me, gid } = await trial(lang, () => t);
    expect((await me.post(`/groups/${gid}/elf`, { topic })).status).toBe(201);
    t = new Date(t.getTime() + BOT_ANSWER_DELAY_MS + 1);
    const m = (await me.get(`/groups/${gid}/elf`)).json.missions[0];
    expect(m.status).toBe('answered');
    return m.report as string;
  }

  it('en: «The elf asked … Answer …» без кириллицы', async () => {
    const report = await elf('en', 'coffee or tea?');
    expect(report).toMatch(/^The elf asked: “.+”\. Answer: “.+”\.$/);
    expect(report).not.toMatch(CYR);
  });

  it('kk: «Эльф сұрады … Жауабы …», вопрос и ответ бота — казахские', async () => {
    const report = await elf('kk', 'кофе ме, шай ма?');
    expect(report).toMatch(/^Эльф сұрады: «.+»\. Жауабы: «.+»\.$/);
    expect(report).toContain('Эльфтер тілек жинап жүр');
  });

  it('ru по умолчанию: русский вывод', async () => {
    expect(await elf(undefined, 'кофе или чай?')).toMatch(/^Эльф спросил: «Эльфы собирают пожелания/);
  });
});

describe('бот-Санта в пробной группе отвечает получателю', () => {
  it('ru и en: ответ приходит, без имён ботов; в группе с другим человеком бот-Санта молчит', async () => {
    for (const lang of ['ru', 'en'] as const) {
      const { me, gid } = await trial(lang);
      expect((await me.post(`/groups/${gid}/chat/santa`, { text: lang === 'en' ? 'Hi Santa!' : 'Привет, Санта!' })).status).toBe(201);
      const m = (await me.get(`/groups/${gid}/chat/santa`)).json.messages as { mine: boolean; text: string }[];
      const replies = m.filter((x) => !x.mine).map((x) => x.text);
      expect(replies).toHaveLength(1);
      if (lang === 'en') expect(replies[0]).not.toMatch(CYR);
      noBotNames(replies);
    }
    // смешанная группа: мгновенный ответ выдал бы, что Санта — бот
    const env = await setup();
    const org = new Client(env.app);
    await org.post('/auth/mock-register', { name: 'Орг', avatar: 'elf' });
    const g = (await org.post('/groups/sandbox', { tz: 'Asia/Almaty' })).json.group;
    const guest = new Client(env.app);
    await guest.post('/auth/mock-register', { name: 'Человек', avatar: 'elf' });
    expect((await guest.post(`/invites/${g.inviteCode}/join`)).status).toBe(200);
    expect((await org.post(`/groups/${g.id}/draw`)).status).toBe(200);
    for (const c of [org, guest]) {
      await c.post(`/groups/${g.id}/chat/santa`, { text: 'Привет, Санта!' });
      const m = (await c.get(`/groups/${g.id}/chat/santa`)).json.messages as { mine: boolean }[];
      expect(m.filter((x) => !x.mine)).toHaveLength(0);
    }
  });
});
