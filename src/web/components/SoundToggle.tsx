import { useCallback, useEffect, useState } from 'react';
import { Icon } from './Icon';
import { useToast } from './Toast';
import { SOUND_EVENT, chime, installAudioUnlock, isSoundOn, setSoundOn } from '../lib/sound';
import { tap } from '../lib/sfx';
import { t } from '../i18n';

/** «Звуки» — общий для шапки и профиля. По умолчанию включены. */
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
  const set = useCallback((v: boolean) => {
    setSoundOn(v);
    if (v) chime(0); // подтверждение: включение — это жест, контекст просыпается
  }, []);
  return [on, set];
}

/** Мягкий «динь» на главных кнопках — одним делегированным слушателем, без правок в каждой кнопке. */
const MAIN_BTN = '.btn-primary, .btn-gold, .btn-cta';
function useTapSounds() {
  useEffect(() => {
    const on = (e: MouseEvent) => {
      const b = (e.target as Element | null)?.closest?.(MAIN_BTN) as HTMLButtonElement | null;
      if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') tap();
    };
    document.addEventListener('click', on, true);
    return () => document.removeEventListener('click', on, true);
  }, []);
}

/** Нота в шапке: включает и выключает звуки. Здесь же — разблокировка аудио на жестах и «динь» кнопок. */
export function SoundToggle() {
  const [on, set] = useSoundOn();
  const toast = useToast();
  useTapSounds();
  useEffect(() => installAudioUnlock(), []);
  return (
    <button
      type="button"
      className={`icon-btn sound-btn${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label={t('Звуки')}
      title={on ? t('Звуки: вкл — нажмите, чтобы выключить') : t('Звуки: выкл — нажмите, чтобы включить')}
      onClick={() => {
        set(!on);
        toast(on ? t('Звуки выключены') : t('Звуки включены'));
      }}
    >
      <Icon name={on ? 'music' : 'music-off'} size={20} />
    </button>
  );
}
