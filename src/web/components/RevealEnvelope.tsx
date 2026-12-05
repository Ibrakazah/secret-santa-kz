import { plural } from '../lib/format';

import { t } from '../i18n';
export type EnvState = 'sealed' | 'shaking' | 'cracked' | 'open';

const STARS = [
  { l: '6%', t: '12%', s: 14, d: 0 },
  { l: '92%', t: '20%', s: 10, d: 0.7 },
  { l: '14%', t: '78%', s: 9, d: 1.3 },
  { l: '88%', t: '74%', s: 15, d: 0.35 },
  { l: '50%', t: '-6%', s: 11, d: 1.0 },
];

function Star({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 1l2.2 8.8L23 12l-8.8 2.2L12 23l-2.2-8.8L1 12l8.8-2.2z" fill="currentColor" />
    </svg>
  );
}

/** Запечатанный конверт: сургучная печать трескается, клапан открывается, письмо выезжает. Чистый CSS — только transform и opacity. */
export function RevealEnvelope({ state }: { state: EnvState }) {
  return (
    <div className={`rv-env rv-env-${state}`} aria-hidden="true">
      <div className="rv-env-glow" />
      <div className="rv-env-body">
        <div className="rv-env-back" />
        <div className="rv-letter">
          <Star size={22} />
          <b>{t('Кто кому дарил')}</b>
          <i />
          <i />
        </div>
        <div className="rv-env-front" />
        <div className="rv-flap" />
        <div className="rv-seal">
          <span className="rv-seal-l" />
          <span className="rv-seal-r" />
          <span className="rv-seal-star">
            <Star size={22} />
          </span>
        </div>
      </div>
      {STARS.map((s, i) => (
        <span key={i} className="rv-twinkle" style={{ left: s.l, top: s.t, animationDelay: `${s.d}s` }}>
          <Star size={s.s} />
        </span>
      ))}
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

export function splitLeft(totalSec: number) {
  const s = Math.max(0, totalSec);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Живой обратный отсчёт: дни, часы, минуты, секунды. Дни показываются, только если они есть. */
export function RevealCountdown({ seconds }: { seconds: number }) {
  const left = splitLeft(seconds);
  const cells = [
    ...(left.d > 0 ? [{ v: String(left.d), u: plural(left.d, 'день', 'дня', 'дней'), k: 'd' }] : []),
    { v: pad(left.h), u: plural(left.h, 'час', 'часа', 'часов'), k: 'h' },
    { v: pad(left.m), u: plural(left.m, 'минута', 'минуты', 'минут'), k: 'm' },
    { v: pad(left.s), u: plural(left.s, 'секунда', 'секунды', 'секунд'), k: 's' },
  ];
  return (
    <div className="rv-count" role="timer" aria-label={t('До раскрытия: {d} дн {h} ч {m} мин {s} с', { d: left.d, h: left.h, m: left.m, s: left.s })}>
      {cells.map((c) => (
        <div key={c.k} className={`rv-cell rv-cell-${c.k}`}>
          <strong key={c.v}>{c.v}</strong>
          <small>{c.u}</small>
        </div>
      ))}
    </div>
  );
}
