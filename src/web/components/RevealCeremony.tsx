import { useEffect, useRef, useState, type ReactNode } from 'react';
import { haptic } from '../lib/telegram';
import { chime, jingle } from '../lib/sound';
import type { RevealResult } from '../../shared/api';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { Empty } from './Ui';
import { IlluGiftBox } from './Illustrations';
import { ThanksPhoto } from './ThanksPhoto';
import { RevealEnvelope, type EnvState } from './RevealEnvelope';
import { RevealFx, prefersReducedMotion, type RevealFxHandle } from './RevealFx';

import { t } from '../i18n';
type Pair = RevealResult['pairs'][number];
export type RevealMe = { name: string; avatar: Pair['giver']['avatar'] } | null;

const CRACK_MS = 800; // печать трескается
const OPEN_MS = 1700; // клапан откинут, письмо выезжает — дальше каскад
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
        <div className="rv-link" aria-label={t('дарит')}>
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
      {p.thanks && (
        <p className="thanks-bubble">
          <span>{t('Спасибо от получателя')}</span>«{p.thanks}»
        </p>
      )}
      {p.thanksPhotoUrl && <ThanksPhoto url={p.thanksPhotoUrl} receiver={p.receiver.name} />}
    </article>
  );
}

/** Статичный список пар (повторный заход после церемонии): всё сразу, без анимации появления. */
export function RevealChain({ pairs, me }: { pairs: Pair[]; me: RevealMe }) {
  if (!pairs.length)
    return (
      <div className="card">
        <Empty art={<IlluGiftBox />} title={t('Пар нет')}>
          {t('В этой группе нет пар для показа.')}
        </Empty>
      </div>
    );
  return (
    <div className="rv-list">
      {pairs.map((p, i) => (
        <PairCard key={i} p={p} role={pairRole(p, me)} shown instant />
      ))}
    </div>
  );
}

type Stage = 'crack' | 'open' | 'cascade' | 'done';

/**
 * Церемония: печать ломается → конверт открывается (салют) → пары раскрываются каскадом (~0.6 с на пару) → «С Новым годом!».
 * «Пропустить» мгновенно показывает все пары. При prefers-reduced-motion — сразу итог без движения и частиц.
 */
export function RevealCeremony({
  pairs,
  me,
  thanks,
  canThank,
  onStart,
  onThankClick,
}: {
  pairs: Pair[];
  me: RevealMe;
  thanks: ReactNode;
  canThank: boolean;
  onStart?: () => void;
  onThankClick: () => void;
}) {
  const reduced = useRef(prefersReducedMotion()).current;
  const total = pairs.length;
  const [stage, setStage] = useState<Stage>(reduced ? 'done' : 'crack');
  const [shown, setShown] = useState(reduced ? total : 0);
  const [skipped, setSkipped] = useState(reduced);
  const fx = useRef<RevealFxHandle>(null);
  const els = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    onStart?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // вступление: crack → open → cascade
  useEffect(() => {
    if (stage === 'crack') {
      const t = setTimeout(() => {
        setStage('open');
        fx.current?.fire('burst');
        chime(0);
        haptic('medium');
      }, CRACK_MS);
      return () => clearTimeout(t);
    }
    if (stage === 'open') {
      const t = setTimeout(() => setStage('cascade'), OPEN_MS);
      return () => clearTimeout(t);
    }
  }, [stage]);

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
    jingle();
    haptic('success');
    if (reduced) return;
    fx.current?.fire('burst');
    const t = setTimeout(() => fx.current?.fire('snow'), 250);
    return () => clearTimeout(t);
  }, [stage, reduced]);

  const skip = () => {
    setSkipped(true);
    setShown(total);
    setStage((s) => (s === 'crack' || s === 'open' ? 'cascade' : s));
  };

  const env: EnvState = stage === 'crack' ? 'cracked' : 'open';
  const intro = stage === 'crack' || stage === 'open';
  const showCards = stage === 'cascade' || stage === 'done';

  return (
    <div className="stack rv-ceremony">
      <RevealFx ref={fx} />
      {!reduced && (
        <div className={`rv-stage ${showCards ? 'rv-stage-out' : ''}`} aria-hidden={showCards}>
          <RevealEnvelope state={env} />
          {intro && <p className="rv-caption">{stage === 'crack' ? t('Печать трескается…') : t('Конверт открыт!')}</p>}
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
            <h2>{t('Вот кто кому дарил!')}</h2>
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
