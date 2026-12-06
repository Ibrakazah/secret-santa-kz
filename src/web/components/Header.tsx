import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { LangSwitch } from '../i18n/LangSwitch';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { NotificationDTO } from '../../shared/api';
import { useMe, useNotifications, useAct } from '../lib/hooks';
import { api } from '../lib/api';
import { relTime } from '../lib/format';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { useToast } from './Toast';
import { SOUND_EVENT, chime, isSoundOn, setSoundOn, unlockAudio } from '../lib/sound';
import { SLEIGH_EVENT, makeTapCounter } from '../lib/easter';
import { haptic } from '../lib/telegram';
import { Sleigh } from './Sleigh';
import { setTitleUnread } from '../lib/title';

import { t } from '../i18n';
/* ---------- гирлянда ---------- */

const BULB_COLORS = ['#e04a66', '#f2c14e', '#4fb286', '#7fb4ff'];

function useViewportWidth() {
  const [w, setW] = useState(() => (typeof window === 'undefined' ? 1280 : window.innerWidth));
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setW(window.innerWidth));
    };
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', on);
    };
  }, []);
  return w;
}

/**
 * Гирлянда на всю ширину окна: провод с провисанием и лампочки, у каждой своя фаза мерцания.
 * Лампочки играют: касание — вспышка и нота колокольчика (пентатоника, любая мелодия звучит), семь нот подряд — пасхалка с санями.
 */
function Garland() {
  const w = useViewportWidth();
  const step = w < 640 ? 64 : 80;
  const n = Math.max(4, Math.round(w / step));
  const s = w / n;
  const taps = useRef(makeTapCounter());
  let wire = 'M0 0';
  for (let k = 0; k < n; k++) wire += ` Q${(k * s + s / 2).toFixed(1)} 12 ${((k + 1) * s).toFixed(1)} 0`;
  const ring = (k: number, el: SVGGElement) => {
    unlockAudio();
    chime(k);
    haptic('light');
    // перезапуск анимации вспышки, даже если по лампочке стучат часто
    el.classList.remove('bulb-ring');
    void el.getBoundingClientRect();
    el.classList.add('bulb-ring');
    if (taps.current(performance.now())) window.dispatchEvent(new Event(SLEIGH_EVENT));
  };
  return (
    <svg className="garland-svg" width="100%" height="20" viewBox={`0 0 ${w} 20`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={wire} stroke="#2c4a42" strokeWidth="1.5" fill="none" />
      {Array.from({ length: n }, (_, k) => {
        const x = k * s + s / 2;
        return (
          <g key={k} className="bulb-lamp" style={{ ['--i' as string]: k, color: BULB_COLORS[k % 4] }} onPointerUp={(e) => ring(k, e.currentTarget)}>
            {/* невидимая зона касания пошире самой лампочки: на телефоне в 8 px не попасть */}
            <rect className="bulb-hit" x={x - s / 2} y="0" width={s} height="20" fill="transparent" />
            <rect x={x - 2} y="5.5" width="4" height="3" rx="1" fill="#2c4a42" />
            <ellipse className="bulb-glass" cx={x} cy="13.5" rx="4" ry="5.5" fill="currentColor" />
          </g>
        );
      })}
    </svg>
  );
}

/* ---------- уведомления ---------- */

const ICONS: Record<string, { icon: string; bg: string }> = {
  drawn: { icon: 'dice', bg: '#cfe8dc' },
  draw_cancelled: { icon: 'dice', bg: '#cfe8dc' },
  autodraw_fail: { icon: 'dice', bg: '#fdefc4' },
  message: { icon: 'envelope', bg: '#f6d2d9' },
  reveal: { icon: 'gift', bg: '#fdefc4' },
  reminder: { icon: 'bell', bg: '#e6eef8' },
  gone: { icon: 'users', bg: '#e6eef8' },
  pool: { icon: 'users', bg: '#fdefc4' },
  parcel: { icon: 'gift', bg: '#f6d2d9' },
  parcel_got: { icon: 'check', bg: '#cfe8dc' },
};

/** Эмодзи в заголовках пришли с сервера; в интерфейсе их быть не должно. */
const clean = (s: string) =>
  s
    .replace(/[\p{Extended_Pictographic}‍️]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

function NotifList({ items, onPick }: { items: NotificationDTO[]; onPick: (n: NotificationDTO) => void }) {
  if (!items.length)
    return <p className="ntf-empty">{t('Пока тишина. Здесь появятся новости о жеребьёвке, сообщениях и подарках.')}</p>;
  const today = dayKey(new Date().toISOString());
  const fresh = items.filter((n) => dayKey(n.at) === today);
  const older = items.filter((n) => dayKey(n.at) !== today);
  const group = (title: string, list: NotificationDTO[]) =>
    list.length > 0 && (
      <section key={title} aria-label={title}>
        <h3 className="ntf-group">{title}</h3>
        <ul className="ntf-list">
          {list.map((n) => {
            const ic = ICONS[n.kind] ?? { icon: 'bell', bg: '#e6eef8' };
            return (
              <li key={n.id}>
                <button className={`ntf-item${n.read ? '' : ' unread'}`} onClick={() => onPick(n)}>
                  <span className="ntf-ico" style={{ background: ic.bg }} aria-hidden="true">
                    <Icon name={ic.icon} size={18} />
                  </span>
                  <span className="ntf-text">
                    <strong>
                      {!n.read && <span className="sr-only">{t('Новое:')} </span>}
                      {clean(n.title)}
                    </strong>
                    <span className="ntf-body">{clean(n.body)}</span>
                    <small>{relTime(n.at)}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  return (
    <>
      {group(t('Сегодня'), fresh)}
      {group(t('Ранее'), older)}
    </>
  );
}

function useWide() {
  const q = '(min-width: 640px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

function Popover({ onClose, anchor, title, action, children }: { onClose: () => void; anchor: React.RefObject<HTMLButtonElement | null>; title: string; action?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    const btn = anchor.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      btn?.focus?.();
    };
  }, [onClose, anchor]);
  return (
    <div className="ntf-pop" role="dialog" aria-label={title} tabIndex={-1} ref={ref}>
      <div className="ntf-pop-head">
        <h2>{title}</h2>
        {action}
      </div>
      <div className="ntf-pop-body">{children}</div>
    </div>
  );
}

function Bell() {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const wide = useWide();
  const btn = useRef<HTMLButtonElement>(null);
  const { data } = useNotifications(true);
  const read = useAct((ids?: string[]) => api('/notifications/read', { body: ids ? { ids } : {} }), {
    invalidate: [['notifications']],
    silent: true,
  });
  const unread = data?.unread ?? 0;
  useEffect(() => {
    setTitleUnread(unread);
    return () => setTitleUnread(0); // вышли из аккаунта — колокольчика нет, и счётчика в заголовке тоже
  }, [unread]);
  const close = useCallback(() => setOpen(false), []);
  const pick = (n: NotificationDTO) => {
    if (!n.read) read.mutate([n.id]);
    setOpen(false);
    if (n.link) nav(n.link);
  };
  const readAll =
    unread > 0 ? (
      <button className="btn btn-ghost-paper btn-sm" onClick={() => read.mutate(undefined)}>
        <Icon name="check" size={16} /> {t('Прочитать все')}
      </button>
    ) : undefined;
  const list = <NotifList items={data?.items ?? []} onPick={pick} />;
  return (
    <>
      <button
        ref={btn}
        className={`icon-btn bell${unread > 0 ? ' has-unread' : ''}`}
        aria-label={unread ? t('Уведомления, непрочитанных: {unread}', { unread }) : t('Уведомления')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (open) return setOpen(false);
          setOpen(true);
          qc.invalidateQueries({ queryKey: ['notifications'] });
        }}
      >
        <Icon name="bell" size={22} />
        {unread > 0 && <span className="dot-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && wide && (
        <Popover onClose={close} anchor={btn} title={t('Уведомления')} action={readAll}>
          {list}
        </Popover>
      )}
      {!wide && (
        <Sheet
          open={open}
          onClose={close}
          title={t('Уведомления')}
          footer={
            unread > 0 ? (
              <button className="btn btn-ghost-paper btn-block" onClick={() => read.mutate(undefined)}>
                <Icon name="check" size={18} /> {t('Прочитать все')}
              </button>
            ) : undefined
          }
        >
          {list}
        </Sheet>
      )}
    </>
  );
}

/* ---------- колокольчики ---------- */

/** Состояние «звук включён», общее для шапки и профиля. */
export function useSoundOn(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(isSoundOn);
  useEffect(() => {
    const sync = () => setOn(isSoundOn());
    window.addEventListener(SOUND_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SOUND_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  // после перезагрузки AudioContext «спит» до жеста — будим на первом касании
  useEffect(() => {
    if (!on) return;
    const wake = () => unlockAudio();
    window.addEventListener('pointerdown', wake, { once: true });
    return () => window.removeEventListener('pointerdown', wake);
  }, [on]);
  const set = useCallback((v: boolean) => {
    setSoundOn(v);
    setOn(v);
    if (v) chime(0); // подтверждение: включение — это жест, контекст просыпается
  }, []);
  return [on, set];
}

/** Переключатель звука колокольчиков. По умолчанию выключен. */
function SoundToggle() {
  const [on, set] = useSoundOn();
  const toast = useToast();
  return (
    <button
      type="button"
      className={`icon-btn sound-btn${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label={t('Звук колокольчиков')}
      title={on ? t('Колокольчики: вкл') : t('Колокольчики: выкл')}
      onClick={() => {
        set(!on);
        toast(on ? t('Колокольчики выключены') : t('Колокольчики включены'));
      }}
    >
      <Icon name={on ? 'music' : 'music-off'} size={20} />
    </button>
  );
}

/* ---------- шапка ---------- */

export function Header() {
  const { data: me } = useMe();
  const { pathname } = useLocation();
  return (
    <header className="topbar">
      <div className="topbar-in">
        <Link to="/" className="brand" aria-label={t('Тайный Санта — на главную')}>
          <img src="/favicon.svg" width="28" height="28" alt="" />
          <span className="brand-name">{t('Тайный Санта')}</span>
        </Link>
        <div className="topbar-right">
          <LangSwitch signedIn={!!me} serverLang={me?.isDemo ? undefined : me?.lang} />
          {me && (
            <>
              {me.isCurator && (
                <Link to="/curate" className="icon-btn" aria-label={t('Каталог подарков: очередь куратора')} title={t('Очередь куратора')}>
                  <Icon name="gift" size={22} />
                </Link>
              )}
              <SoundToggle />
              <Bell />
              <Link
                to="/profile"
                className={`me-chip${pathname === '/profile' ? ' active' : ''}`}
                aria-label={t('Профиль: {name}', { name: me.name })}
                aria-current={pathname === '/profile' ? 'page' : undefined}
                title={me.isDemo ? t('Демо-аккаунт') : undefined}
              >
                <Avatar id={me.avatar} size={36} />
                {me.isDemo && <span className="demo-dot" aria-hidden="true" />}
              </Link>
            </>
          )}
        </div>
      </div>
      <div className="garland" aria-hidden="true">
        <Garland />
      </div>
      <Sleigh />
    </header>
  );
}
