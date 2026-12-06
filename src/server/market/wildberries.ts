import { clipText } from '../../shared/text.js';
// Wildberries: страница товара закрыта от серверных запросов, но карточки лежат на открытом CDN
// basket-NN.wbbasket.ru — так их грузит и сам сайт. Отсюда название, бренд, фото и история цен.
// Номер «корзины» зависит от номера товара; таблица у WB меняется, поэтому ищем перебором и кешируем.

export type Fetch = (url: string) => Promise<string>;

/** Артикул из ссылок вида /catalog/169218133/detail.aspx, ?nm=…, wb.ru/catalog/…; null — не товар WB. */
export function wbArticle(raw: string): number | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const m = u.pathname.match(/\/catalog\/(\d{5,12})(?:\/|$)/) ?? u.search.match(/[?&](?:nm|card)=(\d{5,12})/);
  return m ? Number(m[1]) : null;
}

const MAX_BASKET = 40;
// Верхние границы томов (vol = nm / 1e5) для корзин 1, 2, 3… — публично известная раскладка WB.
// Она устаревает, поэтому это только первая догадка: дальше соседи и полный перебор.
const VOL_EDGES = [143, 287, 431, 719, 1007, 1061, 1115, 1169, 1313, 1601, 1655, 1919, 2045, 2189, 2405, 2621, 2837, 3053, 3269, 3485, 3701, 3917, 4133, 4349, 4565];
export function guessBasket(vol: number): number {
  const i = VOL_EDGES.findIndex((edge) => vol <= edge);
  return i === -1 ? VOL_EDGES.length + 1 + Math.floor((vol - VOL_EDGES[VOL_EDGES.length - 1]) / 216) : i + 1;
}
const basketCache = new Map<number, number>(); // vol → номер корзины
const missCache = new Map<number, number>(); // nm → когда не нашли: повторный перебор 40 корзин не раньше чем через 10 минут

const two = (n: number) => String(n).padStart(2, '0');
export const wbBase = (basket: number, nm: number) =>
  `https://basket-${two(basket)}.wbbasket.ru/vol${Math.floor(nm / 1e5)}/part${Math.floor(nm / 1e3)}/${nm}`;

/** Поля card.json, которые мы читаем; остальное WB меняет как хочет, поэтому всё unknown и приводится на месте. */
type WbCard = { imt_name?: unknown; nm_id?: unknown; selling?: { brand_name?: unknown }; media?: { photo_count?: unknown } };

async function findBasket(nm: number, get: Fetch): Promise<{ basket: number; card: WbCard }> {
  const vol = Math.floor(nm / 1e5);
  const tryOne = async (b: number) => {
    const card: WbCard | null = JSON.parse(await get(`${wbBase(b, nm)}/info/ru/card.json`));
    if (!card?.imt_name && !card?.nm_id) throw new Error('empty');
    return { basket: b, card: card as WbCard };
  };
  const cached = basketCache.get(vol);
  if (cached) {
    try {
      return await tryOne(cached);
    } catch {
      basketCache.delete(vol);
    }
  }
  if ((missCache.get(nm) ?? 0) > Date.now()) throw new Error('not found recently');
  // сначала догадка и соседи (обычно 1 запрос), потом все корзины разом
  const g = guessBasket(vol);
  const near = [g, g + 1, g - 1, g + 2, g - 2].filter((b) => b >= 1 && b <= MAX_BASKET);
  const all = Array.from({ length: MAX_BASKET }, (_, i) => i + 1).filter((b) => !near.includes(b));
  let found: { basket: number; card: WbCard };
  try {
    found = await Promise.any(near.map(tryOne));
  } catch {
    // том далеко за известной раскладкой — такого товара почти наверняка нет, не перебираем
    if (vol > VOL_EDGES[VOL_EDGES.length - 1] * 2) throw new Error('unknown volume');
    try {
      found = await Promise.any(all.map(tryOne));
    } catch (e) {
      if (missCache.size > 5000) missCache.clear();
      missCache.set(nm, Date.now() + 10 * 60_000);
      throw e;
    }
  }
  basketCache.set(vol, found.basket);
  return found;
}

export type WbProduct = { title: string; imageUrl: string | null; price: number | null; currency: string | null; priceNote: string | null };

export async function wildberries(nm: number, get: Fetch): Promise<WbProduct> {
  const { basket, card } = await findBasket(nm, get);
  const base = wbBase(basket, nm);
  const brand = String(card.selling?.brand_name ?? '').trim();
  let name = String(card.imt_name ?? '').trim();
  if (brand && !name.toLowerCase().includes(brand.toLowerCase())) name = `${brand} — ${name}`;

  let price: number | null = null;
  let priceNote: string | null = null;
  try {
    const hist = JSON.parse(await get(`${base}/info/price-history.json`));
    const last = Array.isArray(hist) ? hist[hist.length - 1] : null;
    const kop = last?.price?.RUB;
    if (typeof kop === 'number' && kop > 0) {
      price = Math.round(kop / 100);
      priceNote = last.dt ? `по истории цен WB на ${new Date(last.dt * 1000).toLocaleDateString('ru-RU')}` : 'по истории цен WB';
    }
  } catch {
    /* у части товаров истории нет — цену человек впишет сам */
  }
  return {
    title: clipText(name, 120),
    imageUrl: Number(card.media?.photo_count ?? 1) > 0 ? `${base}/images/c516x688/1.webp` : null,
    price,
    currency: price != null ? 'RUB' : null,
    priceNote,
  };
}

export const _resetWbCache = () => {
  basketCache.clear();
  missCache.clear();
};
