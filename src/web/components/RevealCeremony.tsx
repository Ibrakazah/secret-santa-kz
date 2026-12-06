import { useEffect, useRef, useState, type ReactNode } from 'react';
import { haptic } from '../lib/telegram';
import { chime } from '../lib/sound';
import { revealFanfare } from '../lib/sfx';
import type { RevealResult } from '../../shared/api';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { Empty } from './Ui';
import { IlluGiftBox } from './Illustrations';
import { ThanksPhoto } from './ThanksPhoto';
import { GiftBoxArt } from './GiftUnwrap';
import { RevealFx, prefersReducedMotion, type RevealFxHandle } from './RevealFx';

import { t } from '../i18n';
type Pair = RevealResult['pairs'][number];
export type RevealMe = { name: string; avatar: Pair['giver']['avatar'] } | null;

const LID_MS = 450; // бант и лента ушли, крышка подлетает
const BURST_MS = 1250; // из коробки поднимается письмо — салют
const OPEN_MS = 2300; // дальше каскад пар
const STEP_MS = 600; // одна пара в каскаде

/** Пара «моя»: я получатель (toMe) или я Санта (совпали имя и аватар — других признаков в контракте нет). */
export const pairRole = (p: Pair, me: RevealMe): 'recv' | 'give' | null =>
  p.toMe ? 'recv' : me && p.giver.name === me.name && p.giver.avatar === me.avatar ? 'give' : null;

function PairCard({ p, role, shown, instant }: { p: Pair; role: 'recv' | 'give' | null; shown: boolean; instant: boolean }) {
  return (
    <article className={`rv-card ${role ? 'rv-mine' : ''} ${shown ? 'rv-in' : ''} ${instant ? 'rv-instant' : ''}`} data-mine={role ?? undefined}>
      {role && (
        <span className="rv-badge">
          <Icon name="sparkle" size={14} /> {role === 'recv' ? t('Ваш Санта') : t('Вы дарили')}
        </span>
      )}
      <div className="rv-pair">
        <div className="rv-side">
          <Avatar id={p.giver.avatar} size={56} />
          <strong>{p.giver.name}</strong>
          <small>{t('Санта')}</small>
        </div>
        <div className="rv-link">
          {/* aria-label на div/span без роли скринридеры игнорируют — связка «А дарит Б» терялась */}
          <span className="sr-only">{t('дарит')}</span>
          <span className="rv-ribbon" />
          <span className="rv-gift">
            <Icon name="gift" size={22} />
          </span>
          <span className="rv-ribbon" />
        </div>
        <div className="rv-side">
          <Avatar id={p.receiver.avatar} size={56} />
          <strong>{p.receiver.name}</strong>
          <small>{t('Получатель')}</small>
        </div>
      </div>
      {p.guess && (
        <span className={`rv-guess${p.guess.right ? ' right' : ''}`}>
          {p.guess.right ? t('Угадал(а) своего Санту!') : t('Думал(а) на: {who}', { who: p.guess.name })}
        </span>
      )}
      {p.thanks && (
        <p className="thanks-bubble">
          <span>{t('Спасибо от получателя')}</span>«{p.thanks}»
        </p>
      )}
      {p.thanksPhotoUrl && <ThanksPhoto url={p.thanksPhotoUrl} receiver={p.receiver.name} />}
    </article>
  );
}

type Stage = 'wrapped' | 'opening' | 'cascade' | 'done';

/**
 * Церемония: общий подарок — развязываешь бант, крышка слетает, поднимается письмо (салют) → пары раскрываются каскадом
 * (~0.6 с на пару) → «С Новым годом!».
 * «Пропустить» мгновенно показывает все пары. При prefers-reduced-motion — сразу итог без движения и частиц.
 */
export function RevealCeremony({
  pairs,
  me,
  thanks,
  canThank,
  onStart,
  onUnwrap,
  onThankClick,
  past = true,
}: {
  pairs: Pair[];
  me: RevealMe;
  thanks: ReactNode;
  canThank: boolean;
  onStart?: () => void;
  /** Подарок открыт (бант развязан, «Пропустить» или reduced-motion) — пары вот-вот на экране. */
  onUnwrap?: () => void;
  onThankClick: () => void;
  /** день обмена наступил — «кто кому дарил»; раскрыли раньше — «кто кому дарит» */
  past?: boolean;
}) {
  const reduced = useRef(prefersReducedMotion()).current;
  const total = pairs.length;
  const [stage, setStage] = useState<Stage>(reduced ? 'done' : 'wrapped');
  const [shown, setShown] = useState(reduced ? total : 0);
  const [skipped, setSkipped] = useState(reduced);
  const fx = useRef<RevealFxHandle>(null);
  const els = useRef<(HTMLElement | null)[]>([]);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onStart?.();
    // на телефоне коробка с «Развязать бант» оказывалась ниже края экрана: доводим её под шапку
    const el = stageRef.current;
    if (el && el.getBoundingClientRect().bottom > window.innerHeight) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- onStart зовём один раз при монтировании

  // салют за карточками включаем, когда подарок открыт, а не сразу при монтировании — иначе он гремел над закрытой коробкой
  const isOpen = stage !== 'wrapped';
  useEffect(() => {
    if (isOpen) onUnwrap?.();
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps -- реагируем только на смену стадии

  // вступление: wrapped (ждём касания) → opening → cascade
  useEffect(() => {
    if (stage !== 'opening') return;
    const t1 = setTimeout(() => chime(2), LID_MS);
    const t2 = setTimeout(() => {
      fx.current?.fire('burst');
      chime(5);
      haptic('medium');
    }, BURST_MS);
    const t3 = setTimeout(() => setStage('cascade'), OPEN_MS);
    return () => [t1, t2, t3].forEach(clearTimeout);
  }, [stage]);

  const unwrap = () => {
    if (stage !== 'wrapped') return;
    chime(0);
    haptic('light');
    setStage('opening');
  };

  // каскад: по одной паре за STEP_MS
  useEffect(() => {
    if (stage !== 'cascade') return;
    if (total === 0) {
      setStage('done');
      return;
    }
    const id = setInterval(() => setShown((n) => Math.min(total, n + 1)), STEP_MS);
    setShown(1);
    return () => clearInterval(id);
  }, [stage, total]);

  useEffect(() => {
    if (stage === 'cascade' && shown >= total && total > 0) {
      const t = setTimeout(() => setStage('done'), skipped ? 0 : 700);
      return () => clearTimeout(t);
    }
  }, [stage, shown, total, skipped]);

  // новая карточка: подкрутить, чтобы она была видна; своя пара — золотые искры
  useEffect(() => {
    if (stage !== 'cascade' || skipped || shown < 1) return;
    chime(shown - 1);
    haptic('light');
    const el = els.current[shown - 1];
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 90 || r.top < 60) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (el.dataset.mine) fx.current?.fire('sparks', r.left + r.width / 2, Math.min(Math.max(r.top + r.height / 2, 80), window.innerHeight - 80));
  }, [shown, stage, skipped]);

  // финал: большой залп и снегопад
  useEffect(() => {
    if (stage !== 'done') return;
    // звук и вибрация — не движение: при reduced-motion остаются (звук всё равно выключен по умолчанию)
    revealFanfare();
    haptic('success');
    if (reduced) return;
    fx.current?.fire('burst');
    const t = setTimeout(() => fx.current?.fire('snow'), 250);
    return () => clearTimeout(t);
  }, [stage, reduced]);

  const skip = () => {
    setSkipped(true);
    setShown(total);
    setStage((s) => (s === 'wrapped' || s === 'opening' ? 'cascade' : s));
  };

  const intro = stage === 'wrapped' || stage === 'opening';
  const showCards = stage === 'cascade' || stage === 'done';

  return (
    <div className="stack rv-ceremony">
      <RevealFx ref={fx} />
      {!reduced && (
        <div ref={stageRef} className={`rv-stage ${showCards ? 'rv-stage-out' : ''}`} aria-hidden={showCards}>
          <div className={`gu-card rv-present${stage === 'opening' ? ' gu-opening' : ''}`}>
            <div className="gu-stage">
              <div className="gu-box" onClick={unwrap}>
                <GiftBoxArt />
              </div>
              {stage === 'opening' && (
                <div className="gu-rise rv-present-letter">
                  <Icon name="sparkle" size={22} />
                  <strong>{past ? t('Кто кому дарил') : t('Кто кому дарит')}</strong>
                </div>
              )}
            </div>
          </div>
          {intro && <p className="rv-caption">{stage === 'wrapped' ? t('Потяните за бант — внутри все пары') : t('Подарок открыт!')}</p>}
          {stage === 'wrapped' && (
            <button type="button" className="btn btn-gold btn-lg rv-present-cta" onClick={unwrap}>
              {t('Развязать бант')}
            </button>
          )}
        </div>
      )}
      {intro && (
        <div className="rv-skip-row">
          <button className="rv-skip" onClick={skip}>
            {t('Пропустить')}
          </button>
        </div>
      )}
      {showCards && (
        <>
          <section className="reveal-head rv-head">
            <h2>{past ? t('Вот кто кому дарил!') : t('Вот кто кому дарит!')}</h2>
            <p className="lead">{t('Все пары раскрылись одновременно.')}</p>
          </section>
          {stage === 'cascade' && total > 1 && (
            <div className="rv-skip-row">
              <button className="rv-skip" onClick={skip}>
                {t('Пропустить')}
              </button>
            </div>
          )}
          {total === 0 ? (
            <div className="card">
              <Empty art={<IlluGiftBox />} title={t('Пар нет')}>
                {t('В этой группе нет пар для показа.')}
              </Empty>
            </div>
          ) : (
            <div className="rv-list">
              {pairs.map((p, i) => (
                <div key={i} ref={(e) => void (els.current[i] = e?.firstElementChild as HTMLElement | null)} className="rv-slot">
                  <PairCard p={p} role={pairRole(p, me)} shown={i < shown} instant={skipped} />
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {stage === 'done' && (
        <>
          <section className="rv-finale">
            <div className="rv-finale-star" aria-hidden="true">
              <Icon name="sparkle" size={34} />
            </div>
            <h2>{t('С Новым годом!')}</h2>
            <p>{t('Пусть подарки радуют, а все желания сбываются.')}</p>
            {canThank && (
              <button className="btn btn-gold" onClick={onThankClick}>
                <Icon name="gift" size={18} /> {t('Поблагодарить Санту')}
              </button>
            )}
          </section>
          {thanks}
        </>
      )}
    </div>
  );
}
