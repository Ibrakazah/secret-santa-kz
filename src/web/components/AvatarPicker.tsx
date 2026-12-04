import type { Avatar as AvatarId } from '../../shared/api';
import { AVATAR_IDS, AVATAR_LABELS } from '../lib/avatars';
import { Avatar } from './Avatar';

export function AvatarPicker({ value, onChange }: { value: AvatarId; onChange: (a: AvatarId) => void }) {
  return (
    <div className="avatar-grid" role="radiogroup" aria-label="Аватар">
      {AVATAR_IDS.map((a) => (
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
    </div>
  );
}
