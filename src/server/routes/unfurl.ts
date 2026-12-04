// Карточка товара по ссылке (парсер маркетплейсов): Wildberries через открытый CDN, остальные — JSON-LD Product → microdata → OpenGraph → <title>.
// Защита от SSRF: только http/https, DNS → отказ для приватных адресов, таймаут, лимит размера, проверка каждого редиректа.
import { Hono } from 'hono';
import { lookup } from 'node:dns/promises';
import { isIP, BlockList } from 'node:net';
import { UnfurlInput, type UnfurlResult } from '../../shared/api.js';
import { body, requireAuth, rateLimit, HttpError, type AppEnv } from '../http.js';
import { storeOf } from '../../shared/stores.js';
import { wbArticle, wildberries } from '../market/wildberries.js';
import { humanizeSlug } from '../market/slug.js';

export const unfurlRoutes = new Hono<AppEnv>();

const PRIVATE_V6 = new BlockList();
PRIVATE_V6.addAddress('::', 'ipv6');
PRIVATE_V6.addAddress('::1', 'ipv6');
PRIVATE_V6.addSubnet('::ffff:0:0', 96, 'ipv6'); // прочие mapped-формы — на всякий случай отказ
PRIVATE_V6.addSubnet('64:ff9b::', 96, 'ipv6'); // NAT64
PRIVATE_V6.addSubnet('fc00::', 7, 'ipv6'); // ULA
PRIVATE_V6.addSubnet('fe80::', 10, 'ipv6'); // link-local
PRIVATE_V6.addSubnet('fec0::', 10, 'ipv6'); // site-local
PRIVATE_V6.addSubnet('ff00::', 8, 'ipv6'); // multicast

export function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    // IPv4-mapped: и точечная форма (::ffff:127.0.0.1), и шестнадцатеричная (::ffff:7f00:1), как её нормализует URL.
    const dotted = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return isPrivateIp(dotted[1]);
    const hex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return PRIVATE_V6.check(v, 'ipv6');
  }
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((x) => Number.isNaN(x))) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) ||           // link-local / метаданные облака
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

async function assertPublic(url: URL) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) throw new Error('host');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('private');
}

/** Безопасный GET: только публичные адреса (проверка на каждом редиректе, ≤ 3), таймаут 5 с, лимит размера. */
export async function safeFetch(raw: string, opts: { accept: string; maxBytes: number; truncate?: boolean }) {
  let url = new URL(raw);
  for (let hop = 0; hop <= 3; hop++) {
    await assertPublic(url);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(url, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SecretSantaBot/1.0)', Accept: opts.accept },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error('redirect');
        url = new URL(loc, url);
        continue;
      }
      if (!res.ok || !res.body) throw new Error(`status ${res.status}`);
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        chunks.push(value);
        if (size > opts.maxBytes) {
          await reader.cancel();
          if (!opts.truncate) throw new Error('too big');
          break;
        }
      }
      return { body: Buffer.concat(chunks), contentType: res.headers.get('content-type') ?? '' };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('too many redirects');
}

export async function safeFetchHtml(raw: string): Promise<string> {
  const { body } = await safeFetch(raw, { accept: 'text/html,application/xhtml+xml', maxBytes: 1_000_000, truncate: true });
  return new TextDecoder().decode(body);
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

function meta(html: string, prop: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
  return content ? decode(content) : null;
}

const toPrice = (v: unknown): number | null => {
  if (v == null) return null;
  const n = Number(String(v).replace(/[^\d.,]/g, '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

/** JSON-LD у магазинов бывает «грязным»: сырые переводы строк внутри строк (Sulpak) — чиним и пробуем ещё раз. */
function parseJsonLoose(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return JSON.parse(raw.replace(/[\u0000-\u001f]+/g, ' '));
  }
}

/** Убирает SEO-хвосты: «Купить …», «… в Алматы – Магазин», «… - цены, купить…», «… | Alser.kz». */
export function cleanTitle(t: string): string {
  return t
    .replace(/^\s*купить\s+/i, '')
    .replace(/\s+в\s+(Алматы|Астане|Нур-Султане|Шымкенте|Караганде|Казахстане|Москве|России)(?![а-яё]).*$/i, '')
    .replace(/\s+[–—|-]\s+(купить|цен[аы]|интернет-магазин|магазин|отзывы|доставка|характеристики)(?![а-яё]).*$/i, '')
    .replace(/\s+\|\s+[^|]{2,40}$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function parseProduct(html: string, baseUrl: string): UnfurlResult {
  const out: UnfurlResult = { title: null, imageUrl: null, price: null, currency: null, partial: false };
  // тип скрипта иногда экранирован: ld&#x2B;json
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld(?:\+|&#x2B;|&#43;)json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data: any = parseJsonLoose(m[1]);
      const nodes: any[] = Array.isArray(data) ? data : data['@graph'] ?? [data];
      const product = nodes.find((n) => [n?.['@type']].flat().includes('Product'));
      if (product) {
        out.title ??= product.name ? decode(String(product.name)) : null;
        const img = Array.isArray(product.image) ? product.image[0] : product.image;
        out.imageUrl ??= typeof img === 'string' ? img : img?.url ?? img?.contentUrl ?? null;
        const offer = Array.isArray(product.offers) ? product.offers[0] : product.offers;
        out.price ??= toPrice(offer?.price ?? offer?.lowPrice ?? offer?.priceSpecification?.price);
        out.currency ??= offer?.priceCurrency ?? offer?.priceSpecification?.priceCurrency ?? null;
        break;
      }
    } catch {
      /* битый JSON-LD — пропускаем */
    }
  }
  const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  out.title ??= meta(html, 'og:title') ?? meta(html, 'twitter:title') ?? (titleTag ? decode(titleTag) : null);
  out.imageUrl ??= meta(html, 'og:image') ?? meta(html, 'twitter:image');
  out.price ??= toPrice(meta(html, 'product:price:amount') ?? meta(html, 'og:price:amount') ?? itemprop(html, 'price'));
  out.currency ??= meta(html, 'product:price:currency') ?? meta(html, 'og:price:currency') ?? itemprop(html, 'priceCurrency');
  if (out.imageUrl) {
    try {
      const abs = new URL(out.imageUrl, baseUrl);
      out.imageUrl = abs.protocol === 'https:' || abs.protocol === 'http:' ? abs.toString() : null;
    } catch {
      out.imageUrl = null;
    }
  }
  // логотип магазина вместо фото товара — не показываем
  if (out.imageUrl && /logo|favicon|\.svg(\?|$)/i.test(out.imageUrl)) out.imageUrl = null;
  if (out.title) out.title = cleanTitle(out.title);
  if (out.currency) {
    const cur = out.currency.trim().toUpperCase();
    out.currency = ['₸', 'ТГ', 'KZ', 'TENGE'].includes(cur) ? 'KZT' : cur === '₽' || cur === 'RUR' ? 'RUB' : cur.slice(0, 8);
  }
  return out;
}

/** microdata: <meta itemprop="price" content="…"> или <span itemprop="price" content="…"> */
function itemprop(html: string, name: string): string | null {
  const tag = html.match(new RegExp(`<[^>]+itemprop=["']${name}["'][^>]*>`, 'i'))?.[0];
  const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
  return content ? decode(content) : null;
}

unfurlRoutes.post('/unfurl', requireAuth, async (c) => {
  const { url } = await body(c, UnfurlInput);
  const { db, now, fetchPage } = c.get('deps');
  await rateLimit(db, `unfurl:${c.get('user').id}`, 30, 3600, now());
  return c.json(await unfurlProduct(url, fetchPage ?? safeFetchHtml));
});

/**
 * Парсер маркетплейсов: магазин по ссылке → свой способ достать карточку.
 * 1) Wildberries — открытый CDN карточек (страница закрыта от серверов);
 * 2) остальные — карточка со страницы: JSON-LD Product → microdata → OpenGraph;
 * 3) если магазин не отдал страницу (геоблок Kaspi, защита Ozon) — название из адреса ссылки.
 * Защиту магазинов от ботов не обходим: никаких подставных браузеров и прокси.
 */
export async function unfurlProduct(url: string, get: (u: string) => Promise<string>): Promise<UnfurlResult> {
  const store = storeOf(url);
  const nm = store?.id === 'wildberries' ? wbArticle(url) : null;
  if (nm) {
    try {
      const p = await wildberries(nm, get);
      return { ...p, partial: false, store: store!.id, source: 'api' };
    } catch {
      /* CDN не ответил — ниже попробуем адрес */
    }
  }
  if (!nm) {
    try {
      const html = await get(url);
      const p = parseProduct(html, url);
      if (p.title && !/^(404|403|access denied|just a moment|доступ ограничен)/i.test(p.title)) {
        if (p.price != null && !p.currency) p.currency = store?.currency ?? null;
        return { ...p, store: store?.id ?? null, source: 'page' };
      }
    } catch {
      /* магазин закрылся от серверных запросов — пробуем адрес */
    }
  }
  const title = titleFromUrl(url);
  if (!title) throw new HttpError(422, 'validation', 'Не удалось получить данные по ссылке — заполните вручную');
  return { title, imageUrl: null, price: null, currency: null, partial: true, store: store?.id ?? null, source: 'url' };
}

/** «/shop/p/apple-iphone-15-128gb-chernyi-113137790/» → «Apple Iphone 15 128GB черный». */
export function titleFromUrl(raw: string): string | null {
  let best = '';
  for (const seg of new URL(raw).pathname.split('/')) {
    let s = seg;
    try {
      s = decodeURIComponent(seg);
    } catch {
      /* битая кодировка — берём как есть */
    }
    s = s.replace(/\.(html?|aspx?|php)$/i, '').replace(/[-_+]\d{5,}$/, '');
    const words = s.split(/[-_+\s]+/).filter(Boolean);
    if (words.length >= 2 && /[a-zа-яё]/i.test(s) && s.length > best.length) best = words.join(' ');
  }
  if (!best) return null;
  return humanizeSlug(best.split(' ')).slice(0, 120);
}

// Прокси картинок вишлиста: браузер Санты не ходит на чужой сервер напрямую,
// иначе владелец картинки (например, сам получатель) увидел бы IP и время просмотра — то есть Санту.
unfurlRoutes.get('/img', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const raw = c.req.query('u') ?? '';
  const parsed = UnfurlInput.safeParse({ url: raw });
  if (!parsed.success) throw new HttpError(400, 'validation', 'Плохая ссылка');
  await rateLimit(db, `img:${c.get('user').id}`, 300, 3600, now());
  try {
    const { body, contentType } = await safeFetch(parsed.data.url, { accept: 'image/*', maxBytes: 2_000_000 });
    const type = contentType.split(';')[0].trim().toLowerCase();
    // svg не отдаём: в нём может быть скрипт
    if (!/^image\/(png|jpe?g|gif|webp|avif)$/.test(type)) throw new Error('type');
    return new Response(body, {
      headers: {
        'Content-Type': type,
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      },
    });
  } catch {
    return c.body(null, 404);
  }
});
