// Шпаргалка пробной группы («Попробовать за минуту»): пять шагов полного цикла, каждый — ссылка туда, где он делается,
// и галочка по реальному состоянию группы. Только у организатора группы, где все остальные — боты.
// Получателя не называем нигде: он остаётся тайной до раскрытия.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { GroupDetail } from '../../shared/api';
import { useChat } from '../lib/hooks';
import { isRevealUnwrapped, isUnwrapped } from '../lib/unwrap';
import { Icon } from '../components/Icon';
import { t } from '../i18n';
import '../styles/trial.css';

/** Пробная группа: я организатор, и кроме меня в ней только боты. */
export function isTrialGroup(d: GroupDetail): boolean {
  const others = d.members.filter((m) => !m.isOrganizer);
  return d.me.isOrganizer && others.length > 0 && others.every((m) => m.isBot);
}

/**
 * Ссылка на тот же экран (та же вкладка) не прокручивает сама: доводим до нужного блока —
 * чата (и ставим курсор в поле) или начала вкладки. Под липкой полосой вкладок оставляем отступ.
 */
function scrollToBlock(targetId: 'chat' | 'group-panel') {
  let tries = 0;
  const go = () => {
    const el = document.getElementById(targetId);
    if (!el) {
      if (++tries < 20) window.setTimeout(go, 100);
      return;
    }
    if (targetId === 'chat') el.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
    const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 150);
    window.scrollTo({ top });
  };
  window.setTimeout(go, 120);
}

const HIDE_KEY = (id: string) => `santa:trial-hide:${id}`;

export function TrialChecklist({ detail }: { detail: GroupDetail }) {
  const id = detail.group.id;
  const status = detail.group.status;
  const drawn = status !== 'open';
  const chat = useChat(id, 'recipient', false, drawn && status !== 'revealed');
  // распаковку коробки GiveTab отмечает в localStorage — перечитываем при возврате на вкладку и раз в пару секунд
  const [unwrapped, setUnwrapped] = useState(() => isUnwrapped(id));
  // и бант на экране раскрытия: «Раскрыть сейчас» без просмотра пар — ещё не конец цикла
  const [pairsSeen, setPairsSeen] = useState(() => isRevealUnwrapped(id));
  const revealed = status === 'revealed';
  useEffect(() => {
    if (!drawn || (unwrapped && (!revealed || pairsSeen))) return;
    const tick = () => {
      setUnwrapped(isUnwrapped(id));
      setPairsSeen(isRevealUnwrapped(id));
    };
    const h = window.setInterval(tick, 1500);
    window.addEventListener('storage', tick);
    return () => {
      window.clearInterval(h);
      window.removeEventListener('storage', tick);
    };
  }, [id, drawn, unwrapped, revealed, pairsSeen]);
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(HIDE_KEY(id)) === '1';
    } catch {
      return false;
    }
  });

  const wrote = revealed || (chat.data?.messages.some((m) => m.mine) ?? false);
  const steps = [
    { done: drawn, label: t('Провести жеребьёвку'), to: `/g/${id}/people` },
    { done: drawn && (unwrapped || revealed), label: t('Открыть шар — получатель останется тайной до раскрытия'), to: `/g/${id}/give` },
    { done: drawn && wrote, label: t('Написать получателю в тайный чат — бот ответит'), to: `/g/${id}/give#chat` },
    { done: detail.me.bought || revealed, label: t('Отметить «Подарок куплен»'), to: `/g/${id}/give` },
    { done: revealed && pairsSeen, label: t('Раскрыть пары'), to: `/g/${id}/reveal` },
  ];
  // шаги по порядку: галочка у позднего шага без раннего (например, раскрыли сразу) — тоже засчитываем
  const current = steps.findIndex((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;

  if (hidden) return null;
  if (current === -1) {
    return (
      <section className="trial-card trial-done" aria-label={t('Пробная группа')}>
        <Icon name="sparkle" size={20} />
        <p>
          <strong>{t('Готово — вы прошли весь цикл')}</strong>
        </p>
        <Link className="trial-party" to={`/party/${id}`}>
          {t('Открыть режим вечеринки')} <span aria-hidden="true">→</span>
        </Link>
      </section>
    );
  }

  return (
    <section className="trial-card" aria-labelledby="trial-title">
      <header className="trial-head">
        <h2 id="trial-title">{t('Весь цикл за минуту')}</h2>
        <span className="trial-count" aria-label={t('Сделано {n} из {total}', { n: doneCount, total: steps.length })}>
          {doneCount}/{steps.length}
        </span>
        <button
          type="button"
          className="trial-hide"
          aria-label={t('Скрыть подсказку')}
          onClick={() => {
            setHidden(true);
            try {
              sessionStorage.setItem(HIDE_KEY(id), '1');
            } catch {
              /* приватный режим */
            }
          }}
        >
          <Icon name="x" size={16} />
        </button>
      </header>
      <ol className="trial-steps">
        {steps.map((s, i) => (
          <li key={i} className={s.done ? 'done' : i === current ? 'now' : ''}>
            <Link to={s.to} replace aria-current={i === current ? 'step' : undefined} onClick={() => scrollToBlock(s.to.endsWith('#chat') ? 'chat' : 'group-panel')}>
              <span className="trial-dot" aria-hidden="true">
                {s.done ? <Icon name="check" size={14} /> : i + 1}
              </span>
              <span className="trial-label">
                {s.label}
                {s.done && <span className="sr-only"> — {t('сделано')}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
