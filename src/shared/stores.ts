// Справочник маркетплейсов: магазин по ссылке, фирменный цвет для плашки и валюта по умолчанию.
// Общий для сервера (парсер) и фронта (плашка магазина у желания, подсказки).

export type StoreId =
  | 'kaspi' | 'wildberries' | 'ozon' | 'flip' | 'sulpak' | 'technodom' | 'alser' | 'mechta'
  | 'halyk' | 'lamoda' | 'aliexpress' | 'amazon' | 'yandex' | 'marwin' | 'meloman' | 'ikea';

export type Store = {
  id: StoreId;
  name: string;
  /** фон плашки */
  color: string;
  currency: string;
  /** как магазин отдаёт данные нашему серверу (он в США): page — карточка со страницы, api — открытый CDN, url — только название из адреса */
  via: 'page' | 'api' | 'url';
};

const LIST: (Store & { host: RegExp })[] = [
  { id: 'kaspi', name: 'Kaspi', color: '#f14635', currency: 'KZT', via: 'url', host: /(^|\.)kaspi\.kz$/ },
  { id: 'wildberries', name: 'Wildberries', color: '#a52f9e', currency: 'RUB', via: 'api', host: /(^|\.)(wildberries\.(ru|kz|by|am|kg|uz)|wb\.ru)$/ },
  { id: 'ozon', name: 'Ozon', color: '#005bff', currency: 'RUB', via: 'url', host: /(^|\.)ozon\.(ru|kz|by)$/ },
  { id: 'flip', name: 'Flip', color: '#e8590c', currency: 'KZT', via: 'page', host: /(^|\.)flip\.kz$/ },
  { id: 'sulpak', name: 'Sulpak', color: '#d0021b', currency: 'KZT', via: 'page', host: /(^|\.)sulpak\.kz$/ },
  { id: 'technodom', name: 'Технодом', color: '#1a8f3c', currency: 'KZT', via: 'page', host: /(^|\.)technodom\.kz$/ },
  { id: 'alser', name: 'Alser', color: '#1d4ed8', currency: 'KZT', via: 'page', host: /(^|\.)alser\.kz$/ },
  { id: 'mechta', name: 'Мечта', color: '#c2410c', currency: 'KZT', via: 'url', host: /(^|\.)mechta\.kz$/ },
  { id: 'halyk', name: 'Halyk Market', color: '#0f7a5c', currency: 'KZT', via: 'page', host: /(^|\.)halykmarket\.kz$/ },
  { id: 'lamoda', name: 'Lamoda', color: '#111111', currency: 'KZT', via: 'url', host: /(^|\.)lamoda\.(kz|ru|by)$/ },
  { id: 'aliexpress', name: 'AliExpress', color: '#e43225', currency: 'RUB', via: 'url', host: /(^|\.)aliexpress\.(ru|com|us)$/ },
  { id: 'amazon', name: 'Amazon', color: '#232f3e', currency: 'USD', via: 'url', host: /(^|\.)amazon\.(com|de|co\.uk)$/ },
  { id: 'yandex', name: 'Яндекс Маркет', color: '#b8860b', currency: 'RUB', via: 'url', host: /(^|\.)market\.yandex\.(ru|kz)$/ },
  { id: 'marwin', name: 'Marwin', color: '#7c3aed', currency: 'KZT', via: 'page', host: /(^|\.)marwin\.kz$/ },
  { id: 'meloman', name: 'Meloman', color: '#be185d', currency: 'KZT', via: 'page', host: /(^|\.)meloman\.kz$/ },
  { id: 'ikea', name: 'IKEA', color: '#0058a3', currency: 'KZT', via: 'page', host: /(^|\.)ikea\.(com|kz)$/ },
];

export function storeOf(url: string | null | undefined): Store | null {
  if (!url) return null;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  const s = LIST.find((x) => x.host.test(host));
  if (!s) return null;
  const { host: _h, ...store } = s;
  // ozon.kz и wildberries.kz показывают цены в тенге
  if (/\.kz$/.test(host) && (s.id === 'ozon' || s.id === 'wildberries')) return { ...store, currency: 'KZT' };
  return store;
}

/** Магазины, которые показываем в подсказке «откуда можно вставить ссылку». */
export const FEATURED_STORES: StoreId[] = ['kaspi', 'wildberries', 'ozon', 'flip', 'sulpak', 'technodom', 'alser', 'halyk'];
/** Все известные магазины (для проверки перевода названий в фронте). */
export const allStores = (): Store[] => LIST.map(({ host: _h, ...s }) => s);
export const storeById = (id: StoreId): Store => {
  const { host: _h, ...s } = LIST.find((x) => x.id === id)!;
  return s;
};

// Грубые курсы для ориентира «≈ в валюте группы»: точность до десятков процентов достаточна,
// цена в вишлисте — подсказка Санте, а не чек.
export const KZT_PER: Record<string, number> = { KZT: 1, RUB: 5.5, USD: 500, EUR: 540 };

export function convert(amount: number, from: string | null | undefined, to: string): number | null {
  const f = KZT_PER[from ?? ''];
  const t = KZT_PER[to];
  if (!f || !t) return null;
  const v = (amount * f) / t;
  const step = v >= 10000 ? 100 : v >= 1000 ? 10 : 1;
  return Math.round(v / step) * step;
}

/** Ссылки поиска товара по названию — Санте, чтобы сравнить цены в нескольких магазинах. */
export function searchLinks(query: string): { store: Store; url: string }[] {
  const q = encodeURIComponent(query.replace(/[«»"]/g, '').trim().slice(0, 80));
  return [
    { store: storeById('kaspi'), url: `https://kaspi.kz/shop/search/?text=${q}` },
    { store: { ...storeById('wildberries'), currency: 'KZT' }, url: `https://global.wildberries.kz/catalog/0/search.aspx?search=${q}` },
    { store: { ...storeById('ozon'), currency: 'KZT' }, url: `https://www.ozon.kz/search/?text=${q}` },
  ];
}
