import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Avatar as AvatarId } from '../../shared/api';
import { Avatar } from './Avatar';
import { RevealFx, prefersReducedMotion, type RevealFxHandle } from './RevealFx';
import { isUnwrapped, markUnwrapped } from '../lib/unwrap';
import { chime } from '../lib/sound';
import { recipientFanfare } from '../lib/sfx';
import { haptic } from '../lib/telegram';

import { t } from '../i18n';
type Stage = 'wrapped' | 'opening' | 'done';

/** Тайминги сцены распаковки, мс: бант → лента → крышка → получатель поднимается → обычная карточка. */
const T_LID = 450;
const T_RISE = 850;
const T_DONE = 2100;

/** Коробка в бумаге со снежинками: золотая лента и бант. Анимируются только transform и opacity. */
export function GiftBoxArt() {
  return (
    <svg className="gu-art" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="gu-flakes" width="28" height="28" patternUnits="userSpaceOnUse">
          <rect width="28" height="28" fill="#e04a66" />
          <g stroke="#fff" strokeOpacity=".55" strokeWidth="1.4" strokeLinecap="round">
            <path d="M8 3v10M3 8h10M4.5 4.5l7 7M11.5 4.5l-7 7" />
            <path d="M22 17v6M19 20h6" />
          </g>
        </pattern>
        <linearGradient id="gu-shade" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".22" />
        </linearGradient>
      </defs>
      <ellipse className="gu-shadow" cx="100" cy="188" rx="70" ry="7" fill="#000" opacity=".25" />
      <g className="gu-body">
        <rect x="32" y="94" width="136" height="90" rx="6" fill="url(#gu-flakes)" />
        <rect x="32" y="94" width="136" height="90" rx="6" fill="url(#gu-shade)" />
        <rect className="gu-ribbon gu-ribbon-v" x="92" y="94" width="16" height="90" fill="#f2c14e" />
        <rect className="gu-ribbon gu-ribbon-h" x="32" y="130" width="136" height="14" fill="#f2c14e" />
      </g>
      <g className="gu-lid">
        <rect x="24" y="70" width="152" height="28" rx="6" fill="url(#gu-flakes)" />
        <rect x="24" y="92" width="152" height="6" fill="#000" opacity=".18" />
        <rect className="gu-ribbon gu-ribbon-v" x="92" y="70" width="16" height="28" fill="#f2c14e" />
      </g>
      <g className="gu-bow">
        <path d="M100 70C84 50 60 52 64 64C67 74 86 74 100 70Z" fill="#f2c14e" stroke="#c9932a" strokeWidth="2" />
        <path d="M100 70C116 50 140 52 136 64C133 74 114 74 100 70Z" fill="#f2c14e" stroke="#c9932a" strokeWidth="2" />
        <path d="M96 72L84 92M104 72L116 92" stroke="#f2c14e" strokeWidth="7" strokeLinecap="round" />
        <circle cx="100" cy="70" r="8" fill="#ffd978" stroke="#c9932a" strokeWidth="2" />
      </g>
    </svg>
  );
}

/**
 * Первое открытие «Кому я дарю»: закрытая коробка, развязываешь бант — из неё поднимается получатель.
 * Пока коробка закрыта, ничего о получателе не рендерится (имя не мелькнёт ниже).
 * Отметка «распаковано» — только id группы в localStorage.
 */
export function GiftUnwrap({ groupId, avatar, name, children }: { groupId: string; avatar: AvatarId; name: string; children: ReactNode }) {
  const [stage, setStage] = useState<Stage>(() => (isUnwrapped(groupId) ? 'done' : 'wrapped'));
  const [fresh, setFresh] = useState(false);
  const fx = useRef<RevealFxHandle>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (stage !== 'opening') return;
    const t1 = setTimeout(() => chime(2), T_LID);
    const t2 = setTimeout(() => {
      recipientFanfare();
      haptic('success');
      const r = boxRef.current?.getBoundingClientRect();
      if (r) fx.current?.fire('sparks', r.left + r.width / 2, r.top + r.height * 0.45);
    }, T_RISE);
    const t3 = setTimeout(() => {
      setFresh(true);
      setStage('done');
    }, T_DONE);
    return () => [t1, t2, t3].forEach(clearTimeout);
  }, [stage]);

  const open = () => {
    if (stage !== 'wrapped') return;
    markUnwrapped(groupId);
    haptic('light');
    if (prefersReducedMotion()) {
      recipientFanfare();
      setFresh(true);
      setStage('done');
      return;
    }
    chime(0);
    setStage('opening');
  };

  const live = (
    <p className="gu-sr" aria-live="polite">
      {stage !== 'wrapped' ? t('Ваш получатель: {name}', { name }) : ''}
    </p>
  );

  return (
    <>
      {live}
      <RevealFx ref={fx} />
      {stage === 'done' ? (
        <div className={fresh ? 'gu-after' : undefined}>{children}</div>
      ) : (
      <section className={`card postcard gu-card${stage === 'opening' ? ' gu-opening' : ''}`} aria-labelledby="gu-title">
        <p className="eyebrow">{t('Жеребьёвка прошла')}</p>
        <h2 id="gu-title">{t('Ваш получатель внутри')}</h2>
        <p className="muted">{t('Только вы узнаете, кто это. Даже организатор не знает.')}</p>
        <div className="gu-stage" ref={boxRef}>
          {/* коробку можно просто коснуться; для клавиатуры и экранного диктора — кнопка ниже */}
          <div className="gu-box" onClick={open} aria-hidden="true">
            <GiftBoxArt />
          </div>
          {stage === 'opening' && (
            <div className="gu-rise">
              <Avatar id={avatar} size={72} />
              <strong>{name}</strong>
            </div>
          )}
        </div>
        <button type="button" className="btn btn-gold btn-lg btn-block gu-cta" onClick={open} disabled={stage !== 'wrapped'}>
          {t('Развязать бант')}
        </button>
      </section>
      )}
    </>
  );
}
