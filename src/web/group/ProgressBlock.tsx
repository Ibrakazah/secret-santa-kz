import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Progress } from '../../shared/api';
import { useProgress } from '../lib/hooks';
import { Ring, Spinner } from '../components/Ui';
import { Icon } from '../components/Icon';
import { ANON_README_URL, serverReplyPreview } from '../lib/anonProof';
import { t } from '../i18n';
import { tr } from '../i18n/rich';

type Bulb = 'none' | 'bought' | 'received';

/** Гирлянда-прогресс: по лампочке на участника. Состояния восстанавливаются из общих счётчиков (кто именно — не раскрывается). */
function ProgressGarland({ total, bought, received }: { total: number; bought: number; received: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setSeen(true);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const n = Math.max(total, 0);
  const bulbs: Bulb[] = Array.from({ length: n }, (_, i) => (i < received ? 'received' : i < bought ? 'bought' : 'none'));
  const perRow = 10;
  const rows = Math.max(1, Math.ceil(n / perRow));
  const step = 36;
  const cols = Math.min(Math.max(n, 1), perRow);
  const w = cols * step;
  const rowH = 44;
  return (
    <div className={`garland-prog ${seen ? 'seen' : ''}`} ref={ref}>
      <svg viewBox={`0 0 ${w} ${rows * rowH}`} width={w} role="img" aria-label={t('Лампочки участников: {received} получили, {bought} купили из {n}', { received, bought, n })} focusable="false">
        {Array.from({ length: rows }, (_, r) => (
          <path
            key={r}
            d={`M0 ${r * rowH + 6} ` + Array.from({ length: cols }, (_, c) => `Q${c * step + step / 2} ${r * rowH + 16} ${(c + 1) * step} ${r * rowH + 6}`).join(' ')}
            className="garland-cord"
            strokeWidth="2"
            fill="none"
          />
        ))}
        {bulbs.map((b, i) => {
          const r = Math.floor(i / perRow);
          const c = i % perRow;
          return (
            <circle
              key={i}
              className={`bulb bulb-${b}`}
              cx={c * step + step / 2}
              cy={r * rowH + 24}
              r="7"
              style={{ ['--i' as string]: i }}
            />
          );
        })}
      </svg>
    </div>
  );
}

/** Плашка «Что видит организатор»: анонимность видна и проверяема за секунды — показываем весь ответ сервера организатору как есть. */
function OrganizerSees({ reply }: { reply?: Progress }) {
  return (
    <div className="org-sees" role="note">
      <span className="org-sees-seal" aria-hidden="true">
        <Icon name="lock" size={18} />
      </span>
      <div className="org-sees-body">
        <p className="org-sees-head">
          <strong>{t('Вы видите только числа.')}</strong> {t('Кто кому дарит — не видите даже вы.')}
        </p>
        <details className="org-sees-more">
          <summary>{t('Как это проверено')}</summary>
          {reply && (
            <>
              <p className="org-sees-cap">{t('Весь ответ сервера вам — имён в нём нет:')}</p>
              <code className="org-sees-json">{serverReplyPreview(reply)}</code>
            </>
          )}
          <p className="org-sees-cap">{t('Пару видит только сам даритель. Тест сверяет ответы сервера при разных жеребьёвках — они совпадают.')}</p>
          <a className="org-sees-link" href={ANON_README_URL} target="_blank" rel="noopener noreferrer">
            {t('Код и тест на GitHub')} <Icon name="external" size={14} />
          </a>
        </details>
      </div>
    </div>
  );
}

export function ProgressBlock({ id, remind, bots = 0 }: { id: string; remind?: ReactNode; bots?: number }) {
  const q = useProgress(id, true);
  const p: Progress | undefined = q.data;
  return (
    <section className="card stack-sm">
      <h2>{t('Как идут подарки')}</h2>
      <OrganizerSees reply={p} />
      {!p ? (
        <Spinner />
      ) : (
        <div className="progress-panel">
          <p className="progress-sum">
            {tr('{bought} из {total} уже купили', { bought: <b>{p.bought}</b>, total: p.total })} <span aria-hidden="true">·</span>{' '}
            {tr('{received} получили', { received: <b>{p.received}</b> })}
          </p>
          {bots > 0 && <p className="on-dark small progress-note">{t('Боты не покупают подарков — в прогрессе считаются только люди.')}</p>}
          {/* Гирлянда — пока никто не купил, это ряд погасших лампочек без информации: кольца ниже и так показывают 0.
              С первой покупкой появляется и загорается по лампочке на подарок; цвета те же, что у колец, так что отдельная легенда не нужна. */}
          {p.bought + p.received > 0 && <ProgressGarland total={p.total} bought={p.bought} received={p.received} />}
          <div className="progress-rings">
            <Ring value={p.bought} total={p.total} label={t('купили')} color="#f2c14e" />
            <Ring value={p.received} total={p.total} label={t('получили')} color="#e04a66" />
          </div>
          {remind}
        </div>
      )}
    </section>
  );
}
