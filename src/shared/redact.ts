// Анонимность чата: скрытие личных данных в тексте сообщения (на сервере, ДО записи в базу).
// Скрывает имена и никнеймы всех участников группы (регистр, ё/е, склонения, транслитерация кириллица↔латиница, буквы вразнобой
// «А л и я» / «A-l-i-y-a», слово с пробелом внутри «Бек зат», ударения, гомоглифы и цифры-замены «Al1ya», уменьшительные «Маша», «Динуля»),
// @username, телефоны, почту, ссылки на мессенджеры и соцсети, «меня зовут X», «я X» и подписи.
// Обычный текст не трогаем: слово скрывается, только если оно совпало с именем участника ЭТОЙ группы.
// Оригинал не сохраняется нигде; чистая функция без ввода-вывода — одинаково работает на сервере и в тестах.

export const MASK = '▒▒▒';

export type RedactGroup = string[] | { names: string[] };
export type RedactResult = { text: string; masked: boolean; count: number };

// ---------- нормализация: NFKC, без ударений и невидимых знаков, греческие двойники ----------
const GREEK: Record<string, string> = {
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X', Δ: 'A',
  α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', η: 'n', μ: 'm',
};
const INVISIBLE = /[​-‍⁠﻿­\u0000]/;
const MARK = /\p{M}/u;

type Norm = { s: string; from: number[]; to: number[] };

/** Нормализованный текст и для каждой его позиции — границы исходного фрагмента (чтобы маскировать оригинал, а не копию). */
function normalize(text: string): Norm {
  let s = '';
  const from: number[] = [];
  const to: number[] = [];
  const chars = [...text];
  let pos = 0;
  for (let i = 0; i < chars.length; ) {
    const start = pos;
    let cluster = chars[i];
    pos += chars[i].length;
    i++;
    while (i < chars.length && MARK.test(chars[i])) {
      cluster += chars[i];
      pos += chars[i].length;
      i++;
    }
    let out = '';
    for (const ch of cluster.normalize('NFKC')) {
      if (INVISIBLE.test(ch) || MARK.test(ch)) continue;
      out += GREEK[ch] ?? ch;
    }
    for (let k = 0; k < out.length; k++) {
      from.push(start);
      to.push(pos);
    }
    s += out;
  }
  return { s, from, to };
}

// ---------- фонетический ключ: кириллица и латиница сводятся к одному алфавиту ----------
const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'Z', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'H', ц: 'C', ч: 'X', ш: 'S', щ: 'S', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'iu', я: 'ia',
  қ: 'k', ғ: 'g', ң: 'n', ү: 'u', ұ: 'u', ө: 'o', і: 'i', һ: 'H', ә: 'a',
};
// Латинские двойники кириллических букв: «Aлия» с латинской A (смешанные слова)
const LAT_TO_CYR: Record<string, string> = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };
const HAS_CYR = /[а-яёқғңүұөіһә]/;
const HAS_LAT = /[a-z]/;

export function phon(word: string): string {
  let w = word.toLowerCase().replace(/(.)\1+/gu, '$1'); // растяжки «Алияяя», удвоенные буквы
  if (HAS_CYR.test(w) && HAS_LAT.test(w)) w = w.replace(/[a-z]/g, (ch) => LAT_TO_CYR[ch] ?? ch);
  let out = '';
  for (const ch of w) out += CYR[ch] ?? ch;
  out = out
    .replace(/shch|sch/g, 'S').replace(/zh/g, 'Z').replace(/kh/g, 'H').replace(/ts|tz/g, 'C').replace(/ch/g, 'X').replace(/sh/g, 'S')
    .replace(/yo|ye/g, 'e').replace(/ya|ja/g, 'ia').replace(/yu|ju/g, 'iu').replace(/[yj]/g, 'i')
    .replace(/q/g, 'k').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k');
  return out.replace(/(.)\1+/g, '$1');
}

// ---------- формы имени ----------
const KZ_SUFFIXES = ['ге', 'ке', 'ға', 'қа', 'ны', 'ні', 'ды', 'ді', 'ты', 'ті', 'ның', 'нің', 'дың', 'дің', 'тың', 'тің', 'мен', 'пен', 'бен', 'да', 'де', 'та', 'те', 'дан', 'ден', 'тан', 'тен', 'нан', 'нен'];
// уменьшительные и ласкательные окончания: Дана → Данка, Данечка; Бекзат → Бекзатик, Бекзатушка; Алия → Алик
const TAILS = ['к', 'ка', 'ку', 'ки', 'ке', 'ик', 'ика', 'ику', 'ек', 'ок', 'с', 'ша', 'ся', 'ся', 'уля', 'уся', 'юша', 'уша', 'ушка', 'юшка', 'ечка', 'очка', 'ичка', 'енька', 'онька', 'чик', 'чка', 'ыч', 'жан', 'як', 'ёк', 'ёнок'];
const CUT_TAILS = ['', 'а', 'я', 'к', 'ка', 'с', 'ик', 'ша', 'ля', 'ся', 'уля', 'ушка', 'очка', 'чик'];
// имена, совпадающие с обычными словами: скрываем только написанные с заглавной («Роза», но не «розы»)
const COMMON_WORD_NAMES = new Set(['роза', 'вера', 'надежда', 'любовь', 'лилия', 'белла', 'мира', 'злата', 'лада', 'rose', 'hope', 'joy', 'grace', 'faith', 'will', 'mark', 'bill', 'dawn', 'april', 'june']);

// семьи имён: полные, уменьшительные и латинские варианты; если в группе есть одно — скрываем все
const FAMILIES: string[][] = [
  ['дмитрий', 'дима', 'димка', 'митя', 'димон', 'димочка', 'митька', 'dmitry', 'dima', 'mitya'],
  ['павел', 'паша', 'павлик', 'пашка', 'павлуша', 'пашенька', 'pasha', 'pavel'],
  ['мария', 'маша', 'машка', 'маруся', 'машенька', 'мари', 'маня', 'masha', 'maria', 'marusya'],
  ['ольга', 'оля', 'олька', 'олечка', 'олюшка', 'olya', 'olga'],
  ['александр', 'саша', 'саня', 'санек', 'сашка', 'шура', 'алекс', 'sasha', 'sanya', 'alex', 'alexander', 'aleksandr', 'alexandr', 'aleksander'],
  ['александра', 'саша', 'шура', 'сашенька', 'алекса', 'alexandra', 'aleksandra', 'sasha'],
  ['алибек', 'алик', 'али'],
  ['алия', 'алька', 'алиюшка', 'алечка'],
  ['ерлан', 'ерик', 'ера', 'ерка'],
  ['анастасия', 'настя', 'ася', 'настюша', 'стася', 'nastya'],
  ['екатерина', 'катя', 'катюша', 'катерина', 'катька', 'katya', 'ekaterina'],
  ['елена', 'лена', 'леночка', 'алена', 'lena'],
  ['наталья', 'наталия', 'наташа', 'ната', 'natasha'],
  ['татьяна', 'таня', 'танюша', 'tanya'],
  ['анна', 'аня', 'анюта', 'анечка', 'аннушка', 'anya'],
  ['сергей', 'сережа', 'серега', 'серый', 'sergey', 'serezha'],
  ['андрей', 'андрюша', 'андрюха', 'дрюня', 'andrey'],
  ['алексей', 'алеша', 'леша', 'леха', 'alexey', 'aleksey', 'alyosha'],
  ['михаил', 'миша', 'мишка', 'мишаня', 'mikhail', 'misha'],
  ['иван', 'ваня', 'ванька', 'vanya'],
  ['николай', 'коля', 'колян', 'kolya', 'nikolay'],
  ['владимир', 'вова', 'володя', 'вовка', 'влад', 'vova', 'vladimir'],
  ['виктор', 'витя', 'витек', 'vitya'],
  ['евгений', 'женя', 'женек', 'zhenya'],
  ['евгения', 'женя', 'женечка'],
  ['юлия', 'юля', 'юлька', 'yulya'],
  ['ирина', 'ира', 'ирка', 'irina'],
  ['светлана', 'света', 'светка', 'svetlana'],
  ['людмила', 'люда', 'мила', 'lyuda'],
  ['артем', 'тема', 'артемий', 'tema'],
  ['максим', 'макс', 'максик', 'maks'],
  ['даниил', 'данил', 'даня', 'данила', 'daniil', 'danya'],
  ['денис', 'деня', 'дениска'],
  ['роман', 'рома', 'ромка'],
  ['кирилл', 'кира', 'кирюша'],
  ['игорь', 'игорек', 'игоряша'],
  ['егор', 'егорка', 'гоша', 'yegor'],
  ['илья', 'илюша', 'илюха'],
  ['никита', 'никитка', 'ника'],
  ['тимур', 'тима', 'тимка', 'тимурка'],
  ['нурлан', 'нурик', 'нуря'],
  ['айгуль', 'айгуля', 'айка'],
  ['айгерим', 'айгеримка', 'айка'],
  ['асель', 'ася', 'асенька'],
  ['аружан', 'аруся', 'аружанка'],
  ['данияр', 'дани', 'даник'],
  ['мадина', 'мади', 'мадинка'],
  ['камила', 'камилла', 'кама', 'камилка'],
  ['диана', 'дианка', 'диночка'],
  ['салтанат', 'салта', 'салтанатик'],
  ['арман', 'армаш', 'армик'],
  ['азамат', 'аза', 'азик'],
  ['марат', 'мара', 'маратик'],
  ['санжар', 'санж', 'санжарик'],
];

const normWord = (w: string) => w.toLowerCase().replace(/ё/g, 'е');
const letters = (w: string) => [...w].length;
const isCap = (w: string) => /^\p{Lu}/u.test(w);

function ruForms(t: string): string[] {
  const forms = new Set<string>([t]);
  const last = t.slice(-1);
  const base = t.slice(0, -1);
  const add = (b: string, ends: string[]) => ends.forEach((e) => forms.add(b + e));
  if (last === 'а') {
    add(base, ['а', 'ы', 'и', 'е', 'у', 'ой', 'ою', 'ей', 'ам', 'ин', 'ина', 'ину', 'иной', 'ины', 'ином', 'ине']);
  } else if (last === 'я') {
    add(base, ['я', 'и', 'е', 'ю', 'ей', 'ею', 'ям', 'ин', 'ина', 'ину', 'иной', 'ины', 'ином', 'ине']);
  } else if (last === 'й') {
    add(base, ['й', 'я', 'ю', 'ем', 'е', 'и', 'ям', 'ев', 'ева', 'еву', 'евой']);
  } else if (last === 'ь') {
    add(base, ['ь', 'я', 'ю', 'ем', 'е', 'и', 'ью', 'ей']);
  } else if (!'оеиуыэю'.includes(last)) {
    add(t, ['а', 'у', 'ом', 'е', 'ы', 'и', 'ов', 'ем', 'ым', 'ой', 'ова', 'ову', 'овой']);
    const m = t.match(/^(.*)[еоё]([лнкцр])$/); // беглая гласная: Павел → Павла, Игорек → Игорька
    if (m) add(m[1] + m[2], ['а', 'у', 'ом', 'е', 'ы', 'ов']);
  }
  if (letters(t) >= 4) add(t, KZ_SUFFIXES);
  return [...forms];
}

type NameIndex = { exact: Set<string>; cap: Set<string>; short: Set<string>; prefixes: string[]; memo: Map<string, boolean> };
const cache = new Map<string, NameIndex>();

const WORD = /\p{L}+/gu;

const FAMILY_BY_KEY = new Map<string, string[][]>();
for (const fam of FAMILIES) for (const m of fam) {
  const k = phon(normWord(m));
  FAMILY_BY_KEY.set(k, [...(FAMILY_BY_KEY.get(k) ?? []), fam]);
}

function buildIndex(names: string[]): NameIndex {
  const exact = new Set<string>();
  const cap = new Set<string>();
  const short = new Set<string>();
  const prefixes = new Set<string>();
  const addKey = (target: Set<string>, f: string) => {
    const k = phon(f);
    if (k.length < 2) return;
    target.add(k);
    if (k.includes('Z')) target.add(k.replace(/Z/g, 'i').replace(/(.)\1+/g, '$1')); // казахское «J» вместо «Zh»: Janar = Жанар
  };
  const addForms = (target: Set<string>, t: string) => {
    for (const f of HAS_CYR.test(t) ? ruForms(t) : [t]) addKey(target, f);
  };
  for (const full of normalize(names.join('\n')).s.split('\n')) {
    for (const m of full.matchAll(WORD)) {
      const t = normWord(m[0]);
      const len = letters(t);
      if (len < 2) continue;
      if (len < 3) {
        short.add(phon(t)); // «Ян», «Ая», «Ли»: скрываем только целое слово с заглавной буквы
        continue;
      }
      if (COMMON_WORD_NAMES.has(t)) {
        addForms(cap, t);
        continue;
      }
      addForms(exact, t);
      // уменьшительные: основа + ласкательный хвост («Данка», «Бекзатик», «Алик»)
      const stem = t.replace(/[аяйь]$/, '');
      if (len >= 4) {
        for (const base of new Set([t, stem])) {
          if (letters(base) < 3) continue;
          for (const tail of TAILS) addKey(exact, base + tail);
        }
      }
      // усечения: «Бека», «Бекс», «Мади», «Динуля», «Алекс»
      if (len >= 5) {
        for (let k = Math.max(3, Math.ceil(len / 2)); k <= len; k++) {
          const p = [...t].slice(0, k).join('');
          if (k === 3 && len < 6) continue;
          for (const tail of CUT_TAILS) if (k + tail.length >= 4 && (k > 3 || phon(p + tail) !== phon(p))) addKey(exact, p + tail);
        }
      }
      // семьи имён (Дмитрий ↔ Дима ↔ Митя)
      for (const fam of FAMILY_BY_KEY.get(phon(t)) ?? []) for (const member of fam) addForms(exact, normWord(member));
      // длинные имена: любое продолжение основы до 3 букв (суффиксы вроде «-жанчик»)
      if (len >= 6) {
        const p = phon(stem);
        if (p.length >= 5) prefixes.add(p);
      }
    }
  }
  return { exact, cap, short, prefixes: [...prefixes], memo: new Map() };
}

function indexFor(names: string[]): NameIndex {
  const key = names.join('\u0001');
  let ix = cache.get(key);
  if (!ix) {
    ix = buildIndex(names);
    if (cache.size > 64) cache.clear();
    cache.set(key, ix);
  }
  return ix;
}

function isNameRaw(ix: NameIndex, word: string): boolean {
  const w = normWord(word);
  const k = phon(w);
  if (k.length < 2) return false;
  if (letters(w) < 3) return ix.short.has(k) && isCap(word);
  if (ix.exact.has(k)) return true;
  if (ix.cap.has(k)) return isCap(word);
  return ix.prefixes.some((p) => k.startsWith(p) && k.length - p.length <= 3);
}

const isName = (ix: NameIndex, word: string) => {
  let r = ix.memo.get(word);
  if (r === undefined) {
    r = isNameRaw(ix, word);
    if (ix.memo.size > 4000) ix.memo.clear();
    ix.memo.set(word, r);
  }
  return r;
};

// ---------- спаны ----------
type Span = { start: number; end: number };

const LIGHT_GAP = /^[\s._\-*·•|\/\\+~]{1,3}$/u;
const DOT_GAP = /^[._\-*·•|\/\\+~]{1,2}$/u;
const SPACE_GAP = /^\s{1,2}$/u;
// цифры-замены: Al1ya, bek3at, 4лия
const LEET_CYR: Record<string, string[]> = { '0': ['о'], '1': ['и'], '3': ['е', 'з'], '4': ['а'], '6': ['б'] };
const LEET_LAT: Record<string, string[]> = { '0': ['o'], '1': ['i', 'l'], '3': ['e', 'z'], '4': ['a'], '6': ['b'] };

function leetVariants(tok: string): string[] {
  let out = [''];
  const LEET = HAS_CYR.test(tok.toLowerCase()) ? LEET_CYR : LEET_LAT;
  for (const ch of tok) {
    if (/\d/.test(ch)) {
      const opts = LEET[ch];
      if (!opts) return [];
      out = out.flatMap((p) => opts.map((o) => p + o));
    } else out = out.map((p) => p + ch);
    if (out.length > 16) return [];
  }
  return out;
}

function nameSpans(text: string, ix: NameIndex): Span[] {
  const toks = [...text.matchAll(WORD)].map((m) => ({ s: m.index!, e: m.index! + m[0].length, w: m[0] }));
  const spans: Span[] = [];
  // 1) обычные слова
  for (const t of toks) if (isName(ix, t.w)) spans.push({ start: t.s, end: t.e });
  // 2) обфускация: буквы вразнобой через пробелы/точки/дефисы/подчёркивания
  for (let i = 0; i < toks.length; i++) {
    let best = -1;
    // 2a) подряд одиночные буквы: «А л и я», «A-l-i-y-a»
    if (letters(toks[i].w) === 1) {
      let joined = toks[i].w;
      for (let j = i + 1; j < toks.length && j < i + 24; j++) {
        if (letters(toks[j].w) !== 1 || !LIGHT_GAP.test(text.slice(toks[j - 1].e, toks[j].s))) break;
        joined += toks[j].w;
        if (j >= i + 2 && isName(ix, joined)) best = j;
      }
    }
    // 2b) куски слова через знак без пробела: «Али.я», «Ал_ия»
    if (best < 0) {
      let joined = toks[i].w;
      for (let j = i + 1; j < toks.length && j < i + 6; j++) {
        if (!DOT_GAP.test(text.slice(toks[j - 1].e, toks[j].s))) break;
        joined += toks[j].w;
        if (isName(ix, joined)) best = j;
      }
    }
    // 2c) слово, разорванное пробелом или переносом строки: «Бек зат», «Ер лан», «Бе кзат»
    if (best < 0) {
      let joined = toks[i].w;
      for (let j = i + 1; j < toks.length && j < i + 3; j++) {
        if (!SPACE_GAP.test(text.slice(toks[j - 1].e, toks[j].s))) break;
        // каждая часть — не имя сама по себе (иначе «Марии и» склеится в «Мариии»), а вместе — имя
        if (isName(ix, toks[j].w) || isName(ix, toks[i].w)) break;
        joined += toks[j].w;
        if (letters(joined) >= (j === i + 1 ? 5 : 6) && isName(ix, joined)) best = j;
      }
    }
    if (best >= 0) {
      spans.push({ start: toks[i].s, end: toks[best].e });
      i = best;
    }
  }
  // 3) слова с цифрами-заменами: «Al1ya», «4лия», «bek3at»
  for (const m of text.matchAll(/(?<![\p{L}\d])(?=[\p{L}\d]*\p{L})(?=[\p{L}\d]*\d)[\p{L}\d]{3,40}/gu)) {
    if (leetVariants(m[0]).some((v) => isName(ix, v))) spans.push({ start: m.index!, end: m.index! + m[0].length });
  }
  // 4) «alia_k», «Алия2004»: хвост из цифр и «_слово» — часть ника
  return spans.map((sp) => extendHandle(text, sp));
}

function extendHandle(text: string, sp: Span): Span {
  let { start, end } = sp;
  for (;;) {
    const rest = text.slice(end);
    const m = rest.match(/^(?:\d+|_+[\p{L}\d]+)/u);
    if (!m) break;
    end += m[0].length;
  }
  for (;;) {
    const before = text.slice(0, start);
    const m = before.match(/[\p{L}\d]+_+$/u);
    if (!m) break;
    start -= m[0].length;
  }
  return { start, end };
}

const STOP_CAPITALIZED = new Set(
  [
    'Вас', 'Вам', 'Вами', 'Вы', 'Ваш', 'Ваша', 'Ваше', 'Вашу', 'Тебя', 'Тебе', 'Тобой', 'Тайный', 'Тайная', 'Тайного', 'Санта', 'Санты', 'Сантой', 'Дед', 'Мороз', 'Снегурочка', 'Новый', 'Новом', 'Друг', 'Подруга', 'Помощник', 'Эльф',
    'Всех', 'Всем', 'Все', 'Всё', 'Маму', 'Папу', 'Маме', 'Папе', 'Мама', 'Папа', 'Бабушку', 'Дедушку', 'Крепко', 'Нежно', 'Горячо', 'Подарок', 'Подарка', 'Подарку', 'Заказ', 'Заказа', 'Ответ', 'Вопрос', 'Выбор', 'Список', 'Вишлист', 'Бюджет', 'Сюрприз', 'Секрет', 'Чат', 'День', 'Вечер', 'Утро',
    'Рад', 'Рада', 'Рады', 'Устал', 'Устала', 'Готов', 'Готова', 'Уверен', 'Уверена', 'Дома', 'Здесь', 'Тут', 'Тоже', 'Сам', 'Сама', 'Просто', 'Уже', 'Еще', 'Ещё', 'Очень', 'Совсем', 'Только', 'Согласен', 'Согласна', 'Благодарен', 'Благодарна', 'Занят', 'Занята', 'Болею', 'Думаю', 'Хочу', 'Люблю', 'Буду', 'Был', 'Была', 'Могу', 'Знаю', 'Не',
    'Santa', 'Secret', 'Friend', 'Fine', 'Good', 'Great', 'Sorry', 'Happy', 'Ready', 'Here', 'Not', 'Sure', 'Hungry', 'Tired', 'Glad', 'Back', 'Just', 'Very', 'Also', 'Still', 'Now', 'Going', 'Thinking', 'Looking', 'Okay', 'Ok', 'Busy', 'Late', 'Home', 'Thanks', 'Everyone', 'Everybody', 'All', 'Gift', 'Order', 'Answer', 'Question',
  ].map((w) => w.toLowerCase()),
);
const STOP_LATIN_NICK = new Set(['name', 'page', 'with', 'from', 'that', 'this', 'have', 'here', 'there', 'will', 'just', 'also', 'your', 'what', 'when', 'then', 'them', 'they', 'been', 'were', 'only', 'more', 'some', 'like', 'good', 'nice', 'wish', 'list', 'such', 'does', 'want']);

function addPatternSpans(text: string, spans: Span[]) {
  const push = (start: number, end: number) => end > start && spans.push({ start, end });
  const re = (src: string, flags: string) => new RegExp(src, flags);

  // почта (в т.ч. «nurlan[at]mail.ru»)
  for (const m of text.matchAll(/[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/gu)) push(m.index!, m.index! + m[0].length);
  for (const m of text.matchAll(/[\p{L}\d._%+-]+\s*[\[(]\s*(?:at|dog|собака)\s*[\])]\s*[\p{L}\d-]+(?:\s*\.\s*[\p{L}\d-]+)+/giu)) push(m.index!, m.index! + m[0].length);
  // @username
  for (const m of text.matchAll(/(?<![\p{L}\d_@])@[\p{L}\d_]{3,32}/gu)) push(m.index!, m.index! + m[0].length);
  // ссылки на мессенджеры и соцсети (в т.ч. без http и с пробелами вокруг точки)
  const hosts = 't\\s?\\.\\s?me|tme(?=\\/)|telegram\\.(?:me|org|dog)|telegra\\.ph|instagram\\.com|instagr\\.am|ig\\.me|wa\\.me|(?:chat\\.|api\\.)?whatsapp\\.com|vk\\.com|vk\\.cc|vkontakte\\.ru|facebook\\.com|fb\\.com|fb\\.me|m\\.me|(?:vm\\.)?tiktok\\.com|twitter\\.com|x\\.com|threads\\.net|linkedin\\.com|ok\\.ru|snapchat\\.com|discord\\.(?:gg|com)|youtube\\.com\\/@|signal\\.me|viber\\.com|linktr\\.ee|taplink\\.cc|github\\.com|gitlab\\.com|behance\\.net|pinterest\\.[a-z]+|medium\\.com|reddit\\.com\\/u';
  for (const m of text.matchAll(re(`(?<![\\p{L}\\d@.-])(?:https?:\\/\\/)?(?:[\\w-]+\\.)*(?:${hosts})(?:[\\/?#][^\\s]*)?`, 'giu'))) push(m.index!, m.index! + m[0].length);
  for (const m of text.matchAll(/(?<![\p{L}\d])(?:tg|tel|whatsapp|viber|skype|sms|mailto):\/\/?[^\s]+/giu)) push(m.index!, m.index! + m[0].length);
  // телефоны: 7/8/+7/0, пробелы, скобки, дефисы и подчёркивания
  for (const m of text.matchAll(/(?<![\p{L}\d])\+?\d[\d\s().\-_]{8,}\d(?![\d])/gu)) {
    const digits = m[0].replace(/\D/g, '');
    const plus = m[0].startsWith('+');
    const phone =
      (digits.length === 11 && '780'.includes(digits[0])) ||
      (digits.length === 10 && '79'.includes(digits[0])) ||
      (plus && digits.length >= 10 && digits.length <= 15);
    if (phone) push(m.index!, m.index! + m[0].length);
  }
  // флаг d у регулярок ниже даёт m.indices: границы первой группы — то, что прячем
  const firstGroup = (m: RegExpMatchArray): [number, number] => m.indices![1]!;
  // «инста: alia_k», «ник - alia», «tg: @alia»; и без двоеточия: «инста alia_k», «мой тг nurlan_k»
  const kw = 'инст(?:а|аграм|агр|ограм)?|insta(?:gram)?|ig|телеграм+|телега|telegram|tg|тг|вацап|ватсап|вотсап|whats\\s?app|вконтакте|вк|vk|snap(?:chat)?|тикток|tiktok|discord|дискорд|ник(?:нейм)?|nick(?:name)?|username|юзер(?:нейм)?|логин|login';
  for (const m of text.matchAll(re(`(?<![\\p{L}])(?:${kw})(?![\\p{L}])\\s*(?:[:=—–-])\\s*@?([A-Za-z\\d_.]{3,32})`, 'giud'))) {
    const [a, b] = firstGroup(m);
    push(a, b);
  }
  for (const m of text.matchAll(re(`(?<![\\p{L}])(?:${kw})(?![\\p{L}])\\s+@?([A-Za-z\\d_.]{4,32})(?![\\p{L}\\d])`, 'giud'))) {
    const [a, b] = firstGroup(m);
    if (!STOP_LATIN_NICK.has(text.slice(a, b).toLowerCase())) push(a, b);
  }
  // «меня зовут X», «my name is X», «зови меня X», «моё имя Нурлан»
  const intro = '(?:меня\\s+зовут|зовут\\s+меня|мо[её]\\s+имя|имя\\s+мо[её]|меня\\s+называют|называй(?:те)?\\s+меня|зови(?:те)?\\s+меня|меня\\s+звать|звать\\s+меня|my\\s+name\\s+is|my\\s+name[’\']s|call\\s+me|i[’\']m\\s+called|менің\\s+атым|менин\\s+атым)(?:\\s*[-—:–]\\s*|\\s+)';
  for (const m of text.matchAll(re(`(?<![\\p{L}])${intro}(\\p{L}[\\p{L}'’-]{1,29})`, 'giud'))) {
    const [a, b] = firstGroup(m);
    push(a, b);
  }
  // «я Алия», «I am Aliya», «I'm Aliya» — только слово с большой буквы, чтобы не ломать «я думаю»
  const capitalized = (m: RegExpMatchArray) => {
    const [a, b] = firstGroup(m);
    const w = text.slice(a, b);
    if (isCap(w) && !STOP_CAPITALIZED.has(w.toLowerCase())) push(a, b);
  };
  // «зовут Нурлан», «name's Nick»: слабее — тоже только с заглавной
  for (const m of text.matchAll(re("(?<![\\p{L}])(?:зовут|звать|атым|name['’]s)(?:\\s*[-—:–]\\s*|\\s+)(\\p{L}[\\p{L}'’-]{2,29})", 'giud'))) capitalized(m);
  for (const m of text.matchAll(re("(?<![\\p{L}])я\\s+(?:[—–-]\\s*)?(\\p{L}[\\p{L}'’-]{2,29})", 'giud'))) capitalized(m);
  for (const m of text.matchAll(re("(?<![\\p{L}])(?:i\\s+am|i['’]m)\\s+(\\p{L}[\\p{L}'’-]{2,29})", 'giud'))) capitalized(m);
  // подписи: «С уважением, Алия», «Твой Ерлан»
  const sign = '(?:с\\s+уважением|с\\s+любовью|искренне(?:\\s+ваш[а]?)?|целую|обнимаю|твой|твоя|ваш|ваша|best\\s+regards|regards|cheers|sincerely|yours)';
  for (const m of text.matchAll(re(`(?<![\\p{L}])${sign}\\s*[,:—–-]?\\s*(\\p{L}[\\p{L}'’-]{2,29})`, 'giud'))) capitalized(m);
}

function merge(text: string, spans: Span[]): Span[] {
  const sorted = [...spans].sort((x, y) => x.start - y.start || y.end - x.end);
  const out: Span[] = [];
  for (const sp of sorted) {
    const last = out[out.length - 1];
    // перекрываются или между ними только пробелы — одна маска («Алия Кенжебаева» → один блок)
    if (last && (sp.start <= last.end || /^\s{1,3}$/.test(text.slice(last.end, sp.start)))) last.end = Math.max(last.end, sp.end);
    else out.push({ ...sp });
  }
  return out;
}

/**
 * Скрывает в тексте личные данные. group — имена участников группы (displayName всех: и дарителя, и получателя, и остальных).
 * Возвращает очищенный текст, признак masked и число скрытых фрагментов.
 */
export function redactIdentity(text: string, group: RedactGroup): RedactResult {
  const names = (Array.isArray(group) ? group : group.names).filter((n) => typeof n === 'string' && n.trim());
  const clean = text.replace(/\u0000/g, ''); // Postgres не принимает NUL в тексте
  const n = normalize(clean);
  const spans: Span[] = [];
  spans.push(...nameSpans(n.s, indexFor(names)));
  addPatternSpans(n.s, spans);
  if (!spans.length) return { text: clean, masked: false, count: 0 };
  const merged = merge(n.s, spans);
  let out = '';
  let pos = 0;
  for (const sp of merged) {
    const start = n.from[sp.start];
    const end = n.to[sp.end - 1];
    out += clean.slice(pos, start) + MASK;
    pos = Math.max(pos, end);
  }
  out += clean.slice(pos);
  return { text: out, masked: true, count: merged.length };
}

/** Есть ли в тексте то, что redactIdentity скроет (для предпросмотра). */
export const wouldRedact = (text: string, group: RedactGroup) => redactIdentity(text, group).masked;
