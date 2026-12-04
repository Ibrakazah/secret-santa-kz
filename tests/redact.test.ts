// Анонимный чат: имена, телефоны, @ники и ссылки скрываются на сервере до записи в БД (ADR-25).
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { eq } from 'drizzle-orm';
import { setup, makeGroup, seeded, type Client } from './helpers';
import { messages, notifications, assignments } from '../src/server/db/schema';
import { MASK, phon, redactIdentity } from '../src/shared/redact';

const GROUP = ['Алия Кенжебаева', 'Бекзат', 'Дана', 'Ерлан', 'Жанар', 'Aigerim', 'Дмитрий', 'Павел', 'Мария', 'Роза', 'Ян', 'Ольга'];
const M = MASK;

describe('redactIdentity: что скрываем', () => {
  const cases: [string, string, string][] = [
    // имя, регистр, ё/е
    ['имя в приветствии', 'Привет, Алия! Как дела?', `Привет, ${M}! Как дела?`],
    ['регистр', 'АЛИЯ и бекзат', `${M} и ${M}`],
    ['имя и фамилия — один блок', 'Это Алия Кенжебаева, пиши', `Это ${M}, пиши`],
    ['фамилия отдельно', 'Кенжебаевой привет', `${M} привет`],
    ['ё и е', 'ерлан или Ёрлан', `${M} или ${M}`],
    // склонения
    ['дательный', 'Спасибо, Алие', `Спасибо, ${M}`],
    ['винительный', 'Алию я знаю', `${M} я знаю`],
    ['творительный', 'с Бекзатом', `с ${M}`],
    ['родительный -я', 'подарок для Дмитрия', `подарок для ${M}`],
    ['беглая гласная', 'Павлу понравится', `${M} понравится`],
    ['-ия', 'у Марии и с Марией', `у ${M} и с ${M}`],
    ['женское -а', 'Данные про Дану', `Данные про ${M}`],
    ['казахские окончания', 'Ерлан, Бекзатжан', `${M}, ${M}`],
    // транслитерация
    ['латиница', 'Это Aliya', `Это ${M}`],
    ['латиница варианты', 'Aigerim, Aygerim, Айгерим', `${M}, ${M}, ${M}`],
    ['кириллица ↔ латиница', 'Maria, Marya, Мария', `${M}, ${M}, ${M}`],
    ['смесь алфавитов в слове', 'Aлия (латинская A)', `${M} (латинская A)`],
    // обфускация
    ['буквы через пробел', 'А л и я', M],
    ['через дефис латиницей', 'A-l-i-y-a', M],
    ['через точки', 'Б.е.к.з.а.т', M],
    ['с подчёркиванием внутри', 'Али_я', M],
    ['нулевой ширины', 'Бек​зат', M],
    ['хвост ника', 'Алия2004 здесь', `${M} здесь`],
    ['ник с подчёркиванием', 'alia_k', M],
    // контакты
    ['@username', 'пиши @alia_k', `пиши ${M}`],
    ['телефон +7', 'мой номер +7 701 123 45 67', `мой номер ${M}`],
    ['телефон 8 со скобками', '8 (701) 123-45-67', M],
    ['телефон слитно', '87011234567', M],
    ['телефон без кода', '701 123 45 67', M],
    ['почта', 'mail me a.b@mail.ru', `mail me ${M}`],
    ['telegram-ссылка', 'вот https://t.me/alia', `вот ${M}`],
    ['instagram без http', 'смотри instagram.com/alia.k ok', `смотри ${M} ok`],
    ['whatsapp', 'wa.me/77011234567', M],
    ['ник после «инста:»', 'инста: alia_k', `инста: ${M}`],
    ['ник после tg -', 'tg - alia_k', `tg - ${M}`],
    // шаблоны
    ['меня зовут X', 'меня зовут Нурлан', `меня зовут ${M}`],
    ['зови меня X', 'зови меня Нуриком', `зови меня ${M}`],
    ['my name is', 'my name is Nick', `my name is ${M}`],
    ['я X', 'я Нурлан', `я ${M}`],
    ['I am X', "I'm Nick", `I'm ${M}`],
    ['подпись', 'С уважением, Саня', `С уважением, ${M}`],
  ];
  for (const [title, input, expected] of cases) {
    it(title, () => {
      const r = redactIdentity(input, GROUP);
      expect(r.text).toBe(expected);
      expect(r.masked).toBe(true);
      expect(r.count).toBeGreaterThan(0);
    });
  }

  it('считает скрытые фрагменты', () => {
    expect(redactIdentity('Алия, Бекзат и Дана: +7 701 123 45 67', GROUP)).toEqual({ text: `${M}, ${M} и ${M}: ${M}`, masked: true, count: 4 });
  });
});

describe('redactIdentity: обычный текст не ломаем', () => {
  const clean = [
    'Привет! Какой цвет ты любишь?',
    'Я думаю, что кофе — это здорово',
    'я не знаю, что подарить',
    'Хочу кофе и чай и 8 март',
    'У меня 1 500 000 тенге на 3 подарка',
    'Бюджет 10 000 тенге, не больше 25 000',
    'Твой Тайный Санта',
    'Купи данные для отчёта и розетку',
    'Это красная роза?', // «Роза» в группе — имя: проверяем ниже отдельно; здесь слово в нижнем регистре тоже имя
    'Размер M, цвет синий, 5 штук',
    'Позвони мне завтра в 15:30',
    'Сайт https://example.com/gift хорош',
    'Мой любимый автор — Стивен Кинг',
    'Сказал: «Алиса в стране чудес»', // «Алиса» ≠ «Алия»
  ];
  for (const t of clean) {
    it(`«${t.slice(0, 40)}»`, () => {
      const r = redactIdentity(t, GROUP.filter((n) => n !== 'Роза'));
      expect(r.text).toBe(t);
      expect(r.masked).toBe(false);
      expect(r.count).toBe(0);
    });
  }

  it('слово, совпавшее с именем, скрывается только в той группе, где такой участник есть', () => {
    expect(redactIdentity('Подарю Розу', ['Роза', 'Бекзат', 'Дана']).text).toBe(`Подарю ${M}`);
    expect(redactIdentity('Подарю розу', ['Бекзат', 'Дана', 'Ерлан']).text).toBe('Подарю розу');
  });

  it('короткие имена (Ян, Ая, Ли) скрываются как целое слово с заглавной; в слове-родителе имя не режется', () => {
    expect(redactIdentity('Ян, привет', ['Ян', 'Алия', 'Бекзат']).text).toBe(`${M}, привет`);
    expect(redactIdentity('Ая это ты?', ['Ая', 'Дана', 'Ерлан']).text).toBe(`${M} это ты?`);
    expect(redactIdentity('Привет, Ли', ['Ли', 'Дана', 'Ерлан']).text).toBe(`Привет, ${M}`);
    expect(redactIdentity('Янтарь и лиса, ты ли это', ['Ян', 'Ли', 'Дана']).masked).toBe(false); // частица «ли» и слова на «ян»
    expect(redactIdentity('Данные и Даниил', ['Дана']).text).toBe('Данные и Даниил');
  });

  it('имена-омонимы: «Роза» скрываем, а «розы», «вера в чудо», «любовь это» — обычные слова — нет', () => {
    const g = ['Роза', 'Вера', 'Любовь', 'Лилия', 'Бекзат'];
    for (const t of ['Купи розы', 'красивая роза', 'вера в чудо', 'любовь это', 'лилии красивые']) expect(redactIdentity(t, g).text, t).toBe(t);
    expect(redactIdentity('Привет, Роза и Вера', g).text).toBe(`Привет, ${M} и ${M}`);
  });

  it('подписи и «я X» не трогают обычные слова с заглавной', () => {
    for (const t of ['Обнимаю Всех', 'Целую Маму', 'Твой Подарок', 'Ваш Заказ', 'Я Рад', 'Я Устал', "I'm Sure", 'I am Hungry']) expect(redactIdentity(t, ['Алия']).text, t).toBe(t);
  });

  it('текст без группы остаётся как есть; контакты скрываются и без имён', () => {
    expect(redactIdentity('Привет, Алия', []).text).toBe('Привет, Алия');
    expect(redactIdentity('пиши @someone', []).text).toBe(`пиши ${M}`);
  });

  it('фонетический ключ сводит варианты написания', () => {
    expect(phon('Алия')).toBe(phon('Aliya'));
    expect(phon('Алия')).toBe(phon('Alia'));
    expect(phon('Алексей')).toBe(phon('Alexey'));
    expect(phon('Дмитрий')).toBe(phon('Dmitry'));
    expect(phon('Ерлан')).toBe(phon('Yerlan'));
    expect(phon('Жанар')).not.toBe(phon('Данар'));
  });
});

// Обходы скрытия (QA): ударения, гомоглифы, J вместо Zh, разрыв слова, уменьшительные, растяжки, шаблоны контактов.
describe('redactIdentity: обходы', () => {
  const G = ['Алия Кенжебаева', 'Бекзат', 'Дана', 'Ерлан', 'Жанар', 'Жансая', 'Aigerim', 'Дмитрий', 'Павел', 'Мария', 'Ольга', 'Динара', 'Александр', 'Мадияр', 'Алибек'];
  const hidden = (t: string, g = G) => {
    const r = redactIdentity(t, g);
    expect(r.masked, t).toBe(true);
    return r.text;
  };
  const noLetters = (t: string) => hidden(t).replace(/[▒\s]/g, '');
  it('ударение, греческие и полноширинные буквы, цифры-замены', () => {
    for (const t of ['Алия́', 'Али́я', 'Αлия', 'Δлия', 'Ａｌｉｙａ', '𝐀𝐥𝐢𝐲𝐚', 'Al1ya', '4лия', 'Ал1я', 'bek3at']) expect(noLetters(t), t).toBe('');
  });
  it('казахская J вместо Zh', () => {
    expect(noLetters('Janar')).toBe('');
    expect(noLetters('Jansaya')).toBe('');
  });
  it('слово разорвано пробелом или переносом строки', () => {
    for (const t of ['Бек зат', 'Бе кзат', 'Ер лан', 'Бе\nкзат']) expect(noLetters(t), t).toBe('');
    expect(redactIdentity('как дела у вас там сегодня', G).masked).toBe(false);
  });
  it('уменьшительные и разговорные формы', () => {
    for (const t of ['Дима', 'Митя', 'Паша', 'Павлик', 'Маша', 'Маруся', 'Оля', 'Олечка', 'Данка', 'Данечка', 'Алька', 'Бека', 'Бекс', 'Ерик', 'Мади', 'Алик', 'Динарочка', 'Динуля', 'Дина', 'Саша', 'Alexander', 'Masha']) expect(noLetters(t), t).toBe('');
  });
  it('растяжки и суффиксы', () => {
    for (const t of ['Алияяя', 'Жансаяя', 'Бекзатушка', 'Ерланчик', 'Жанарочка', 'алия\u200bк']) expect(noLetters(t), t).toBe('');
  });
  it('представления и контакты без двоеточия, ссылки и телефоны', () => {
    for (const t of ['моё имя Нурлан', 'мое имя Нурлан', 'меня звать Нурлан', 'зовут Нурлан', 'менің атым Нурлан', 'инста nurlan_k', 'ник nurlan_k', 'мой тг nurlan_k', 'insta nurlan_k', 'tg://resolve?domain=nurlan', 'github.com/nurlan', 't . me/nurlan', 'tme/nurlan', 'nurlan[at]mail.ru', '＠nurlan', '0701 123 4567', '+7_701_123_45_67']) {
      const out = hidden(t, ['Алия']);
      expect(out, t).not.toMatch(/nurlan|Нурлан|701/i);
    }
  });
  it('символ NUL вырезается', () => {
    expect(redactIdentity('при\u0000вет', ['Алия']).text).toBe('привет');
  });
  it('худший случай по скорости: 1000 знаков одиночных букв', () => {
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) redactIdentity('а б в г д '.repeat(100), G);
    expect((performance.now() - t0) / 20).toBeLessThan(60);
  });
});

// ---------- свойства ----------
const POOL = ['Алия', 'Бекзат', 'Дана', 'Ерлан', 'Жанар', 'Айгерим', 'Мадина', 'Тимур', 'Данияр', 'Сауле', 'Арман', 'Динара', 'Нурлан', 'Ермек', 'Павел', 'Мария', 'Дмитрий', 'Сергей', 'Ольга', 'Камила'];
const SAFE = ['привет', 'как', 'дела', 'подарок', 'люблю', 'кофе', 'книга', 'спасибо', 'хорошо', 'завтра', 'очень', 'хочу', 'узнать', 'цвет', 'размер', 'или', 'что', 'нужно', 'тебе', 'встретимся'];

/** Формы имени, которые алгоритм обязан узнавать (русские падежи). */
function forms(n: string): string[] {
  const last = n.slice(-1);
  const b = n.slice(0, -1);
  if (last === 'а') return [n, b + 'ы', b + 'е', b + 'у', b + 'ой'];
  if (last === 'я') return [n, b + 'и', b + 'е', b + 'ю', b + 'ей'];
  if (last === 'й') return [n, b + 'я', b + 'ю', b + 'ем', b + 'е'];
  if ('оеиуыэю'.includes(last)) return [n]; // Сауле, Ли — не склоняются
  return [n, n + 'а', n + 'у', n + 'ом', n + 'е'];
}
const caseVariant = (s: string, k: number) => (k === 0 ? s : k === 1 ? s.toLowerCase() : k === 2 ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1).toLowerCase());
const words = (t: string) => t.match(/[\p{L}]+/gu) ?? [];
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

describe('redactIdentity: свойства', () => {
  const group = fc.shuffledSubarray(POOL, { minLength: 3, maxLength: 8 });

  it('после очистки в тексте нет имён участников ни в одной форме (регистр, падеж)', () => {
    fc.assert(
      fc.property(group, fc.array(fc.tuple(fc.nat(100), fc.nat(4), fc.nat(3), fc.boolean()), { minLength: 1, maxLength: 5 }), fc.array(fc.constantFrom(...SAFE), { minLength: 2, maxLength: 8 }), (names, picks, filler) => {
        const parts = [...filler];
        const inserted: string[] = [];
        for (const [who, form, cv, comma] of picks) {
          const n = names[who % names.length];
          const f = forms(n)[form % forms(n).length];
          const w = caseVariant(f, cv);
          inserted.push(norm(w));
          parts.splice(Math.min(parts.length, who % (parts.length + 1)), 0, comma ? `${w},` : w);
        }
        const out = redactIdentity(parts.join(' '), names);
        expect(out.masked).toBe(true);
        const left = new Set(words(out.text).map(norm));
        for (const w of inserted) expect(left.has(w), `${w} → ${out.text}`).toBe(false);
        for (const n of names) for (const f of forms(n)) expect(left.has(norm(f)), `${f} → ${out.text}`).toBe(false);
        // обычные слова на месте
        for (const w of filler) expect(left.has(w), w).toBe(true);
        expect(out.text.includes(MASK)).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  it('обычный текст без имён и контактов не меняется; повторная очистка ничего не меняет', () => {
    fc.assert(
      fc.property(group, fc.array(fc.constantFrom(...SAFE), { minLength: 1, maxLength: 12 }), (names, ws) => {
        const t = ws.join(' ');
        const r = redactIdentity(t, names);
        expect(r.text).toBe(t);
        expect(r.masked).toBe(false);
      }),
      { numRuns: 200 },
    );
    fc.assert(
      fc.property(group, fc.array(fc.constantFrom(...SAFE, ...POOL, '+7 701 123 45 67', '@nick_name', 'a@b.kz'), { minLength: 1, maxLength: 10 }), (names, ws) => {
        const once = redactIdentity(ws.join(' '), names);
        expect(redactIdentity(once.text, names).text).toBe(once.text);
      }),
      { numRuns: 200 },
    );
  });

  it('буквы имени вразнобой через пробел, точки, дефисы и подчёркивания тоже скрываются', () => {
    fc.assert(
      fc.property(group, fc.nat(100), fc.constantFrom(' ', '.', '-', '_', ' . '), fc.constantFrom(...SAFE), (names, who, sep, filler) => {
        const n = names[who % names.length];
        const spaced = [...n].join(sep);
        const out = redactIdentity(`${filler} ${spaced} ${filler}`, names);
        const letters = norm(out.text).replace(/[^\p{L}]/gu, '');
        expect(letters.includes(norm(n)), `${spaced} → ${out.text}`).toBe(false);
        expect(out.masked).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('телефоны любой разметки скрываются', () => {
    const digits = fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 10, maxLength: 10 });
    fc.assert(
      fc.property(digits, fc.constantFrom('+7', '8', '7'), fc.constantFrom(' ', '-', ''), (d, prefix, sep) => {
        const num = `${prefix}${sep}${d.slice(0, 3).join('')}${sep}${d.slice(3, 6).join('')}${sep}${d.slice(6, 8).join('')}${sep}${d.slice(8).join('')}`;
        const out = redactIdentity(`звони ${num} вечером`, []);
        expect(out.text, num).toBe(`звони ${MASK} вечером`);
      }),
      { numRuns: 200 },
    );
  });
});

// ---------- в чате ----------
async function drawnGroup() {
  const env = await setup({ rng: seeded(21) });
  const g = await makeGroup(env.app, ['Алия', 'Бекзат', 'Дана', 'Ерлан']);
  await g.clients[0].post(`/groups/${g.group.id}/draw`);
  const names = new Map<string, Client>(g.clients.map((c) => [c.label, c]));
  const pair = async (giver: Client) => {
    const recipientName = (await giver.get(`/groups/${g.group.id}/recipient`)).json.name as string;
    return { giver, receiver: names.get(recipientName)! };
  };
  return { ...env, ...g, pair };
}

describe('чат: имена скрываются в обе стороны', () => {
  it('даритель пишет имена — получатель видит «▒▒▒», в базе оригинала нет, ответ помечен masked/hidden', async () => {
    const { clients, group, pair, db } = await drawnGroup();
    const { giver, receiver } = await pair(clients[0]);
    const text = `Привет, ${receiver.label}! Я ${giver.label}, мой номер +7 701 123 45 67, пиши @${giver.label}_k`;
    const sent = await giver.post(`/groups/${group.id}/chat/recipient`, { text });
    expect(sent.status).toBe(201);
    expect(sent.json.masked).toBe(true);
    expect(sent.json.hidden).toBeGreaterThanOrEqual(4);
    expect(sent.json.text).not.toContain(receiver.label);
    expect(sent.json.text).not.toContain(giver.label);
    expect(sent.json.text).not.toContain('701');
    expect(sent.json.text).toContain(MASK);
    expect(Object.keys(sent.json).sort()).toEqual(['at', 'hidden', 'masked', 'mine', 'seq', 'text']);

    const inbox = (await receiver.get(`/groups/${group.id}/chat/santa`)).json.messages;
    expect(inbox).toHaveLength(1);
    expect(inbox[0].text).toBe(sent.json.text);
    expect(inbox[0].masked).toBe(true);
    for (const n of ['Алия', 'Бекзат', 'Дана', 'Ерлан']) expect(inbox[0].text).not.toContain(n);

    // оригинал нигде не хранится
    const rows = await db.select().from(messages);
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toBe(sent.json.text);
    expect(rows[0].body).not.toContain(receiver.label);
    expect(rows[0].masked).toBe(sent.json.hidden);
    // и у самого дарителя в его треде тоже уже очищено
    const mine = (await giver.get(`/groups/${group.id}/chat/recipient`)).json.messages;
    expect(mine[0].text).toBe(sent.json.text);
  });

  it('получатель отвечает с именем — Санта видит маску (в обратную сторону тоже)', async () => {
    const { clients, group, pair } = await drawnGroup();
    const { giver, receiver } = await pair(clients[1]);
    const r = await receiver.post(`/groups/${group.id}/chat/santa`, { text: `Спасибо, ${giver.label}? Или это Дана? Меня зовут ${receiver.label}` });
    expect(r.json.masked).toBe(true);
    const seen = (await giver.get(`/groups/${group.id}/chat/recipient`)).json.messages[0].text as string;
    for (const n of ['Алия', 'Бекзат', 'Дана', 'Ерлан']) expect(seen).not.toContain(n);
    expect(seen).toContain(MASK);
  });

  it('обычное сообщение — ровно 4 поля, текст без изменений, лимит 1000 знаков сохранён', async () => {
    const { clients, group, pair } = await drawnGroup();
    const { giver, receiver } = await pair(clients[2]);
    const ok = await giver.post(`/groups/${group.id}/chat/recipient`, { text: 'Какой кофе ты любишь?' });
    expect(Object.keys(ok.json).sort()).toEqual(['at', 'mine', 'seq', 'text']);
    expect(ok.json.text).toBe('Какой кофе ты любишь?');
    expect((await giver.post(`/groups/${group.id}/chat/recipient`, { text: 'a'.repeat(1000) })).status).toBe(201);
    expect((await giver.post(`/groups/${group.id}/chat/recipient`, { text: 'a'.repeat(1001) })).status).toBe(400);
    expect((await giver.post(`/groups/${group.id}/chat/recipient`, { text: `${receiver.label} `.repeat(150).slice(0, 1000) })).status).toBe(201);
    const last = (await receiver.get(`/groups/${group.id}/chat/santa`)).json.messages.at(-1);
    expect(last.text.length).toBeLessThanOrEqual(1000);
    expect(last.text).not.toContain(receiver.label);
  });

  it('уведомления и Telegram не содержат ни текста сообщения, ни имён', async () => {
    const { clients, group, pair, db, sent, settle, users: us } = await drawnGroup();
    const { users } = await import('../src/server/db/schema');
    for (let i = 0; i < us.length; i++) await db.update(users).set({ tgChatId: 5000 + i }).where(eq(users.id, us[i].id));
    const { giver, receiver } = await pair(clients[0]);
    await giver.post(`/groups/${group.id}/chat/recipient`, { text: `Секретный текст для ${receiver.label} от ${giver.label}` });
    await receiver.post(`/groups/${group.id}/chat/santa`, { text: `Ответный секрет для ${giver.label}` });
    await settle();
    const all = await db.select().from(notifications);
    const dump = JSON.stringify(all.map((n) => [n.title, n.body])) + JSON.stringify(sent.map((s) => s.text));
    expect(dump).not.toContain('Секретный');
    expect(dump).not.toContain('Ответный секрет');
    expect(dump).not.toContain(`от ${giver.label}`);
  });

  it('старые сообщения (записаны до скрытия) очищаются при чтении', async () => {
    const { clients, group, pair, db } = await drawnGroup();
    const { giver, receiver } = await pair(clients[3]);
    await giver.post(`/groups/${group.id}/chat/recipient`, { text: 'первое' });
    const [a] = await db.select().from(assignments).where(eq(assignments.groupId, group.id));
    const [row] = await db.select().from(messages);
    await db.update(messages).set({ body: `привет ${receiver.label}` }).where(eq(messages.assignmentId, row.assignmentId));
    const m = (await receiver.get(`/groups/${group.id}/chat/santa`)).json.messages[0];
    expect(m.text).toBe(`привет ${MASK}`);
    expect(m.masked).toBe(true);
    expect(a.id).toBeTruthy();
  });

  it('предпросмотр: что будет скрыто, ничего не сохраняется', async () => {
    const { clients, group, db } = await drawnGroup();
    const p = await clients[0].post(`/groups/${group.id}/chat/preview`, { text: 'Я Алия, звони 87011234567' });
    expect(p.status).toBe(200);
    expect(p.json).toEqual({ text: `Я ${MASK}, звони ${MASK}`, masked: true, hidden: 2 });
    const clean = await clients[0].post(`/groups/${group.id}/chat/preview`, { text: 'Просто текст' });
    expect(clean.json).toEqual({ text: 'Просто текст', masked: false, hidden: 0 });
    expect(await db.select().from(messages)).toHaveLength(0);
  });
});

describe('чат: обходы скрытия через API', () => {
  it('разорванное, транслитом с цифрой и уменьшительное имя получателя скрываются до записи', async () => {
    const { clients, group, pair, db } = await drawnGroup();
    const { giver, receiver } = await pair(clients[0]);
    const label = receiver.label;
    const variants: Record<string, string[]> = {
      Алия: ['Алия́', 'А л и я', 'Али я', 'Алька'],
      Бекзат: ['бек зат', 'Бе кзат', 'bek3at', 'Бека'],
      Дана: ['Данка', 'Д а н а', 'Данечка'],
      Ерлан: ['Ер лан', 'Ерик', 'Yerlan'],
    };
    for (const text of variants[label] ?? []) {
      const r = await giver.post(`/groups/${group.id}/chat/recipient`, { text: `привет ${text}` });
      expect(r.status).toBe(201);
      expect(r.json.masked, text).toBe(true);
      expect(r.json.text, text).toBe(`привет ${MASK}`);
    }
    const stored = await db.select().from(messages);
    for (const m of stored) expect(m.body).toBe(`привет ${MASK}`);
  });

  it('символ NUL не роняет отправку (201, а не 500) и не попадает в базу', async () => {
    const { clients, group, pair, db } = await drawnGroup();
    const { giver } = await pair(clients[1]);
    const r = await giver.post(`/groups/${group.id}/chat/recipient`, { text: 'при\u0000вет' });
    expect(r.status).toBe(201);
    expect(r.json.text).toBe('привет');
    expect((await db.select().from(messages))[0].body).toBe('привет');
  });

  it('между жеребьёвкой и раскрытием имя менять нельзя, аватар можно', async () => {
    const { clients } = await drawnGroup();
    const r = await clients[2].patch('/me', { name: 'Привет' });
    expect(r.status).toBe(409);
    expect((await clients[2].patch('/me', { avatar: 'fox' })).status).toBe(200);
    expect((await clients[2].patch('/me', { name: 'Дана', avatar: 'owl' })).status).toBe(200); // то же имя — не смена
  });
});
