// Агент-ретранслятор: запускается на ноутбуке в Казахстане и открывает карточки магазинов, которые не отдают страницы
// американскому серверу (Kaspi, Ozon, Mechta, Lamoda, Halyk). Пулл-схема: агент сам опрашивает прод, входящих соединений нет.
//
//   RELAY_TOKEN=… npm run relay                         — слушать очередь заданий
//   RELAY_TOKEN=… npm run relay -- --warm scripts/demo-urls.json   — «прогреть» кеш готовыми карточками и выйти
//
// Правила (они же в docs/DECISIONS.md, ADR про ретранслятор): только публичные страницы магазинов из shared/stores,
// один запрос на ссылку как у обычного покупателя; в живом режиме не чаще 1 запроса в секунду, при «прогреве» — раз в 10 с
// (Crawl-delay Kaspi); работаем без headless-браузера и прокси, но с браузерным User-Agent и Accept-Language (как обычный
// покупатель, а не как «бот»); без обхода капч и антибота — заглушка или 403 → честная ошибка. Живой режим Crawl-delay
// Kaspi превышает: на один запрос пользователя это допустимо, массовый обход — нет.
import { readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { parseProduct, isPrivateIp } from '../src/server/routes/unfurl.js';
import { RelayResult, relayableUrl } from '../src/server/market/relay.js';
import { storeOf } from '../src/shared/stores.js';

const BASE = (process.env.RELAY_URL ?? 'https://secret-santa-kz.vercel.app').replace(/\/$/, '');
const TOKEN = process.env.RELAY_TOKEN ?? '';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const MAX_BYTES = 1_500_000;
const TIMEOUT_MS = 12_000;
/** Живой режим — не чаще 1 запроса в секунду (пользователь ждёт карточку); «прогрев» — раз в 10 с, как просит Crawl-delay в robots.txt Kaspi. */
const LIVE_GAP_MS = 1000;
const WARM_GAP_MS = 10_000;
let minGapMs = LIVE_GAP_MS;
const MAX_HOPS = 4;

// ---------- красивый лог ----------
const tty = process.stdout.isTTY;
const c = (code: number) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const dim = c(90), red = c(31), green = c(32), yellow = c(33), cyan = c(36), bold = c(1);
const stamp = () => dim(new Date().toLocaleTimeString('ru-RU', { hour12: false }));
const log = (icon: string, msg: string) => console.log(`${stamp()} ${icon} ${msg}`);
const short = (u: string) => {
  try {
    const x = new URL(u);
    const s = x.hostname.replace(/^www\./, '') + x.pathname;
    return s.length > 70 ? s.slice(0, 69) + '…' : s;
  } catch {
    return u.slice(0, 70);
  }
};

// ---------- завершение по Ctrl+C ----------
const stop = new AbortController();
let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    if (stopping) process.exit(130);
    stopping = true;
    log(yellow('■'), 'останавливаюсь… (ещё раз Ctrl+C — выйти сразу)');
    stop.abort();
  });
}
const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    stop.signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

// ---------- пауза между запросами к магазинам ----------
let lastPageAt = 0;
async function throttle() {
  const wait = lastPageAt + minGapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastPageAt = Date.now();
}

/** Адрес должен быть https и вести на магазин из справочника, а не на приватный адрес. Проверяем и каждый редирект. */
async function assertAllowed(u: URL) {
  if (u.protocol !== 'https:' || !storeOf(u.toString())) throw new Error(`хост не из списка магазинов: ${u.hostname}`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('адрес магазина резолвится в приватную сеть');
}

class PageError extends Error {}

/** Ровно один заход на страницу как у покупателя; редиректы — только внутри магазинов. Заглушки и 403 не обходим. */
async function fetchPage(raw: string): Promise<{ html: string; finalUrl: string }> {
  let url = new URL(raw);
  await throttle();
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    await assertAllowed(url);
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), stop.signal]),
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ru-RU,ru;q=0.9,kk;q=0.8,en;q=0.5',
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!loc) throw new PageError('редирект без адреса');
      url = new URL(loc, url);
      continue;
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => {});
      throw new PageError(`магазин ответил ${res.status} — ничего не обходим`);
    }
    if (!/html/i.test(res.headers.get('content-type') ?? '')) throw new PageError('это не HTML-страница');
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        break;
      }
    }
    return { html: new TextDecoder().decode(Buffer.concat(chunks)), finalUrl: url.toString() };
  }
  throw new PageError('слишком много редиректов');
}

const BLOCK_TITLE = /^(404|403|access denied|just a moment|attention required|доступ ограничен|captcha|проверка|подтвердите)/i;

/** Страница → карточка в формате, который принимает сервер. Бросает PageError, если вместо карточки заглушка. */
async function scrape(url: string): Promise<RelayResult> {
  if (!relayableUrl(url)) throw new PageError('ссылка не подходит: нужен https и магазин из списка');
  const { html, finalUrl } = await fetchPage(url);
  const p = parseProduct(html, finalUrl);
  if (!p.title || BLOCK_TITLE.test(p.title)) throw new PageError('вместо карточки заглушка или защита магазина — ничего не обходим');
  const store = storeOf(finalUrl) ?? storeOf(url);
  let currency = p.currency;
  if (p.price != null && !currency) currency = store?.currency ?? null;
  if (currency && !['KZT', 'RUB', 'USD', 'EUR'].includes(currency)) currency = null;
  let image = p.imageUrl;
  if (image?.startsWith('http://')) image = 'https://' + image.slice(7);
  const out = {
    title: p.title.slice(0, 120),
    price: currency ? p.price : null, // цена без понятной валюты — хуже, чем без цены
    currency,
    imageUrl: image,
    priceNote: p.priceNote ?? null,
    store: store?.id ?? null,
    source: 'relay',
  };
  return RelayResult.parse(out);
}

// ---------- сеть до прода ----------
async function api(path: string, body: unknown, timeoutMs = 20_000) {
  return fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), stop.signal]),
  });
}

const fmt = (r: RelayResult) => `${r.title.slice(0, 50)}${r.price != null ? ` · ${r.price.toLocaleString('ru-RU')} ${r.currency}` : ' · без цены'}`;

async function runAgent() {
  log(cyan('●'), `агент запущен, прод: ${bold(BASE)}`);
  let fails = 0, served = 0;
  while (!stop.signal.aborted) {
    try {
      const res = await api('/api/relay/claim', {});
      if (res.status === 204) {
        fails = 0;
        continue;
      }
      if (res.status === 404 || res.status === 401) {
        log(red('✗'), `${res.status}: ${res.status === 404 ? 'на проде не задан RELAY_TOKEN' : 'неверный RELAY_TOKEN'}`);
        process.exit(1);
      }
      if (!res.ok) throw new Error(`claim ${res.status}`);
      const job = (await res.json()) as { id: string; url: string };
      fails = 0;
      log(cyan('→'), `задание ${dim(job.id.slice(0, 8))} ${short(job.url)}`);
      const t0 = Date.now();
      try {
        const result = await scrape(job.url);
        const r = await api('/api/relay/result', { id: job.id, result });
        served++;
        log(r.ok ? green('✓') : yellow('!'), `${fmt(result)} ${dim(`${Date.now() - t0} мс, отдано: ${served}`)}${r.ok ? '' : yellow(` сервер: ${r.status}`)}`);
      } catch (e: any) {
        if (stop.signal.aborted) break;
        const msg = String(e?.message ?? e).slice(0, 250);
        log(red('✗'), `${short(job.url)}: ${msg}`);
        await api('/api/relay/result', { id: job.id, error: msg }).catch(() => {});
      }
    } catch (e: any) {
      if (stop.signal.aborted) break;
      fails++;
      const wait = Math.min(15_000, 1000 * 2 ** Math.min(fails, 4));
      log(yellow('…'), `нет связи с продом (${String(e?.message ?? e).slice(0, 80)}), повтор через ${wait / 1000} с`);
      await sleep(wait);
    }
  }
  log(green('●'), `агент остановлен, обработано заданий: ${served}`);
}

async function runWarm(file: string) {
  const list = JSON.parse(await readFile(file, 'utf8')) as { url: string; store?: string; note?: string }[];
  log(cyan('●'), `прогрев кеша: ${list.length} ссылок из ${file}`);
  const items: { url: string; result: RelayResult }[] = [];
  for (const it of list) {
    if (stop.signal.aborted) break;
    try {
      const result = await scrape(it.url);
      items.push({ url: it.url, result });
      log(green('✓'), `${fmt(result)} ${dim(short(it.url))}`);
    } catch (e: any) {
      if (stop.signal.aborted) break;
      log(red('✗'), `${short(it.url)}: ${String(e?.message ?? e).slice(0, 150)}`);
    }
  }
  let stored = 0;
  for (let i = 0; i < items.length; i += 50) {
    const r = await api('/api/relay/push', { items: items.slice(i, i + 50) });
    if (!r.ok) {
      log(red('✗'), `push: ${r.status} ${(await r.text()).slice(0, 200)}`);
      process.exit(1);
    }
    stored += items.slice(i, i + 50).length;
  }
  log(green('●'), `в кеше прода: ${stored} из ${list.length}`);
}

if (!TOKEN) {
  console.error('Нужен RELAY_TOKEN: RELAY_TOKEN=… npm run relay  (тот же токен, что задан на проде)');
  process.exit(1);
}
const warmIdx = process.argv.indexOf('--warm');
if (warmIdx !== -1) {
  const file = process.argv[warmIdx + 1];
  if (!file) {
    console.error('Использование: npm run relay -- --warm scripts/demo-urls.json');
    process.exit(1);
  }
  minGapMs = WARM_GAP_MS;
  await runWarm(file);
} else {
  await runAgent();
}
