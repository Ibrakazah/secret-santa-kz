// Анонимность чата: скрытие личных данных в тексте сообщения (на сервере, ДО записи в базу).
// Скрывает имена и никнеймы всех участников группы (регистр, ё/е, склонения, транслитерация кириллица↔латиница, буквы вразнобой
// «А л и я» / «A-l-i-y-a»), @username, телефоны, почту, ссылки на мессенджеры и соцсети, «меня зовут X», «я X» и подписи.
// Обычный текст не трогаем: слово скрывается, только если оно совпало с именем участника ЭТОЙ группы (и не короче 3 букв).
// Оригинал не сохраняется нигде; чистая функция без ввода-вывода — одинаково работает на сервере и в тестах.

export const MASK = '▒▒▒';

export type RedactGroup = string[] | { names: string[] };
export type RedactResult = { text: string; masked: boolean; count: number };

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
  let w = word.toLowerCase();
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
  if (t.length >= 4) add(t, KZ_SUFFIXES);
  return [...forms];
}

type NameIndex = { exact: Set<string>; prefixes: string[] };
const cache = new Map<string, NameIndex>();

const WORD = /[\p{L}\p{M}][\p{L}\p{M}​-‍⁠﻿­]*/gu;
const ZW = /[​-‍⁠﻿­]/g;
const normWord = (w: string) => w.replace(ZW, '').toLowerCase().replace(/ё/g, 'е');

function buildIndex(names: string[]): NameIndex {
  const exact = new Set<string>();
  const prefixes = new Set<string>();
  for (const full of names) {
    for (const m of full.matchAll(WORD)) {
      const t = normWord(m[0]);
      if ([...t].length < 3) continue; // короче 3 букв не скрываем
      const forms = HAS_CYR.test(t) ? ruForms(t) : [t];
      for (const f of forms) exact.add(phon(f));
      if (t.length >= 6) {
        const p = phon(t.replace(/[аяйь]$/, ''));
        if (p.length >= 5) prefixes.add(p);
      }
    }
  }
  return { exact, prefixes: [...prefixes] };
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

const isName = (ix: NameIndex, word: string) => {
  const k = phon(normWord(word));
  if (k.length < 2) return false;
  if (ix.exact.has(k)) return true;
  return ix.prefixes.some((p) => k.startsWith(p) && k.length - p.length <= 3);
};

// ---------- спаны ----------
type Span = { start: number; end: number };

const LIGHT_GAP = /^[\s._\-*·•|\/\\+~]{1,3}$/u;
const DOT_GAP = /^[._\-*·•|\/\\+~]{1,2}$/u;

function nameSpans(text: string, ix: NameIndex): Span[] {
  const toks = [...text.matchAll(WORD)].map((m) => ({ s: m.index!, e: m.index! + m[0].length, w: m[0] }));
  const spans: Span[] = [];
  // 1) обычные слова
  for (const t of toks) {
    if ([...normWord(t.w)].length >= 3 && isName(ix, t.w)) spans.push({ start: t.s, end: t.e });
  }
  // 2) обфускация: буквы вразнобой через пробелы/точки/дефисы/подчёркивания
  for (let i = 0; i < toks.length; i++) {
    let best = -1;
    // 2a) подряд одиночные буквы: «А л и я», «A-l-i-y-a»
    if ([...toks[i].w].length === 1) {
      let joined = toks[i].w;
      for (let j = i + 1; j < toks.length && j < i + 24; j++) {
        if ([...toks[j].w].length !== 1 || !LIGHT_GAP.test(text.slice(toks[j - 1].e, toks[j].s))) break;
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
    if (best >= 0) {
      spans.push({ start: toks[i].s, end: toks[best].e });
      i = best;
    }
  }
  // 3) «alia_k», «Алия2004»: хвост из цифр и «_слово» — часть ника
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
  ['Вас', 'Вам', 'Вами', 'Вы', 'Ваш', 'Ваша', 'Ваше', 'Вашу', 'Тебя', 'Тебе', 'Тобой', 'Тайный', 'Тайная', 'Тайного', 'Санта', 'Санты', 'Сантой', 'Дед', 'Мороз', 'Снегурочка', 'Новый', 'Новом', 'Друг', 'Подруга', 'Помощник', 'Эльф', 'Santa', 'Secret', 'Friend', 'Fine', 'Good', 'Sorry', 'Happy', 'Ready', 'Here', 'Not']
    .map((w) => w.toLowerCase()),
);

function addPatternSpans(text: string, spans: Span[]) {
  const push = (start: number, end: number) => end > start && spans.push({ start, end });
  const re = (src: string, flags: string) => new RegExp(src, flags);

  // почта
  for (const m of text.matchAll(/[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/gu)) push(m.index!, m.index! + m[0].length);
  // @username
  for (const m of text.matchAll(/(?<![\p{L}\d_@])@[\p{L}\d_]{3,32}/gu)) push(m.index!, m.index! + m[0].length);
  // ссылки на мессенджеры и соцсети (в т.ч. без http)
  const hosts = 't\\.me|telegram\\.(?:me|org|dog)|telegra\\.ph|instagram\\.com|instagr\\.am|ig\\.me|wa\\.me|(?:chat\\.|api\\.)?whatsapp\\.com|vk\\.com|vk\\.cc|vkontakte\\.ru|facebook\\.com|fb\\.com|fb\\.me|m\\.me|(?:vm\\.)?tiktok\\.com|twitter\\.com|x\\.com|threads\\.net|linkedin\\.com|ok\\.ru|snapchat\\.com|discord\\.(?:gg|com)|youtube\\.com\\/@|signal\\.me|viber\\.com|linktr\\.ee|taplink\\.cc';
  for (const m of text.matchAll(re(`(?<![\\p{L}\\d@.-])(?:https?:\\/\\/)?(?:[\\w-]+\\.)*(?:${hosts})(?:[\\/?#][^\\s]*)?`, 'giu'))) push(m.index!, m.index! + m[0].length);
  // телефоны: 7/8/+7, пробелы, скобки и дефисы
  for (const m of text.matchAll(/(?<![\p{L}\d])\+?\d[\d\s().\-]{8,}\d(?![\d])/gu)) {
    const digits = m[0].replace(/\D/g, '');
    const plus = m[0].startsWith('+');
    const phone =
      (digits.length === 11 && '78'.includes(digits[0])) ||
      (digits.length === 10 && '79'.includes(digits[0])) ||
      (plus && digits.length >= 10 && digits.length <= 15);
    if (phone) push(m.index!, m.index! + m[0].length);
  }
  // «инста: alia_k», «ник - alia», «tg: @alia»
  const kw = 'инст(?:а|аграм|агр|ограм)?|insta(?:gram)?|ig|телеграм+|телега|telegram|tg|тг|вацап|ватсап|вотсап|whats\\s?app|вконтакте|вк|vk|snap(?:chat)?|тикток|tiktok|discord|дискорд|ник(?:нейм)?|nick(?:name)?|username|юзер(?:нейм)?|логин|login';
  for (const m of text.matchAll(re(`(?<![\\p{L}])(?:${kw})(?![\\p{L}])\\s*(?:[:=—–-])\\s*@?([A-Za-z\\d_.]{3,32})`, 'giud'))) {
    const [a, b] = (m as any).indices[1];
    push(a, b);
  }
  // «меня зовут X», «my name is X», «зови меня X»
  const intro = '(?:меня\\s+зовут|зовут\\s+меня|мо[её]\\s+имя(?:\\s*[-—:–]\\s*|\\s+)|имя\\s+мо[её]|меня\\s+называют|называй(?:те)?\\s+меня|зови(?:те)?\\s+меня|звать\\s+меня|my\\s+name\\s+is|call\\s+me)\\s+';
  for (const m of text.matchAll(re(`(?<![\\p{L}])${intro}(\\p{L}[\\p{L}'’-]{1,29})`, 'giud'))) {
    const [a, b] = (m as any).indices[1];
    push(a, b);
  }
  // «я Алия», «I am Aliya», «I'm Aliya» — только слово с большой буквы, чтобы не ломать «я думаю»
  const capitalized = (m: RegExpMatchArray) => {
    const [a, b] = (m as any).indices[1] as [number, number];
    const w = text.slice(a, b);
    if (/^\p{Lu}/u.test(w) && !STOP_CAPITALIZED.has(w.toLowerCase())) push(a, b);
  };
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
  const spans: Span[] = [];
  spans.push(...nameSpans(text, indexFor(names)));
  addPatternSpans(text, spans);
  if (!spans.length) return { text, masked: false, count: 0 };
  const merged = merge(text, spans);
  let out = '';
  let pos = 0;
  for (const sp of merged) {
    out += text.slice(pos, sp.start) + MASK;
    pos = sp.end;
  }
  out += text.slice(pos);
  return { text: out, masked: true, count: merged.length };
}

/** Есть ли в тексте то, что redactIdentity скроет (для предпросмотра). */
export const wouldRedact = (text: string, group: RedactGroup) => redactIdentity(text, group).masked;
