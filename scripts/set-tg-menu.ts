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
const PROFILE = [
  {
    lang: '',
    start: 'Открыть Тайного Санту',
    short: 'Тайный Санта: жеребьёвка, анонимный чат и раскрытие. Уведомления группы приходят сюда.',
    about: 'Анонимный обмен подарками в группе: жеребьёвка, вишлисты, тайный чат с получателем и раскрытие «кто кому дарил». Нажмите «Открыть», а чтобы получать уведомления — привяжите бота в профиле приложения.',
  },
  {
    lang: 'kk',
    start: 'Жасырын Аяз Атаны ашу',
    short: 'Жасырын Аяз Ата: жеребе, анонимді чат және ашылу. Топ хабарландырулары осында келеді.',
    about: 'Топта сыйлықпен анонимді алмасу: жеребе, тілектер тізімі, алушымен құпия чат және «кім кімге сыйлады» ашылуы. Мәзір батырмасын басыңыз, ал хабарландырулар алу үшін ботты қолданбадағы профильде байланыстырыңыз.',
  },
  {
    lang: 'en',
    start: 'Open Secret Santa',
    short: 'Secret Santa: the draw, an anonymous chat and the reveal. Group notifications arrive here.',
    about: 'Anonymous gift exchange for a group: the draw, wishlists, a secret chat with your recipient and the big reveal of who gave to whom. Tap the menu button to open it, and link the bot in your app profile to get notifications.',
  },
];
const errors = (
  await Promise.all([
    call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Открыть', web_app: { url: url.replace(/\/$/, '') } } }),
    // профиль бота на языке клиента Telegram (ADR-40): без language_code — по умолчанию, русский
    ...PROFILE.flatMap(({ lang, start, about, short }) => {
      const language_code = lang || undefined;
      return [
        call('setMyCommands', { commands: [{ command: 'start', description: start }], language_code }),
        call('setMyDescription', { description: about, language_code }),
        call('setMyShortDescription', { short_description: short, language_code }),
      ];
    }),
  ])
).filter(Boolean);
if (errors.length) {
  console.error('error:', errors.join('; ').replaceAll(token, '***'));
  process.exit(1);
}
console.log('ok');
