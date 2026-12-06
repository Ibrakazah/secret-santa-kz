import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Avatar as AvatarId } from '../../shared/api';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { prefersReducedMotion } from './RevealFx';
import { strike } from '../lib/sound';
import { shuffle } from '../lib/sfx';
import { haptic } from '../lib/telegram';

import { t } from '../i18n';
/** Тайминги, мс: веер лицом 150 → переворот 300 → 3 тасовки по 240 → печать 400 (бриф, раздел 5: около 1,6 с). */
const T_SEAL = 1180;
const T_DONE = 1800;
const T_DONE_REDUCED = 600;
const MAX_ENVELOPES = 8;

type Job = { id: number; avatars: AvatarId[]; onDone: () => void };
let seq = 0;
let current: Job | null = null;
const subs = new Set<(j: Job | null) => void>();
const emit = () => subs.forEach((f) => f(current));

/**
 * Запустить тасовку конвертов. Слой живёт в DrawShuffleHost (смонтирован в оболочке приложения),
 * поэтому не пропадает, когда после жеребьёвки перерисовывается вкладка, с которой её запустили.
 * Анимация чисто декоративная: от ответа сервера она не зависит и связей между людьми не показывает.
 */
export function startDrawShuffle(avatars: AvatarId[], onDone: () => void) {
  // нет хоста (или некого показывать) — сразу дальше, тост не должен потеряться
  if (subs.size === 0 || avatars.length === 0) {
    onDone();
    return;
  }
  current = { id: ++seq, avatars: avatars.slice(0, MAX_ENVELOPES), onDone };
  emit();
}

export function DrawShuffleHost() {
  const [job, setJob] = useState<Job | null>(current);
  useEffect(() => {
    subs.add(setJob);
    return () => {
      subs.delete(setJob);
    };
  }, []);
  const finish = useCallback(() => {
    const j = current;
    current = null;
    emit();
    j?.onDone();
  }, []);
  if (!job || typeof document === 'undefined') return null;
  return createPortal(<DrawShuffle key={job.id} avatars={job.avatars} onDone={finish} />, document.body);
}

function DrawShuffle({ avatars, onDone }: { avatars: AvatarId[]; onDone: () => void }) {
  const reduced = useRef(prefersReducedMotion()).current;
  const [sealed, setSealed] = useState(reduced);
  const done = useRef(false);
  const close = useCallback(() => {
    if (done.current) return;
    done.current = true;
    onDone();
  }, [onDone]);

  useEffect(() => {
    shuffle();
    const t1 = setTimeout(
      () => {
        setSealed(true);
        strike();
        haptic('medium');
      },
      reduced ? 0 : T_SEAL,
    );
    const t2 = setTimeout(() => {
      haptic('success');
      close();
    }, reduced ? T_DONE_REDUCED : T_DONE);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('keydown', onKey);
    };
  }, [close, reduced]);

  const n = Math.max(1, avatars.length);
  // шаг веера: у каждого конверта виден левый край с аватаром, весь веер не шире ~250px
  const step = n > 1 ? Math.min(44, Math.round(240 / (n - 1))) : 0;
  return (
    <div className={`ds-overlay${reduced ? ' ds-reduced' : ''}`} role="status" aria-label={t('Перемешиваем конверты')} onClick={close}>
      <div className="ds-stack" style={{ ['--n' as string]: n, ['--step' as string]: `${step}px` }}>
        {avatars.map((a, k) => (
          <div
            key={k}
            className="ds-env"
            style={{ ['--k' as string]: k, ['--dir' as string]: k % 2 ? 1 : -1, ['--off' as string]: k - (n - 1) / 2 }}
          >
            <div className="ds-env-in">
              <div className="ds-face ds-front">
                <Avatar id={a} size={34} />
                <span className="ds-front-mark">
                  <Icon name="gift" size={30} />
                </span>
              </div>
              <div className="ds-face ds-back">
                <span className="ds-flap" />
              </div>
            </div>
          </div>
        ))}
        <span className={`ds-seal${sealed ? ' on' : ''}`} aria-hidden="true">
          <Icon name="star" size={22} />
        </span>
      </div>
      <p className="ds-caption">{sealed ? t('Пары готовы') : t('Перемешиваем конверты…')}</p>
    </div>
  );
}
