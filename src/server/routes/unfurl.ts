// Карточка товара по ссылке (парсер маркетплейсов): Wildberries через открытый CDN, остальные — JSON-LD Product → microdata → OpenGraph → <title>.
// Защита от SSRF: только http/https, DNS → отказ для приватных адресов, таймаут, лимит размера, проверка каждого редиректа.
import { Hono } from 'hono';
import { lookup } from 'node:dns/promises';
import { isIP, BlockList, type LookupFunction } from 'node:net';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { UnfurlInput, type UnfurlResult } from '../../shared/api.js';
import { body, requireAuth, rateLimit, clientIp, HttpError, type AppEnv } from '../http.js';
import { convert, storeOf } from '../../shared/stores.js';
import { wbArticle, wildberries } from '../market/wildberries.js';
import { humanizeSlug } from '../market/slug.js';
import { viaRelay, toUnfurl, relayTuning } from '../market/relay.js';
import { clipText } from '../../shared/text.js';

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
PRIVATE_V6.addSubnet('::', 96, 'ipv6'); // IPv4-compatible (::7f00:1)
PRIVATE_V6.addSubnet('2002::', 16, 'ipv6'); // 6to4 — внутри может быть любой IPv4
PRIVATE_V6.addSubnet('2001::', 32, 'ipv6'); // Teredo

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
    (a === 192 && b === 0 && (p[2] === 0 || p[2] === 2)) || // служебные и документационные
    (a === 198 && b === 51 && p[2] === 100) ||
    (a === 203 && b === 0 && p[2] === 113) ||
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

// Адрес проверяется в момент соединения (а не отдельным DNS-запросом заранее): иначе сервер имён мог бы
// ответить публичным адресом при проверке и внутренним при подключении (DNS-rebinding).
export const pinnedLookup: LookupFunction = (hostname, options, cb) => {
  lookup(hostname, { all: true })
    .then((addrs) => {
      if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('private');
      if (options?.all) cb(null, addrs);
      else cb(null, addrs[0].address, addrs[0].family);
    })
    .catch((e) => cb(e, '')); // при ошибке адрес Node не читает
};

function request(url: URL, accept: string, signal: AbortSignal): Promise<IncomingMessage> {
  const mod = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(
      url,
      { method: 'GET', lookup: pinnedLookup, signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SecretSantaBot/1.0)', Accept: accept } },
      resolve,
    );
    req.on('error', reject);
    req.end();
  });
}

/** Безопасный GET: только публичные адреса (проверка при соединении и на каждом редиректе, ≤ 3), таймаут 5 с, лимит размера. */
export async function safeFetch(raw: string, opts: { accept: string; maxBytes: number; truncate?: boolean; onlyHost?: string }) {
  let url = new URL(raw);
  for (let hop = 0; hop <= 3; hop++) {
    // onlyHost: сервис ходит только на один заданный хост — редирект на другой хост считается ошибкой
    if (opts.onlyHost && url.hostname.toLowerCase() !== opts.onlyHost.toLowerCase()) throw new Error('host');
    await assertPublic(url);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await request(url, opts.accept, ctrl.signal);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        const loc = res.headers.location;
        res.destroy();
        if (!loc) throw new Error('redirect');
        url = new URL(loc, url);
        continue;
      }
      if (status < 200 || status >= 300) {
        res.destroy();
        throw new Error(`status ${status}`);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of res as AsyncIterable<Buffer>) {
        size += chunk.length;
        chunks.push(chunk);
        if (size > opts.maxBytes) {
          res.destroy();
          if (!opts.truncate) throw new Error('too big');
          break;
        }
      }
      return { body: Buffer.concat(chunks), contentType: String(res.headers['content-type'] ?? '') };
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

// Сущности: числовые с проверкой диапазона (иначе fromCodePoint бросает), &amp; — последним, чтобы не декодировать дважды.
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decode = (s: string) =>
  s
    .replace(/&#(\d{1,8});/g, (_, n) => codePoint(Number(n)))
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => codePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();

/**
 * Цена из строки магазина: «12 990», «1,299», «12.990», «1 299,90», «1,299.99».
 * Последний разделитель перед ровно тремя цифрами — тысячи, иначе — дробная часть.
 */
export const toPrice = (v: unknown): number | null => {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) && Math.round(v) > 0 ? Math.round(v) : null;
  const raw = String(v).replace(/[\s  ]/g, '');
  if (/[a-zа-яё]/i.test(raw.replace(/(kzt|rub|usd|eur|тг|тенге|руб)\.?$/i, ''))) return null;
  const digits = raw.replace(/[^\d.,]/g, '');
  if (!/\d/.test(digits)) return null;
  const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','));
  let n: number;
  if (last === -1) n = Number(digits);
  else {
    const tail = digits.slice(last + 1);
    const head = digits.slice(0, last).replace(/[.,]/g, '');
    n = tail.length === 3 ? Number(head + tail) : Number(`${head}.${tail}`);
  }
  return Number.isFinite(n) && Math.round(n) > 0 ? Math.round(n) : null;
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
  const out = t
    .replace(/^\s*купить\s+/i, '')
    // город режем, только если за ним тире с хвостом магазина или конец строки
    .replace(/\s+в\s+(Алматы|Астане|Нур-Султане|Шымкенте|Караганде|Казахстане|Москве|России)(?![а-яё])(\s*[–—-].*)?$/i, '')
    .replace(/\s+[–—|-]\s+(купить|цен[аы]|интернет-магазин|магазин|отзывы|доставка|характеристики)(?![а-яё]).*$/i, '')
    // хвост после «|» — только если он похож на имя магазина: «Alser.kz», «Магазин …», «… shop»
    .replace(/\s+\|\s+(?=[^|]{2,40}$)(?=[^|]*(\.[a-z]{2,4}\b|магазин|shop|market|store))[^|]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clipText(out, 120);
}

type Tags = { meta: Map<string, string>; ldjson: string[]; title: string | null };

/**
 * Один линейный проход по тегам. Регулярки вида «<meta[^>]+…» по всему документу на каждом теге дают
 * квадратичное время: страница-ловушка на 1 МБ держала бы процесс минутами. Здесь [^<>] не даёт уйти дальше
 * следующего тега, а содержимое <script> пропускается через indexOf.
 */
function scanTags(html: string): Tags {
  const out: Tags = { meta: new Map(), ldjson: [], title: null };
  const re = /<([a-z][a-z0-9]{0,15})\b([^<>]{0,2000})>/gi;
  for (let m: RegExpExecArray | null; (m = re.exec(html)); ) {
    const tag = m[1].toLowerCase();
    const attrs = new Map<string, string>();
    for (const a of m[2].matchAll(/([a-z:_-]{1,40})\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      attrs.set(a[1].toLowerCase(), a[2] ?? a[3] ?? a[4] ?? '');
    }
    if (tag === 'script' || tag === 'title') {
      const closeRe = tag === 'script' ? /<\/script\s*>/gi : /<\/title\s*>/gi;
      closeRe.lastIndex = re.lastIndex;
      const cm = closeRe.exec(html);
      if (!cm) break;
      const close = cm.index;
      const inner = html.slice(re.lastIndex, close);
      if (tag === 'script' && /^application\/ld(\+|&#x2b;|&#43;)json$/i.test((attrs.get('type') ?? '').trim())) out.ldjson.push(inner);
      if (tag === 'title' && out.title == null) out.title = inner;
      re.lastIndex = close + cm[0].length;
      continue;
    }
    const key = (attrs.get('property') ?? attrs.get('name') ?? attrs.get('itemprop'))?.toLowerCase();
    const content = attrs.get('content');
    if (key && content != null && !out.meta.has(key)) out.meta.set(key, decode(content));
  }
  return out;
}

export function parseProduct(html: string, baseUrl: string): UnfurlResult {
  const out: UnfurlResult = { title: null, imageUrl: null, price: null, currency: null, partial: false };
  const tags = scanTags(html.length > 1_000_000 ? html.slice(0, 1_000_000) : html);
  for (const raw of tags.ldjson) {
    try {
      // JSON-LD чужих сайтов произвольной формы: каждое поле ниже проверяется на месте, поэтому any
      const data: any = parseJsonLoose(raw);
      const nodes: any[] = Array.isArray(data) ? data : data?.['@graph'] ?? [data];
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
  const m = tags.meta;
  out.title ??= m.get('og:title') ?? m.get('twitter:title') ?? (tags.title ? decode(tags.title) : null);
  out.imageUrl ??= m.get('og:image') ?? m.get('twitter:image') ?? null;
  out.price ??= toPrice(m.get('product:price:amount') ?? m.get('og:price:amount') ?? m.get('price'));
  out.currency ??= m.get('product:price:currency') ?? m.get('og:price:currency') ?? m.get('pricecurrency') ?? null;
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
    const cur = String(out.currency).trim().toUpperCase().replace(/\.$/, '');
    out.currency = ['₸', 'ТГ', 'KZ', 'TENGE', 'ТЕНГЕ'].includes(cur) ? 'KZT' : ['₽', 'RUR', 'РУБ'].includes(cur) ? 'RUB' : cur.slice(0, 8);
  }
  return out;
}

const SYMBOL: Record<string, string> = { RUB: '₽', USD: '$', EUR: '€' };

/** Только тенге: цена в другой валюте пересчитывается по ориентировочному курсу, исходная цена остаётся в пометке. */
export function toTenge(r: UnfurlResult): UnfurlResult {
  if (r.price == null) return { ...r, currency: null };
  const cur = r.currency ?? 'KZT';
  if (cur === 'KZT') return { ...r, currency: 'KZT' };
  const kzt = convert(r.price, cur, 'KZT');
  if (kzt == null) return { ...r, price: null, currency: null }; // неизвестная валюта: лучше без цены, чем с неверной
  const was = `≈ из ${r.price.toLocaleString('ru-RU')} ${SYMBOL[cur] ?? cur} по ориентировочному курсу`;
  return { ...r, price: kzt, currency: 'KZT', priceNote: r.priceNote ? `${r.priceNote}; ${was}` : was };
}

/** Разборов ссылок в час с одного IP. */
export const UNFURL_PER_IP_HOUR = 200;

unfurlRoutes.post('/unfurl', requireAuth, async (c) => {
  const { url } = await body(c, UnfurlInput);
  const { db, now, fetchPage } = c.get('deps');
  await rateLimit(db, `unfurl:${c.get('user').id}`, 60, 3600, now());
  // гостевые аккаунты бесплатны — без лимита на IP один адрес держал бы функцию часами (каждый разбор до 8,5 с)
  await rateLimit(db, `unfurl-ip:${clientIp(c)}`, UNFURL_PER_IP_HOUR, 3600, now());
  // ссылка WB может стоить до 40 запросов к CDN — для неё отдельный, более строгий лимит
  if (storeOf(url)?.id === 'wildberries') await rateLimit(db, `unfurl-wb:${c.get('user').id}`, 15, 3600, now());
  const started = Date.now();
  const store = storeOf(url);
  const user = c.get('user');
  // Общий бюджет запроса ~8,5 с (Vercel Hobby режет функцию на 10 с): агента ждём лишь в остатке после прямого разбора.
  const budget = () => relayTuning.budgetMs - (Date.now() - started);
  // Получили лишь название из адреса (Kaspi/Ozon… не отдали страницу американскому IP) — просим казахстанский ретранслятор:
  // кеш карточек (24 ч) или агент на ноутбуке. Не успел — отдаём запасной вариант, задание остаётся: агент пополнит кеш.
  const relay = () =>
    store && store.id !== 'wildberries'
      ? viaRelay(db, url, now, { userId: user.id, budgetMs: budget() }).catch(() => null)
      : Promise.resolve(null);
  let direct: UnfurlResult;
  try {
    direct = await unfurlProduct(url, fetchPage ?? safeFetchHtml);
  } catch (e) {
    // ссылка без читаемого слага (ozon.ru/product/123/): прямой разбор сдался, но кеш или агент могут знать карточку
    if (e instanceof HttpError && e.status === 422) {
      const relayed = await relay();
      if (relayed) return c.json(toTenge(toUnfurl(relayed.result, store!.id)));
    }
    throw e;
  }
  if (direct.source === 'url') {
    const relayed = await relay();
    if (relayed) return c.json(toTenge(toUnfurl(relayed.result, store!.id)));
  }
  return c.json(toTenge(direct));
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
      if (p.title && !/^(404|403|access denied|just a moment|доступ ограничен)(\s|$|[.:!—–-])/i.test(p.title)) {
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
  return clipText(humanizeSlug(best.split(" ")), 120);
}

/** Тип растровой картинки по первым байтам (png, jpeg, gif, webp, avif); null — не картинка или не поддерживается. */
export function sniffImage(b: Uint8Array): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (b.length < 12) return null;
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return 'image/avif';
  return null;
}

// Прокси картинок вишлиста: браузер Санты не ходит на чужой сервер напрямую,
// иначе владелец картинки (например, сам получатель) увидел бы IP и время просмотра — то есть Санту.
/** Суточный бюджет прокси картинок, КБ: на IP и на весь сайт. */
export const IMG_KB_PER_IP_DAY = 300_000;
export const IMG_KB_GLOBAL_DAY = 2_000_000;

unfurlRoutes.get('/img', requireAuth, async (c) => {
  const { db, now } = c.get('deps');
  const raw = c.req.query('u') ?? '';
  const parsed = UnfurlInput.safeParse({ url: raw });
  if (!parsed.success) throw new HttpError(400, 'validation', 'Плохая ссылка');
  await rateLimit(db, `img:${c.get('user').id}`, 300, 3600, now());
  // Гостевые аккаунты бесплатны, поэтому лимит «на пользователя» не держит трафик — с одного IP
  // можно было прокачать через функцию 100+ ГБ в час и выбить месячный лимит бесплатного хостинга. Бюджет в КБ:
  // сначала проверка (cost 0), после загрузки — списание по фактическому размеру. Сверх бюджета фронт показывает заглушку.
  const ipKey = `img-kb:${clientIp(c)}`;
  await rateLimit(db, ipKey, IMG_KB_PER_IP_DAY, 86400, now(), 0);
  await rateLimit(db, 'img-kb:global', IMG_KB_GLOBAL_DAY, 86400, now(), 0);
  try {
    const { body, contentType } = await safeFetch(parsed.data.url, { accept: 'image/*', maxBytes: 4_000_000 });
    const kb = Math.max(1, Math.ceil(body.length / 1024));
    await rateLimit(db, ipKey, IMG_KB_PER_IP_DAY, 86400, now(), kb);
    await rateLimit(db, 'img-kb:global', IMG_KB_GLOBAL_DAY, 86400, now(), kb);
    // Тип определяем по сигнатуре файла, а не по заголовку магазина: часть магазинов (Alser) отдаёт фото как binary/octet-stream.
    // svg и всё, что не растровая картинка, не отдаём: в svg может быть скрипт.
    const type = sniffImage(body);
    if (!type || /^(text|application\/(json|xml|javascript))/i.test(contentType.trim())) throw new Error('type');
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
