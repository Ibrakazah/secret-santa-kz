export {};
// Разовая настройка бота под Mini App после деплоя: npm run tg:menu
// Кнопка меню «Открыть» (web_app на PUBLIC_URL) и команда /start. Токен не печатается.
const { TELEGRAM_BOT_TOKEN: token, PUBLIC_URL: url, TELEGRAM_API_URL: apiBase = 'https://api.telegram.org' } = process.env;
if (!token || !url?.startsWith('https://')) {
  console.error('Нужны TELEGRAM_BOT_TOKEN и PUBLIC_URL (https)');
  process.exit(1);
}
const call = async (method: string, payload: unknown) => {
  try {
    const res = await fetch(`${apiBase}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const j: any = await res.json().catch(() => ({}));
    return j?.ok === true ? null : `${method}: ${j?.description ?? `HTTP ${res.status}`}`;
  } catch {
    return `${method}: сеть недоступна`;
  }
};
const errors = (
  await Promise.all([
    call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Открыть', web_app: { url: url.replace(/\/$/, '') } } }),
    call('setMyCommands', { commands: [{ command: 'start', description: 'Открыть Тайного Санту' }] }),
  ])
).filter(Boolean);
if (errors.length) {
  console.error('error:', errors.join('; ').replaceAll(token, '***'));
  process.exit(1);
}
console.log('ok');
