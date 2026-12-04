import { describe, it, expect, beforeEach } from 'vitest';
import { storeOf, convert } from '../src/shared/stores';
import { parseProduct, cleanTitle, unfurlProduct, titleFromUrl } from '../src/server/routes/unfurl';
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
});
