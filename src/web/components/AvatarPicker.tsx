import { useState } from 'react';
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
  return (
    <div className="avatar-picker">
      <div className="avatar-grid" role="radiogroup" aria-label={t('Аватар')}>
        {ids.map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={value === a}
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
