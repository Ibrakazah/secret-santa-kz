// Обновляет снимок внешней базы идей tests/i18n-ideas-source.json (его читает tests/i18n-catalog.test.ts).
// Запуск: npm run i18n:ideas. Без зависимостей. Печатает разницу с прошлым снимком и строки без перевода en/kk.
// Порядок в файле: ord, затем id (в источнике порядок не гарантирован).
// Фильтр — копия usableIdea / isInappropriateIdea из src/shared (TS отсюда не импортируется): при правке там поправьте и здесь.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURE = `${ROOT}tests/i18n-ideas-source.json`;
const URL_SRC = process.env.IDEAS_SOURCE_URL || 'https://santa-ideas.vercel.app/api/data';
const FIELDS = ['id', 'cat', 'title', 'why', 'min', 'max', 'q', 'kind', 'status'];

// --- копия src/shared/ideaSource.ts + gifts.ts ---
const IMPORT_STATUSES = ['new', 'keep'];
const EXCLUDED_CATS = ['kids'];
const L = '(?<![\\p{L}])';
const E = '(?![\\p{L}])';
const INAPPROPRIATE = [
  new RegExp(`алког|${L}вин[оа]${E}|виски|коньяк|водк|${L}пив[оа]${E}|пивн|шампанск|ликёр|ликер|${L}ром${E}|текил|${L}джин${E}`, 'iu'),
  /парфюм|духи|туалетн\S* вод|одеколон/iu,
  /бель[её]|трусы|лифчик|бюстгальтер|купальник|пижам|халат|интим|эротич|секс|корсет|чулк|колгот/iu,
  new RegExp(`массажёр|массажер|массажн\\S* (кресл|подуш|пистолет)|${L}спа${E}|${L}саун|${L}бан[яеию]${E}|хаммам|${L}ванн|наволочк|депиляц|эпилятор|бритв|похуден|диет|антицеллюлит`, 'iu'),
  new RegExp(`размер|одежд|футболк|худи|толстовк|свитер|кроссовк|обув|тапоч|перчатк|варежк|${L}носк|джинс|куртк|${L}шапк|${L}ремень${E}|${L}кольц[оаеу]${E}|серьг|браслет|украшени|подвеск|цепочк`, 'iu'),
  new RegExp(`сигар|табак|вейп|кальян|витамин|${L}бад${E}|лекарств|казино|${L}ставк[аи]${E}`, 'iu'),
];
function isInappropriateIdea(...parts) {
  const t = parts.filter(Boolean).join(' ').replace(/новогодн\S* украшени\S*|украшени\S* (для )?(ёлк|елк|дома|интерьер)\S*/giu, '');
  return INAPPROPRIATE.some((r) => r.test(t));
}
function usableIdea(r) {
  return IMPORT_STATUSES.includes(r.status) && !EXCLUDED_CATS.includes(r.cat) && r.min !== null && r.max !== null && r.max > 0 && !isInappropriateIdea(r.title, r.why, r.q);
}
// --- разбор источника: { rev, data: { ideas: [{ id, data: {cat,title,why,min,max,q,kind,status,ord,...} }] } } ---
// Снимок хранит строки как есть (q бывает пустым, статусы remove/fix и «детские» категории тоже остаются): отбор годных делает
// сам тест через usableIdea, а здесь usableIdea нужен только чтобы понять, какие новые строки реально потребуют перевода.
function parse(json) {
  const out = [];
  const seen = new Set();
  for (const row of Array.isArray(json?.data?.ideas) ? json.data.ideas : []) {
    const d = row?.data ?? {};
    if (typeof row?.id !== 'string' || !row.id || seen.has(row.id) || typeof d.title !== 'string' || !d.title.trim()) continue;
    seen.add(row.id);
    out.push({ ord: typeof d.ord === 'number' ? d.ord : 0, row: Object.fromEntries(FIELDS.map((k) => [k, k === 'id' ? row.id : d[k]]).filter(([, v]) => v !== undefined)) });
  }
  return out;
}

const res = await fetch(URL_SRC, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
if (!res.ok) throw new Error(`${URL_SRC}: HTTP ${res.status}`);
const parsed = parse(await res.json());
const fresh = parsed.sort((a, b) => a.ord - b.ord || (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0)).map((p) => p.row);
if (!fresh.length) throw new Error('В источнике нет ни одной идеи — снимок не тронут');

let prev = [];
try {
  prev = JSON.parse(await readFile(FIXTURE, 'utf8'));
} catch {}
const prevById = new Map(prev.map((r) => [r.id, r]));
const freshById = new Map(fresh.map((r) => [r.id, r]));
const added = fresh.filter((r) => !prevById.has(r.id));
const removed = prev.filter((r) => !freshById.has(r.id));
const changed = fresh.filter((r) => prevById.has(r.id) && JSON.stringify(r) !== JSON.stringify(prevById.get(r.id)));
const reordered = !added.length && !removed.length && !changed.length && JSON.stringify(prev.map((r) => r.id)) !== JSON.stringify(fresh.map((r) => r.id));

const text = JSON.stringify(fresh, null, 2) + '\n';
const same = text === (await readFile(FIXTURE, 'utf8').catch(() => ''));
if (!same) await writeFile(FIXTURE, text);

console.log(`Идей в снимке: ${fresh.length}, из них годных для подсказок (usableIdea): ${fresh.filter(usableIdea).length}`);
console.log(`Новых: ${added.length}, удалённых: ${removed.length}, изменённых: ${changed.length}${reordered ? ', изменился только порядок' : ''}`);
console.log(same ? 'Снимок идентичен прошлому, файл не перезаписан.' : 'Снимок перезаписан: tests/i18n-ideas-source.json');
for (const r of added) console.log(`  + ${r.id}`);
for (const r of removed) console.log(`  - ${r.id}`);
for (const r of changed) console.log(`  ~ ${r.id}`);

// --- какие строки новых/изменённых идей не переведены в словарях каталога (поиск строки-ключа в тексте файла) ---
const dicts = { en: await readFile(`${ROOT}src/web/i18n/catalog.en.ts`, 'utf8'), kk: await readFile(`${ROOT}src/web/i18n/catalog.kk.ts`, 'utf8') };
const has = (src, s) => src.includes(`'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}':`) || src.includes(`${JSON.stringify(s)}:`);
const lines = [];
for (const r of [...added, ...changed].filter((r) => r.id.includes('-') && usableIdea(r))) { // как в tests/i18n-catalog.test.ts
  for (const [f, s] of [['title', r.title], ['why', r.why]]) {
    if (!s) continue;
    const miss = Object.keys(dicts).filter((l) => !has(dicts[l], s));
    if (miss.length) lines.push(`  ${r.id} ${f} [нет: ${miss.join(', ')}]: ${s}`);
  }
}
console.log(lines.length ? `Без перевода (${lines.length}):\n${lines.join('\n')}` : 'Новых строк без перевода нет.');
