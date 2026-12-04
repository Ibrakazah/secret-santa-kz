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
const basketCache = new Map<number, number>(); // vol → номер корзины

const two = (n: number) => String(n).padStart(2, '0');
export const wbBase = (basket: number, nm: number) =>
  `https://basket-${two(basket)}.wbbasket.ru/vol${Math.floor(nm / 1e5)}/part${Math.floor(nm / 1e3)}/${nm}`;

async function findBasket(nm: number, get: Fetch): Promise<{ basket: number; card: any }> {
  const vol = Math.floor(nm / 1e5);
  const tryOne = async (b: number) => {
    const card = JSON.parse(await get(`${wbBase(b, nm)}/info/ru/card.json`));
    if (!card?.imt_name && !card?.nm_id) throw new Error('empty');
    return { basket: b, card };
  };
  const cached = basketCache.get(vol);
  if (cached) {
    try {
      return await tryOne(cached);
    } catch {
      basketCache.delete(vol);
    }
  }
  const found = await Promise.any(Array.from({ length: MAX_BASKET }, (_, i) => tryOne(i + 1)));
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
    title: name.slice(0, 120),
    imageUrl: Number(card.media?.photo_count ?? 1) > 0 ? `${base}/images/c516x688/1.webp` : null,
    price,
    currency: price != null ? 'RUB' : null,
    priceNote,
  };
}

export const _resetWbCache = () => basketCache.clear();
