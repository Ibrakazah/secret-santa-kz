export {};
// Разовая установка webhook Telegram после деплоя: npm run tg:webhook
const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, PUBLIC_URL: url } = process.env;
if (!token || !secret || !url?.startsWith('https://')) {
  console.error('Нужны TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET и PUBLIC_URL (https)');
  process.exit(1);
}
const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ url: `${url.replace(/\/$/, '')}/api/telegram/webhook`, secret_token: secret, allowed_updates: ['message'] }),
});
console.log(res.status, await res.text());
