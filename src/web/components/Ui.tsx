import { haptic } from '../lib/telegram';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { errMsg } from '../lib/api';

import { t } from '../i18n';
export function Spinner({ label = t('Загружаем…') }: { label?: string }) {
  return (
    <div className="spinner-box" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="card error-box" role="alert">
      <p>{errMsg(error)}</p>
      {onRetry && (
        <button className="btn btn-ghost-paper btn-sm" onClick={onRetry}>
          {t('Повторить')}
        </button>
      )}
    </div>
  );
}

export function Empty({ art, title, children, action }: { art: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-art">{art}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  // волна — только в момент включения, а не при каждой загрузке уже включённого переключателя
  const [wave, setWave] = useState(false);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`switch ${checked ? 'on' : ''} ${wave ? 'just-on' : ''}`}
      onAnimationEnd={() => setWave(false)}
      onClick={() => {
        // включение — маленькое событие («Подарок куплен!»): лёгкий отклик телефона, вспышку рисует CSS
        if (!checked) {
          haptic('success');
          setWave(true);
        }
        onChange(!checked);
      }}
      disabled={disabled}
    >
      <span className="switch-text">
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <span className="switch-track" aria-hidden="true">
        <span className="switch-knob" />
      </span>
    </button>
  );
}

export function Ring({ value, total, label, color }: { value: number; total: number; label: string; color: string }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = total > 0 ? Math.min(1, value / total) : 0;
  return (
    <div className="prog-ring" role="img" aria-label={t('{label}: {value} из {total}', { label, value, total })}>
      <svg viewBox="0 0 84 84" width="96" height="96">
        <circle className="ring-track" cx="42" cy="42" r={r} fill="none" strokeWidth="9" />
        {pct > 0 && (
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
          transform="rotate(-90 42 42)"
          style={{ transition: 'stroke-dasharray .6s ease' }}
        />
        )}
        <text x="42" y="48" textAnchor="middle" className="ring-num">
          {value}
          <tspan className="ring-of">/{total}</tspan>
        </text>
      </svg>
      <span>{label}</span>
    </div>
  );
}
