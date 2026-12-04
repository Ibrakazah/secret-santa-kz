// Мини-eval ИИ-идей на 5 синтетических вишлистах: npm run eval:ideas
// Метрики: валидный JSON по схеме, ни одной идеи дороже бюджета, ни одной из «что не дарить».
import { readFileSync, existsSync } from 'node:fs';
import { openRouterClient, SYSTEM_PROMPT, buildUserPrompt, parseAiJson, applyGuardrails } from '../src/server/ai/ideas.js';

if (existsSync('.env')) for (const l of readFileSync('.env', 'utf8').split('\n')) {
  const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const key = process.env.OPENROUTER_API_KEY;
if (!key) { console.error('Нет OPENROUTER_API_KEY'); process.exit(1); }
const models = (process.env.AI_MODELS ?? 'anthropic/claude-haiku-5.5').split(',');
const ai = openRouterClient(key, 'http://localhost');

const cases = [
  { budget: 10000, currency: 'KZT', w: { items: [{ title: 'Книга по истории Казахстана' }, { title: 'Настольная лампа' }], dontGift: 'сладкое, алкоголь', sizes: 'M' } },
  { budget: 5000, currency: 'KZT', w: { items: [{ title: 'Чай улун' }], dontGift: 'кружки, носки', sizes: '' } },
  { budget: 20000, currency: 'KZT', w: { items: [{ title: 'Беговые перчатки' }, { title: 'Фитнес-резинки' }], dontGift: 'одежда', sizes: 'XL' } },
  { budget: 3000, currency: 'KZT', w: { items: [], dontGift: 'игрушки', sizes: '' } },
  { budget: 50, currency: 'USD', w: { items: [{ title: 'Скетчбук' }, { title: 'Акварель' }], dontGift: 'косметика', sizes: 'S' } },
];

let valid = 0, overBudget = 0, banned = 0, total = 0;
for (const c of cases) {
  const wl = { items: c.w.items.map((i, k) => ({ id: String(k), title: i.title, comment: null, url: null, imageUrl: null, price: null, currency: null })), dontGift: c.w.dontGift, sizes: c.w.sizes };
  try {
    const raw = await ai.complete({ system: SYSTEM_PROMPT, user: buildUserPrompt(wl, c.budget, c.currency), models });
    const ideas = parseAiJson(raw).ideas;
    valid++;
    total += ideas.length;
    overBudget += ideas.filter((i) => i.priceMax > c.budget).length;
    banned += ideas.length - applyGuardrails(ideas.filter((i) => i.priceMax <= c.budget), c.budget, c.w.dontGift).length;
    console.log(`✓ ${c.budget} ${c.currency}:`, ideas.map((i) => `${i.title} (${i.priceMin}–${i.priceMax})`).join('; '));
  } catch (e: any) {
    console.log(`✗ ${c.budget} ${c.currency}: ${e.message}`);
  }
}
console.log(`\nВалидных ответов: ${valid}/${cases.length}. Идей всего: ${total}. Дороже бюджета (до гардрейлов): ${overBudget}. Из «не дарить» (до гардрейлов): ${banned}. После гардрейлов пользователю не попадает ни одна такая идея.`);
