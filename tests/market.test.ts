import { describe, it, expect, beforeEach } from 'vitest';
import { storeOf, convert } from '../src/shared/stores';
import { parseProduct, cleanTitle, unfurlProduct, titleFromUrl, toPrice, isPrivateIp } from '../src/server/routes/unfurl';
import { wbArticle, wbBase, guessBasket, _resetWbCache } from '../src/server/market/wildberries';
import { setup, makeGroup } from './helpers';

describe('парсер маркетплейсов', () => {
  beforeEach(() => _resetWbCache());

  it('магазин по ссылке и валюта по умолчанию', () => {
    expect(storeOf('https://kaspi.kz/shop/p/x-1/')?.id).toBe('kaspi');
    expect(storeOf('https://www.wildberries.ru/catalog/1/detail.aspx')).toMatchObject({ id: 'wildberries', currency: 'RUB' });
    expect(storeOf('https://global.wildberries.kz/catalog/1/detail.aspx')).toMatchObject({ id: 'wildberries', currency: 'KZT' });
    expect(storeOf('https://www.ozon.ru/product/x/')?.name).toBe('Ozon');
    expect(storeOf('https://evil-kaspi.kz.example.com/')).toBeNull();
    expect(storeOf('не ссылка')).toBeNull();
    expect(convert(1000, 'RUB', 'KZT')).toBe(5500);
    expect(convert(1000, 'XYZ', 'KZT')).toBeNull();
  });

  it('JSON-LD с экранированным типом и сырыми переводами строк (как у Sulpak)', () => {
    const html = `<title>Ноутбук ARG в Алматы - цены, купить в интернет-магазине</title>
      <script type="application/ld&#x2B;json">{ "@type": "Product", "name": "Ноутбук ARG A15
      Air", "image": "https://cdn.example/p.webp", "offers": { "@type": "Offer", "price": "299990", "priceCurrency": "KZT" } }</script>`;
    expect(parseProduct(html, 'https://www.sulpak.kz/g/x')).toEqual({
      title: 'Ноутбук ARG A15 Air', imageUrl: 'https://cdn.example/p.webp', price: 299990, currency: 'KZT', partial: false,
    });
  });

  it('OpenGraph + microdata; логотип вместо фото не берём; SEO-хвосты срезаем', () => {
    const html = `<meta property="og:title" content="Купить Смартфон Apple iPhone 15 128Gb черный в Алматы – Магазин">
      <meta property="og:image" content="/images/logo.svg"><span itemprop="price" content="386918"></span><meta itemprop="priceCurrency" content="₸">`;
    expect(parseProduct(html, 'https://kaspi.kz/shop/p/x/')).toMatchObject({ title: 'Смартфон Apple iPhone 15 128Gb черный', imageUrl: null, price: 386918, currency: 'KZT' });
    expect(cleanTitle('ALSER ► Пылесос Dyson V15 | Alser.kz')).toBe('ALSER ► Пылесос Dyson V15');
    expect(cleanTitle('Плед флисовый — купить по низкой цене')).toBe('Плед флисовый');
  });

  it('Wildberries: артикул из ссылки, поиск корзины CDN, бренд, фото и цена из истории', async () => {
    expect(wbArticle('https://www.wildberries.ru/catalog/211695539/detail.aspx?size=1')).toBe(211695539);
    expect(wbArticle('https://www.wildberries.ru/brands/pusy')).toBeNull();
    expect(guessBasket(1692)).toBe(12);
    expect(guessBasket(2116)).toBe(14);
    const nm = 211695539;
    const base = wbBase(14, nm);
    const calls: string[] = [];
    const get = async (u: string) => {
      calls.push(u);
      if (u === `${base}/info/ru/card.json`) return JSON.stringify({ nm_id: nm, imt_name: 'Гель для бровей', selling: { brand_name: 'PUSY' }, media: { photo_count: 3 } });
      if (u === `${base}/info/price-history.json`) return JSON.stringify([{ dt: 1700000000, price: { RUB: 70000 } }, { dt: 1758326400, price: { RUB: 62300 } }]);
      throw new Error('404');
    };
    const url = `https://www.wildberries.ru/catalog/${nm}/detail.aspx`;
    const r = await unfurlProduct(url, get);
    // корзина угадана по таблице томов — перебора всех 40 не было
    expect(calls.filter((u) => u.endsWith('card.json')).length).toBeLessThanOrEqual(5);
    expect(r).toMatchObject({ title: 'PUSY — Гель для бровей', price: 623, currency: 'RUB', store: 'wildberries', source: 'api', partial: false, imageUrl: `${base}/images/c516x688/1.webp` });
    expect(r.priceNote).toMatch(/истории цен WB/);
    // вторая ссылка из того же тома идёт сразу в найденную корзину, без перебора
    calls.length = 0;
    await unfurlProduct(url, get);
    expect(calls.filter((u) => u.endsWith('card.json'))).toEqual([`${base}/info/ru/card.json`]);
  });

  it('Wildberries недоступен — без падения: 422, если и адрес без названия', async () => {
    await expect(unfurlProduct('https://www.wildberries.ru/catalog/12345/detail.aspx', async () => { throw new Error('down'); })).rejects.toMatchObject({ status: 422 });
  });

  it('название из адреса: транслит Kaspi/Ozon → кириллица, бренды и модели латиницей', () => {
    expect(titleFromUrl('https://www.ozon.ru/product/naushniki-apple-airpods-pro-2-1384530627/')).toBe('Наушники Apple AirPods Pro 2');
    expect(titleFromUrl('https://kaspi.kz/shop/p/nabor-dlja-risovanija-100-predmetov-102938475/')).toBe('Набор для рисования 100 предметов');
    expect(titleFromUrl('https://kaspi.kz/shop/p/naushniki-sony-wh-1000xm5-chernyi-106174593/')).toBe('Наушники Sony WH 1000XM5 черный');
    expect(titleFromUrl('https://kaspi.kz/shop/p/lego-technic-42141-mclaren-formula-1-105876213/')).toBe('LEGO Technic 42141 McLaren Formula 1');
    expect(titleFromUrl('https://www.amazon.com/Kindle-Paperwhite-Signature-Edition/dp/B08N2ZL7PS')).toBe('Kindle Paperwhite Signature Edition');
  });

  it('маршрут: страница магазина → карточка с магазином и источником; валюта по магазину, если её нет', async () => {
    const env = await setup({ fetchPage: async () => '<meta property="og:title" content="Плед клетчатый"><meta property="product:price:amount" content="12 990">' });
    const { clients } = await makeGroup(env.app, ['А', 'Б', 'В']);
    const r = await clients[0].post('/unfurl', { url: 'https://www.flip.kz/catalog?prod=6475660' });
    expect(r.json).toMatchObject({ title: 'Плед клетчатый', price: 12990, currency: 'KZT', store: 'flip', source: 'page', partial: false });
  });

  it('страница-заглушка («404», «Just a moment») не выдаётся за товар', async () => {
    const r = await unfurlProduct('https://www.ozon.ru/product/termokruzhka-stanley-classic-473-ml-zelenyi-123456789/', async () => '<title>Just a moment...</title>');
    expect(r).toMatchObject({ title: 'Термокружка Stanley Classic 473 ml зеленый', partial: true, store: 'ozon', source: 'url' });
  });

  describe('регрессии по ревью', () => {
    it('страница-ловушка не вешает процесс: линейное время на тысячах незакрытых тегов', () => {
      for (const trap of ['<meta '.repeat(40000), '<'.repeat(200000), '<script '.repeat(40000), '<title '.repeat(40000), '<script type="application/ld+json">'.repeat(20000)]) {
        const t = Date.now();
        parseProduct(trap, 'https://x.kz/');
        expect(Date.now() - t, trap.slice(0, 20)).toBeLessThan(1500);
      }
    });

    it('слова-свойства Object в адресе не превращаются в код функции', () => {
      expect(titleFromUrl('https://x.kz/p/lego-technic-constructor-set-123456789/')).toBe('LEGO Technic Constructor Set');
      expect(titleFromUrl('https://x.kz/p/tostring-valueof-hasownproperty-1234567/')).not.toMatch(/function|native/);
    });

    it('апостроф в двойных кавычках, огромная числовая сущность и двойное экранирование', () => {
      expect(parseProduct(`<meta property="og:title" content="Levi's Men's Jacket">`, 'https://x.kz/').title).toBe("Levi's Men's Jacket");
      expect(parseProduct('<meta property="og:title" content="A &#99999999; B">', 'https://x.kz/').title).toBe('A  B'.replace('  ', ' '));
      expect(parseProduct('<meta property="og:title" content="&amp;lt;b&amp;gt;x">', 'https://x.kz/').title).toBe('&lt;b&gt;x');
    });

    it('форматы цен', () => {
      expect(toPrice('12 990')).toBe(12990);
      expect(toPrice('1,299')).toBe(1299);
      expect(toPrice('12.990')).toBe(12990);
      expect(toPrice('1 299,90')).toBe(1300);
      expect(toPrice('1,299.99')).toBe(1300);
      expect(toPrice('12.990,00')).toBe(12990);
      expect(toPrice('499.5')).toBe(500);
      expect(toPrice('0.4')).toBeNull();
      expect(toPrice('1e3')).toBeNull();
      expect(toPrice('12 990 ₸')).toBe(12990);
      expect(toPrice(386918)).toBe(386918);
    });

    it('товар, название которого начинается с «403», не считается заглушкой', async () => {
      const r = await unfurlProduct('https://www.sulpak.kz/g/x', async () => '<title>403XL Cartridge HP</title>');
      expect(r).toMatchObject({ title: '403XL Cartridge HP', source: 'page' });
    });

    it('английские названия не транслитерируются', () => {
      expect(titleFromUrl('https://x.com/p/nike-air-max-shoe-12345678')).toBe('Nike Air Max Shoe');
      expect(titleFromUrl('https://x.com/p/royal-canin-adult-dog-food-12345678')).toBe('Royal Canin Adult Dog Food');
      expect(titleFromUrl('https://x.com/p/dell-ultrasharp-27-monitor-12345678')).toBe('Dell Ultrasharp 27 Monitor');
      expect(titleFromUrl('https://x.com/p/whatsapp-watson-tablet-12345678')).toBe('Whatsapp Watson Tablet');
    });

    it('cleanTitle не режет обычные названия', () => {
      expect(cleanTitle('Samsung Galaxy | 128GB | Black')).toBe('Samsung Galaxy | 128GB | Black');
      expect(cleanTitle('Жизнь в России: книга')).toBe('Жизнь в России: книга');
      expect(cleanTitle('Пылесос Dyson V15 | Alser.kz')).toBe('Пылесос Dyson V15');
    });

    it('валюта по-русски нормализуется', () => {
      expect(parseProduct('<meta property="og:title" content="X"><meta property="product:price:amount" content="100"><meta property="product:price:currency" content="тенге">', 'https://x.kz/').currency).toBe('KZT');
    });

    it('Wildberries: ненайденный товар не перебирается повторно, том вне раскладки — без перебора', async () => {
      let n = 0;
      const get = async () => {
        n++;
        throw new Error('404');
      };
      const url = 'https://www.wildberries.ru/catalog/999999999/detail.aspx';
      await expect(unfurlProduct(url, get)).rejects.toBeTruthy();
      expect(n).toBeLessThanOrEqual(5); // vol 9999 далеко за раскладкой — только догадка и соседи
      n = 0;
      await expect(unfurlProduct('https://www.wildberries.ru/catalog/300000000/detail.aspx', get)).rejects.toBeTruthy();
      const first = n;
      n = 0;
      await expect(unfurlProduct('https://www.wildberries.ru/catalog/300000000/detail.aspx', get)).rejects.toBeTruthy();
      expect(first).toBe(40);
      expect(n).toBe(0);
    });

    it('дополнительные служебные диапазоны IP', () => {
      for (const ip of ['::7f00:1', '2002:7f00:1::', '2001:0:4136:e378::1', '192.0.0.1', '192.0.2.5', '198.51.100.7', '203.0.113.9']) expect(isPrivateIp(ip), ip).toBe(true);
      expect(isPrivateIp('8.8.8.8')).toBe(false);
      expect(isPrivateIp('2a00:1450:4001::1')).toBe(false);
    });
  });
});

describe('DNS-rebinding: проверка адреса при соединении', () => {
  it('отказывает, если имя указывает на внутренний адрес', async () => {
    const { pinnedLookup } = await import('../src/server/routes/unfurl');
    const err = await new Promise<any>((res) => pinnedLookup('localhost', {}, (e: any) => res(e)));
    expect(err).toBeInstanceOf(Error);
  });
  it('внутренний адрес не берётся и в режиме all', async () => {
    const { pinnedLookup } = await import('../src/server/routes/unfurl');
    const err = await new Promise<any>((res) => pinnedLookup('localhost', { all: true }, (e: any) => res(e)));
    expect(err).toBeInstanceOf(Error);
  });
  it('живая страница читается через закреплённый адрес', async () => {
    const { safeFetchHtml } = await import('../src/server/routes/unfurl');
    expect(await safeFetchHtml('https://example.com/')).toContain('Example Domain');
  });
});

describe('прокси картинок: тип по сигнатуре', () => {
  it('png/jpeg/gif/webp/avif узнаются по байтам (фото Alser приходят как binary/octet-stream); svg и html — нет', async () => {
    const { sniffImage } = await import('../src/server/routes/unfurl');
    const pad = (...b: number[]) => Uint8Array.from([...b, ...new Array(16).fill(0)]);
    expect(sniffImage(pad(0x89, 0x50, 0x4e, 0x47))).toBe('image/png');
    expect(sniffImage(pad(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffImage(pad(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))).toBe('image/gif');
    expect(sniffImage(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0]))).toBe('image/webp');
    expect(sniffImage(Uint8Array.from([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0]))).toBe('image/avif');
    expect(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'))).toBeNull();
    expect(sniffImage(new TextEncoder().encode('<!doctype html><html></html>'))).toBeNull();
    expect(sniffImage(new Uint8Array(3))).toBeNull();
  });
});
