// Тонкая обёртка над Telegram.WebApp: без Telegram (обычный браузер) все функции — тихие no-op.
type Btn = {
  setParams?: (p: Record<string, unknown>) => void;
  show?: () => void;
  hide?: () => void;
  onClick?: (cb: () => void) => void;
  offClick?: (cb: () => void) => void;
  showProgress?: (leaveActive?: boolean) => void;
  hideProgress?: () => void;
};

export type TgWebApp = {
  initData?: string;
  initDataUnsafe?: { start_param?: string };
  version?: string;
  viewportStableHeight?: number;
  viewportHeight?: number;
  ready?: () => void;
  expand?: () => void;
  close?: () => void;
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  setBottomBarColor?: (c: string) => void;
  disableVerticalSwipes?: () => void;
  enableClosingConfirmation?: () => void;
  openTelegramLink?: (url: string) => void;
  onEvent?: (e: string, cb: () => void) => void;
  offEvent?: (e: string, cb: () => void) => void;
  BackButton?: Btn;
  MainButton?: Btn & { setText?: (t: string) => void; enable?: () => void; disable?: () => void };
  HapticFeedback?: {
    impactOccurred?: (s: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred?: (t: 'error' | 'success' | 'warning') => void;
    selectionChanged?: () => void;
  };
};

export function tgApp(): TgWebApp | null {
  try {
    return (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp ?? null;
  } catch {
    return null;
  }
}

/**
 * Mini App — только если Telegram передал подписанную initData И страница реально открыта клиентом Telegram:
 * мобильные клиенты дают TelegramWebviewProxy, веб и десктоп открывают приложение во фрейме. Иначе ссылка
 * вида https://сайт/#tgWebAppData=… в обычном браузере молча входила бы в аккаунт того, чью initData подставили.
 */
export function isMiniApp(): boolean {
  if (!tgApp()?.initData) return false;
  try {
    const w = window as unknown as { TelegramWebviewProxy?: unknown; external?: { notify?: unknown } };
    return !!w.TelegramWebviewProxy || window.parent !== window || typeof w.external?.notify === 'function';
  } catch {
    return true; // доступ к parent запрещён — значит, мы во фрейме чужого источника, то есть у Telegram
  }
}

export function haptic(kind: 'success' | 'error' | 'warning' | 'light' | 'medium' = 'success') {
  try {
    const h = tgApp()?.HapticFeedback;
    if (!h) return;
    if (kind === 'light' || kind === 'medium') h.impactOccurred?.(kind);
    else h.notificationOccurred?.(kind);
  } catch {
    /* вибрация — украшение, не повод падать */
  }
}

/** Вызов, который в старых клиентах Telegram может бросить «method not supported». */
export function tgTry(fn: () => void) {
  try {
    fn();
  } catch {
    /* не поддерживается этой версией клиента */
  }
}

/** Код приглашения из startapp-параметра (`t.me/бот/app?startapp=join_КОД`). */
export function startInvite(): string | null {
  const p = tgApp()?.initDataUnsafe?.start_param;
  const m = p && /^join_([A-Za-z0-9]{3,32})$/.exec(p);
  return m ? m[1].toUpperCase() : null;
}

/** Открывает окно «Поделиться» в Telegram. false — не в Mini App, нужен обычный способ. */
export function shareInTelegram(link: string, text: string): boolean {
  const app = tgApp();
  if (!app?.initData || !app.openTelegramLink) return false;
  try {
    app.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`);
    return true;
  } catch {
    return false;
  }
}
