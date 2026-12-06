import type { Avatar as AvatarId } from '../../shared/api';
import { AVATAR_LABELS } from '../lib/avatars';

export function Avatar({ id, size = 44, label = false, className = '' }: { id: AvatarId; size?: number; label?: boolean; className?: string }) {
  return (
    <img
      className={`avatar ${className}`}
      src={`/avatars/${id}.svg`}
      width={size}
      height={size}
      alt={label ? AVATAR_LABELS[id] : ''}
      aria-hidden={label ? undefined : true}
      draggable={false}
      style={{ width: size, height: size }}
    />
  );
}

/** Силуэт Тайного Санты: в чате у получателя автор — всегда он. */
export function SantaSilhouette({ size = 44 }: { size?: number }) {
  return (
    <svg className="avatar silhouette" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ width: size, height: size }}>
      <circle cx="50" cy="50" r="50" fill="#243b4d" />
      <path d="M27 50Q28 18 54 15Q72 14 74 34L73 50Z" fill="#101c28" />
      <rect x="23" y="44" width="54" height="13" rx="6.5" fill="#16263a" />
      <circle cx="77" cy="30" r="7" fill="#16263a" />
      <circle cx="50" cy="62" r="20" fill="#101c28" />
      <path d="M30 66Q32 94 50 96Q68 94 70 66Q60 78 50 76Q40 78 30 66Z" fill="#16263a" />
      <text x="50" y="68" textAnchor="middle" fontSize="22" fontWeight="800" fill="#f2c14e" fontFamily="Manrope, sans-serif">?</text>
    </svg>
  );
}

/** Получатель до раскрытия (ADR-44): Санта знает его вкусы, но не имя — вместо аватара подарок-загадка. */
export function MysteryAvatar({ size = 44 }: { size?: number }) {
  return (
    <svg className="avatar mystery" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ width: size, height: size }}>
      <circle cx="50" cy="50" r="50" fill="#2f6e8f" />
      <rect x="24" y="44" width="52" height="36" rx="5" fill="#c8453b" />
      <rect x="20" y="34" width="60" height="14" rx="4" fill="#e0574b" />
      <rect x="45" y="34" width="10" height="46" fill="#f2c14e" />
      <path d="M50 34Q36 18 32 28Q30 36 50 34Q70 36 68 28Q64 18 50 34Z" fill="none" stroke="#f2c14e" strokeWidth="5" strokeLinejoin="round" />
      <text x="50" y="74" textAnchor="middle" fontSize="26" fontWeight="800" fill="#ffffff" fontFamily="Manrope, sans-serif">?</text>
    </svg>
  );
}
