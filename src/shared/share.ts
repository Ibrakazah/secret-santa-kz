// Разбор текста из кнопки «Поделиться» магазинов: «Смартфон … 386 981 ₸ https://kaspi.kz/…».
// Нужен потому, что часть магазинов не отдаёт карточку товара серверу (геоблокировка, защита от ботов) —
// а в тексте «Поделиться» название и цена уже есть, и это данные, которые человек сам вставил.

import { clipText } from './text.js';

export type SharedProduct = { url: string; title: string | null; price: number | null; currency: string | null };

const CURRENCY: Record<string, string> = { '₸': 'KZT', 'тг': 'KZT', 'тенге': 'KZT', '₽': 'RUB', 'руб': 'RUB', '$': 'USD', '€': 'EUR' };

export function parseShareText(text: string): SharedProduct | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return null;
  const url = m[0].replace(/[),.;!?»]+$/, '');
  let rest = text.replace(m[0], ' ');

  let price: number | null = null;
  let currency: string | null = null;
  const p = rest.match(/(\d{1,3}(?:[   ]\d{3})+|\d{3,})(?:[.,]\d{1,2})?\s*(₸|тг|тенге|₽|руб|\$|€)/i);
  if (p) {
    price = Number(p[1].replace(/[   ]/g, ''));
    currency = CURRENCY[p[2].toLowerCase()] ?? null;
    rest = rest.replace(p[0], ' ');
  }

  const title = rest
    .replace(/\s+/g, ' ')
    .replace(/^(смотри(те)?|посмотри(те)?|look)[^:]*:\s*/i, '')
    .replace(/\s*(на|в)\s+(kaspi\.kz|ozon|wildberries|amazon)\.?\s*$/i, '')
    .replace(/^[\s\-–—:|,.]+|[\s\-–—:|,.]+$/g, '')
    .trim();
  return { url, title: title.length >= 3 ? clipText(title, 120) : null, price, currency };
}
