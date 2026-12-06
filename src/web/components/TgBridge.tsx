import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../shared/api';
import { api, errMsg } from '../lib/api';
import { isMiniApp, startInvite, tgApp, tgTry } from '../lib/telegram';
import { Snow } from './Snow';
import { closeTopSheet } from './Sheet';

import { t } from '../i18n';
const TONE = '#10264d'; // --pine: тон шапки и фона приложения

// ---------- состояние входа через Telegram (Auth читает ошибку, чтобы объяснить её на обычном экране входа) ----------
type AuthState = { status: 'idle' | 'pending' | 'ok' | 'failed'; error: string | null };
let auth: AuthState = { status: isMiniApp() ? 'pending' : 'idle', error: null };
const subs = new Set<() => void>();
const setAuth = (a: AuthState) => {
  auth = a;
  subs.forEach((f) => f());
};
const useAuthState = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => auth,
  );

/** Текст, почему не получился вход через Telegram (null — всё хорошо или это не Mini App). */
export function useTgAuthError(): string | null {
  return useAuthState().error;
}

let authPromise: Promise<Me> | null = null;
function authenticate(initData: string): Promise<Me> {
  // Один запрос на загрузку страницы: StrictMode запускает эффекты дважды.
  authPromise ??= api<Me>('/auth/telegram', { body: { initData } });
  return authPromise;
}

/**
 * Во вкладке Telegram: подтверждаем личность подписью initData до отрисовки приложения.
 * Не в Telegram — просто пропускает детей, ничего не трогая.
 */
export function TgAuthGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const loc = useLocation();
  const state = useAuthState();
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !isMiniApp()) return;
    started.current = true;
    const app = tgApp()!;
    tgTry(() => app.ready?.());
    tgTry(() => app.expand?.());
    authenticate(app.initData!).then(
      (me) => {
        qc.setQueryData(['me'], me);
        setAuth({ status: 'ok', error: null });
        const code = startInvite();
        if (code && loc.pathname === '/') nav(`/j/${code}`, { replace: true });
      },
      (e) => {
        authPromise = null;
        setAuth({ status: 'failed', error: errMsg(e, { unauthorized: t('Не удалось подтвердить вход через Telegram. Закройте приложение и откройте его из чата с ботом ещё раз.') }) });
      },
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- вход через Telegram один раз (started)

  if (state.status === 'pending') {
    return (
      <>
        <Snow />
        <div className="tg-boot" role="status">
          <img src="/favicon.svg" width="64" height="64" alt="" />
          <p>{t('Входим через Telegram…')}</p>
        </div>
      </>
    );
  }
  return <>{children}</>;
}

/** Нативная часть Mini App: цвета, безопасные зоны, высота окна, кнопка «Назад». Вне Telegram ничего не делает. */
export function TgBridge() {
  const nav = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    const app = tgApp();
    if (!app?.initData) return;
    const root = document.documentElement;
    root.classList.add('tg-app');
    tgTry(() => app.setHeaderColor?.(TONE));
    tgTry(() => app.setBackgroundColor?.(TONE));
    tgTry(() => app.setBottomBarColor?.(TONE));
    tgTry(() => app.disableVerticalSwipes?.()); // свайп вниз не должен закрывать приложение посреди чата

    // Высота окна: клавиатура не должна перекрывать чат и поля.
    const setH = () => {
      const h = app.viewportStableHeight || app.viewportHeight || window.visualViewport?.height || window.innerHeight;
      root.style.setProperty('--app-h', `${Math.round(h)}px`);
    };
    setH();
    app.onEvent?.('viewportChanged', setH);
    window.visualViewport?.addEventListener('resize', setH);
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA)$/.test(t.tagName)) setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
    };
    document.addEventListener('focusin', onFocus);
    return () => {
      app.offEvent?.('viewportChanged', setH);
      window.visualViewport?.removeEventListener('resize', setH);
      document.removeEventListener('focusin', onFocus);
      root.classList.remove('tg-app');
    };
  }, []);

  // «Назад» Telegram вместо стрелки «Мои группы»: на главной скрыта (там системное «Закрыть»).
  useEffect(() => {
    const bb = tgApp()?.BackButton;
    if (!isMiniApp() || !bb) return;
    const back = () => {
      // открыта шторка — «Назад» закрывает её, как системный жест, а не уводит со страницы с черновиком
      if (closeTopSheet()) return;
      // Как прежняя стрелка «Мои группы»: с экранов группы, профиля и приглашения — на главную (а не назад в форму создания).
      const i = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (i > 0 && !/^\/(g\/|j\/|profile|groups\/new|curate)/.test(window.location.pathname)) nav(-1);
      else nav('/', { replace: true });
    };
    if (pathname === '/') {
      tgTry(() => bb.hide?.());
      return;
    }
    tgTry(() => {
      bb.onClick?.(back);
      bb.show?.();
    });
    return () => tgTry(() => bb.offClick?.(back));
  }, [pathname, nav]);

  return null;
}

/**
 * Главная кнопка Telegram. Возвращает true, если она показана — тогда обычную кнопку на экране нужно скрыть,
 * чтобы не было двух одинаковых.
 */
export function useMainButton(opts: { text: string; onClick: () => void; busy?: boolean; show: boolean }): boolean {
  const active = isMiniApp() && !!tgApp()?.MainButton && opts.show;
  const click = useRef(opts.onClick);
  click.current = opts.onClick;
  useEffect(() => {
    const mb = tgApp()?.MainButton;
    if (!active || !mb) return;
    const cb = () => click.current();
    tgTry(() => {
      mb.setParams?.({ text: opts.text, color: '#f2c14e', text_color: '#16233d', is_visible: true, is_active: !opts.busy });
      if (opts.busy) mb.showProgress?.(true);
      else mb.hideProgress?.();
      mb.onClick?.(cb);
    });
    return () => tgTry(() => {
      mb.offClick?.(cb);
      mb.hideProgress?.();
      mb.hide?.();
    });
  }, [active, opts.text, opts.busy]);
  return active;
}
