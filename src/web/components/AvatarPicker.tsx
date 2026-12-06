import { useState, type KeyboardEvent } from 'react';
import type { Avatar as AvatarId } from '../../shared/api';
import { AVATAR_IDS, AVATAR_LABELS } from '../lib/avatars';
import { Avatar } from './Avatar';

import { t } from '../i18n';
/**
 * Выбор аватара. Без `limit` показывает весь набор (как раньше).
 * С `limit` — первые N + кнопка «Ещё», выбранный аватар всегда виден.
 */
export function AvatarPicker({ value, onChange, limit }: { value: AvatarId; onChange: (a: AvatarId) => void; limit?: number }) {
  const [all, setAll] = useState(false);
  const collapsed = limit != null && !all && AVATAR_IDS.length > limit;
  let ids: readonly AvatarId[] = AVATAR_IDS;
  if (collapsed) {
    ids = AVATAR_IDS.slice(0, limit);
    if (!ids.includes(value)) ids = [...ids.slice(0, limit! - 1), value];
  }
  // Стрелки/Home/End только переводят фокус, выбор — Enter или пробел: в профиле выбор сразу закрывает шторку,
  // и «выбор следует за фокусом» захлопывал бы её на первом же нажатии стрелки.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')];
    const i = radios.indexOf(e.target as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? radios.length - 1 : (i + step + radios.length) % radios.length;
    radios[next]?.focus();
  };
  return (
    <div className="avatar-picker">
      <div className="avatar-grid" role="radiogroup" aria-label={t('Аватар')} onKeyDown={onKey}>
        {ids.map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={value === a}
            // группа радиокнопок — одна остановка Tab, по аватарам — стрелками
            tabIndex={value === a || (!ids.includes(value) && a === ids[0]) ? 0 : -1}
            aria-label={AVATAR_LABELS[a]}
            className={`avatar-opt ${value === a ? 'sel' : ''}`}
            onClick={() => onChange(a)}
          >
            <Avatar id={a} size={52} />
          </button>
        ))}
        {limit != null && (
          <button type="button" className="avatar-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
            {all ? t('Меньше') : t('Ещё')}
          </button>
        )}
      </div>
    </div>
  );
}
