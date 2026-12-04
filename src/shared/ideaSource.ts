// База идей из внешнего источника (santa-ideas): разбор ответа, сопоставление категорий с интересами приложения,
// иконки для идей без встроенного двойника и сборка пула для подсказок. Чистые функции без ввода-вывода: сервер и скрипт
// синхронизации используют одно и то же, а тесты — без сети.
import { CATEGORIES, isInappropriateIdea, matchCategories, type CatalogGift, type GiftCategory, type GiftKind } from './gifts.js';

export const IDEAS_SOURCE_DEFAULT = 'https://santa-ideas.vercel.app/api/data';
/** Импортируются только эти статусы источника; remove, fix и прочее пропускаются. */
export const IMPORT_STATUSES = ['new', 'keep'] as const;
/** Категории источника, которые для взрослой группы Тайного Санты не подходят. */
export const EXCLUDED_CATS = ['kids'];

export type SourceIdea = {
  id: string; cat: string; title: string; why: string; min: number | null; max: number | null; q: string; kind: GiftKind; status: string; ord: number;
};
export type ParsedSource = { rev: number | null; ideas: SourceIdea[]; invalid: number; cats: string[] };

// NUL в тексте Postgres не принимает — вырезаем (одна плохая строка не должна ронять всю синхронизацию)
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const ORD_MAX = 1_000_000_000;
const price = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000_000 ? Math.round(v) : null);

/** Формат источника: { rev, data: { cats: [{id, data}], ideas: [{id, data: {cat,title,why,min,max,q,kind,status,note,ord}}], products } }. */
export function parseIdeasSource(json: unknown): ParsedSource {
  const root = (json ?? {}) as any;
  const data = root.data ?? {};
  const ideas: SourceIdea[] = [];
  let invalid = 0;
  const seen = new Set<string>();
  for (const row of Array.isArray(data.ideas) ? data.ideas : []) {
    const id = str(row?.id, 80);
    const d = row?.data ?? {};
    const title = str(d.title, 160);
    if (!id || !ID_RE.test(id) || !title || seen.has(id)) {
      invalid++;
      continue;
    }
    seen.add(id);
    let min = price(d.min);
    let max = price(d.max);
    if (min !== null && max !== null && min > max) [min, max] = [max, min];
    ideas.push({
      id, cat: str(d.cat, 40).toLowerCase() || 'other', title, why: str(d.why, 300), min, max, q: str(d.q, 120) || title,
      kind: d.kind === 'experience' ? 'experience' : 'thing', status: str(d.status, 20).toLowerCase() || 'new',
      ord: typeof d.ord === 'number' && Number.isFinite(d.ord) ? Math.max(-ORD_MAX, Math.min(ORD_MAX, Math.trunc(d.ord))) : 0,
    });
  }
  const cats = (Array.isArray(data.cats) ? data.cats : []).map((c: any) => str(c?.id, 40).toLowerCase()).filter(Boolean);
  return { rev: typeof root.rev === 'number' && Number.isFinite(root.rev) ? root.rev : null, ideas, invalid, cats };
}

const APP_INTERESTS = new Set(CATEGORIES.map((c) => c.id));
export const isAppInterest = (cat: string) => APP_INTERESTS.has(cat);

/** Интерес приложения для идеи: своя категория или — для чужих категорий (handmade, kz, office…) — по словам в названии. null — универсальная. */
export function interestOfIdea(cat: string, title: string, q: string): string | null {
  if (APP_INTERESTS.has(cat)) return cat;
  return matchCategories(`${title} ${q}`)[0] ?? null;
}

// Иконки идей из источника, которых нет во встроенном списке (у встроенных — свои). Остальные получают иконку по хешу id.
const ICONS: Record<string, string> = {
  'hm-bookmark': '📎', 'hm-playlist': '📻', 'hm-recipes': '🧾', 'hm-letter': '✉️', 'hm-photobook': '🖇️', 'hm-jar': '🥡', 'hm-candle': '🪔',
  'hm-cookies': '🥧', 'hm-video': '📽️', 'hm-tea-box': '🧧', 'hm-walk': '🍂', 'hm-knit': '🧣', 'hm-mugs': '☕', 'hm-towel': '🎐',
  'kz-opera': '🎭', 'kz-trip': '🏞️', 'kz-chak': '🍩', 'kz-tea-sweets': '🧁', 'kz-felt': '🐑', 'kz-togyz': '🔘', 'kz-abai': '🪶',
  'kz-ornament': '🗞️', 'kz-honey': '🐝',
  'of-organizer': '🗄️', 'of-mug': '🥛', 'of-planner': '📅', 'of-cactus': '🍀', 'of-mousepad': '🖲️', 'of-snack': '🍿', 'of-headset': '📞', 'of-lamp': '🏮',
  'ex-ski': '🎿', 'ex-cinema': '🎦', 'ex-quest': '🕵️', 'ex-horse': '🐎', 'ex-tasting': '🍽️', 'ex-course': '🧠',
  'mn-choc': '💌', 'mn-toy': '🎄', 'mn-tea': '☘️', 'mn-notebook': '📝', 'mn-candle': '🎇', 'mn-magnet': '🏙️', 'mn-cookies': '🍘',
  'mu-vinyl': '🎵', 'mu-player': '🔉', 'mu-sleeves': '📁', 'mu-uke': '🪕', 'mu-mic': '📢', 'mu-subs': '💽',
  'bk-audio': '📣', 'bk-club': '🥮', 'gm-card': '🀄', 'gm-cube': '🧿', 'sp-rope': '🥅', 'sp-bottle': '🧃',
};
const FALLBACK = ['🎁', '🎀', '🧸', '🎈', '🎉', '🎊', '🎏', '🪅', '🎠', '🎡', '🛍️', '🪁', '🧩', '🔔', '⭐', '🎄', '🍭', '🍡', '🪀', '🛷'];
const BUILTIN_EMOJI = new Map(CATEGORIES.flatMap((c) => c.gifts.map((g) => [g.id, g] as const)));

/** Иконка идеи: у встроенной с тем же id — её; затем из таблицы выше; иначе стабильно по хешу id. */
export function ideaEmoji(id: string): string {
  const b = BUILTIN_EMOJI.get(id);
  if (b) return b.emoji;
  if (Object.hasOwn(ICONS, id) && typeof ICONS[id] === 'string') return ICONS[id];
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FALLBACK[h % FALLBACK.length];
}

export type IdeaRow = { id: string; cat: string; title: string; why: string; min: number | null; max: number | null; q: string; kind: string; status: string; ord?: number };

/** Годится ли строка базы для публичных подсказок. */
export function usableIdea(r: IdeaRow): boolean {
  return (
    (IMPORT_STATUSES as readonly string[]).includes(r.status) &&
    !EXCLUDED_CATS.includes(r.cat) &&
    r.min !== null && r.max !== null && r.max > 0 &&
    !isInappropriateIdea(r.title, r.why, r.q)
  );
}

export const OTHER_CATEGORY: GiftCategory = { id: 'other', title: 'Универсальные идеи', emoji: '🎁', tint: '#7a6a5a', keys: [], gifts: [] };

/**
 * Пул категорий для подсказок из строк gift_ideas. Пусто (нет ни одной годной строки) — встроенный CATEGORIES.
 * Интерес без собственных идей в базе (категории нет в источнике или всё отфильтровано как неуместное) сохраняет встроенные идеи;
 * чужие категории источника (handmade, kz, office…) добавляются к подходящему интересу по словам, остальное — в «Универсальные идеи».
 * У идеи с тем же id, что у встроенной, остаются иконка и условия показа (gate) встроенной: тексты и цены — из базы.
 */
export function poolFromIdeas(rows: IdeaRow[]): { pool: GiftCategory[]; source: 'db' | 'builtin' } {
  const usable = rows.filter(usableIdea).sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0));
  if (!usable.length) return { pool: CATEGORIES, source: 'builtin' };
  const own = new Map<string, CatalogGift[]>(); // идеи категории с тем же id, что у интереса
  const foreign = new Map<string, CatalogGift[]>(); // чужие категории источника (handmade, kz, office…), сопоставленные с интересом
  for (const r of usable) {
    const interest = interestOfIdea(r.cat, r.title, r.q) ?? 'other';
    const b = BUILTIN_EMOJI.get(r.id);
    const gift: CatalogGift = {
      id: r.id, emoji: ideaEmoji(r.id), title: r.title, why: r.why, min: r.min!, max: r.max!, q: r.q, kind: r.kind === 'experience' ? 'experience' : 'thing',
      ...(b?.gate ? { gate: b.gate } : {}),
    };
    const bucket = r.cat === interest ? own : foreign;
    bucket.set(interest, [...(bucket.get(interest) ?? []), gift]);
  }
  const pool: GiftCategory[] = CATEGORIES.map((c) => {
    const mine = own.get(c.id) ?? [];
    const extra = foreign.get(c.id) ?? [];
    // у интереса есть свои идеи в базе — они заменяют встроенные; нет (всё отфильтровано или категории нет в источнике) — остаются встроенные
    const base = mine.length ? mine : c.gifts;
    const ids = new Set(base.map((g) => g.id));
    return { ...c, gifts: [...base, ...extra.filter((g) => !ids.has(g.id))] };
  });
  const other = foreign.get('other');
  if (other?.length) pool.push({ ...OTHER_CATEGORY, gifts: other });
  return { pool, source: 'db' };
}
