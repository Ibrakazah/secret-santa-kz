// Режим вечеринки (ADR-43): экран для проектора или телевизора на празднике.
// До раскрытия — большой обратный отсчёт и агрегаты (сколько гадают, у организатора — сколько купили и получили).
// После раскрытия — пары по одной, крупно, с отметкой «угадал своего Санту» и финальный слайд «Лучшие сыщики».
// Никаких данных сверх того, что участнику и так доступно: всё берётся из тех же ручек, что и вкладки группы.
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RevealResult } from '../../shared/api';
import { api, ApiError } from '../lib/api';
import { useAct, useGroup, useProgress, useReveal, useRevealStatus } from '../lib/hooks';
import { useGuess } from '../group/Guess';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { RevealFx, prefersReducedMotion, type RevealFxHandle } from '../components/RevealFx';
import { useSkyMode } from '../components/sky';
import { countStep, countable } from '../lib/easter';
import { Spinner, ErrorBox } from '../components/Ui';
import { chime } from '../lib/sound';
import { useTitle } from '../lib/title';
import { t } from '../i18n';

const SLIDE_MS = 7000;

function pad(n: number) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function Countdown({ seconds }: { seconds: number }) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const cells: [string, string][] = d > 0 ? [[String(d), t('дн')], [pad(h), t('ч')], [pad(m), t('мин')]] : [[pad(h), t('ч')], [pad(m), t('мин')], [pad(s), t('сек')]];
  return (
    <div className="pt-count" role="timer" aria-live="off">
      {cells.map(([v, u], i) => (
        <div className="pt-cell" key={i}>
          <strong>{v}</strong>
          <span>{u}</span>
        </div>
      ))}
    </div>
  );
}

/** Секунды до раскрытия, тикающие локально между опросами сервера (сервер — источник истины). */
function useTicking(serverSeconds: number | undefined, at: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (serverSeconds === undefined) return undefined;
  return Math.max(0, Math.round(serverSeconds - (now - at) / 1000));
}

export function PartyPage() {
  const { id = '' } = useParams();
  const g = useGroup(id);
  const status = useRevealStatus(id, !!g.data && g.data.group.status !== 'open', true);
  const revealed = g.data?.group.status === 'revealed' || !!status.data?.revealed;
  const rv = useReveal(id, revealed);
  useSkyMode(revealed ? 'fireworks' : 'night');
  const guess = useGuess(id, !!g.data && g.data.group.status === 'drawn', true);
  const isOrg = !!g.data?.me.isOrganizer;
  const progress = useProgress(id, isOrg && g.data?.group.status === 'drawn');
  useTitle(g.data ? t('Вечеринка · {name}', { name: g.data.group.name }) : t('Вечеринка'));
  const at = useMemo(() => Date.now(), [status.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps -- отметка времени ответа, пересчёт только с новым ответом
  const left = useTicking(status.data?.secondsLeft, at);

  // пока открыт экран вечеринки, проектор не гаснет; браузер снимает блокировку при скрытии вкладки — берём заново
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    let alive = true;
    const nav = navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } };
    const take = () => {
      if (!nav.wakeLock || document.visibilityState !== 'visible') return;
      nav.wakeLock
        .request('screen')
        .then((l) => {
          if (alive) lock = l;
          else void l.release().catch(() => {});
        })
        .catch(() => {});
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', take);
      void lock?.release().catch(() => {});
    };
  }, []);

  if (g.isPending) return <Spinner label={t('Загружаем…')} />;
  // обрыв связи — не «группа не найдена»: даём повторить (проектор на празднике часто на слабом Wi-Fi)
  if (!g.data && g.error instanceof ApiError && g.error.code !== 'not_found' && g.error.code !== 'forbidden')
    return (
      <div className="party party-msg">
        <ErrorBox error={g.error} onRetry={() => g.refetch()} />
      </div>
    );
  if (!g.data)
    return (
      <div className="party party-msg">
        <h1>{t('Группа не найдена')}</h1>
        <Link className="btn btn-gold" to="/">{t('На главную')}</Link>
      </div>
    );
  const { group, members } = g.data;
  const people = members.filter((m) => !m.gone).length;
  // счётчики «гадают / куплено / вручено» считают только людей: при 5 ботах «6 участников» рядом с «0/1» выглядело ошибкой
  const bots = members.filter((m) => !m.gone && m.isBot).length;

  return (
    <div className="party">
      <header className="pt-top">
        <div>
          <p className="pt-eyebrow">{t('Тайный Санта · вечеринка')}</p>
          <h1 className="pt-title">{group.name}</h1>
        </div>
        <div className="pt-actions">
          <FullscreenButton />
          <Link className="btn btn-ghost btn-sm" to={`/g/${group.id}`}>
            <Icon name="x" size={16} /> {t('Закрыть')}
          </Link>
        </div>
      </header>

      {group.status === 'open' ? (
        <div className="pt-wait">
          <p className="pt-big">{t('Жеребьёвки ещё не было')}</p>
          <p className="pt-sub">{t('Участников: {n}. Когда организатор проведёт жеребьёвку, здесь начнётся отсчёт до раскрытия.', { n: people })}</p>
        </div>
      ) : revealed ? (
        rv.data ? <Slides data={rv.data} /> : rv.isError ? <ErrorBox error={rv.error} onRetry={() => rv.refetch()} /> : <Spinner label={t('Раскрываем…')} />
      ) : (
        <div className="pt-wait">
          <p className="pt-sub">{t('До раскрытия пар')}</p>
          {left !== undefined && <Countdown seconds={left} />}
          <div className="pt-stats">
            <Stat value={bots ? `${people - bots} + ${bots}` : people} label={bots ? t('людей + ботов') : t('участников')} />
            {guess.data && <Stat value={`${guess.data.guessed}/${guess.data.total}`} label={t('уже гадают, кто их Санта')} />}
            {progress.data && <Stat value={`${progress.data.bought}/${progress.data.total}`} label={t('подарков куплено')} />}
            {progress.data && <Stat value={`${progress.data.received}/${progress.data.total}`} label={t('подарков вручено')} />}
          </div>
          <p className="pt-hint">
            <Icon name="sparkle" size={18} /> {t('Угадайте своего Санту: приложение → группа → «Мой Санта». Кто угадал — узнаем в момент раскрытия.')}
          </p>
          {isOrg && <OpenNow groupId={group.id} />}
        </div>
      )}
    </div>
  );
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="pt-stat">
      <strong>
        <CountUp value={value} />
      </strong>
      <span>{label}</span>
    </div>
  );
}

/** Числа на проекторе «докручиваются» до значения (раз при появлении и при каждом росте); «3/5» — по числителю. «3 + 2» и прочее — как есть. */
function CountUp({ value }: { value: string | number }) {
  const text = String(value);
  const m = countable(text);
  const target = m ? m.n : 0;
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? target : 0));
  // с какого числа крутить дальше — с того, что сейчас на экране (а не с прошлой цели: иначе число прыгает назад)
  const onScreen = useRef(shown);
  useEffect(() => {
    if (!m || prefersReducedMotion()) {
      onScreen.current = target;
      return setShown(target);
    }
    const start = onScreen.current;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 900);
      const v = start + countStep(target - start, p);
      onScreen.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps -- анимация перезапускается только от новой цели
  if (!m) return <>{text}</>;
  return (
    <>
      {shown}
      {m.rest}
    </>
  );
}

function FullscreenButton() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const f = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  if (!document.fullscreenEnabled) return null;
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      onClick={() => (on ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}
    >
      {on ? t('Свернуть') : t('На весь экран')}
    </button>
  );
}

function OpenNow({ groupId }: { groupId: string }) {
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState('');
  const open = useAct(() => api(`/groups/${groupId}/reveal/open`, { body: { confirmEarly: true } }), {
    invalidate: [['revealStatus', groupId], ['group', groupId], ['groups']],
    silent: true,
    onError: (e) => setErr(e instanceof ApiError ? e.message : t('Не получилось')),
  });
  return ask ? (
    <div className="pt-confirm" role="group" aria-labelledby="pt-confirm-q" onKeyDown={(e) => e.key === 'Escape' && setAsk(false)}>
      <span id="pt-confirm-q">{t('Раскрыть все пары прямо сейчас — для всей группы?')}</span>
      {/* фокус — на подтверждение, иначе с клавиатуры он улетал в начало страницы */}
      <button type="button" className="btn btn-gold" autoFocus disabled={open.isPending} onClick={() => open.mutate()}>
        {t('Да, раскрываем!')}
      </button>
      <button type="button" className="btn btn-ghost" onClick={() => setAsk(false)}>
        {t('Отмена')}
      </button>
      {err && <p className="pt-err" role="alert">{err}</p>}
    </div>
  ) : (
    <button type="button" className="btn btn-gold btn-lg pt-open" onClick={() => setAsk(true)}>
      {t('Раскрыть пары')}
    </button>
  );
}

/** Пары по одной: автопрокрутка, стрелки и пробел, точки внизу; последний слайд — итоги «Угадай Санту». */
function Slides({ data }: { data: RevealResult }) {
  const pairs = data.pairs;
  const total = pairs.length + 1;
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const fx = useRef<RevealFxHandle>(null);
  const stage = useRef<HTMLDivElement>(null);
  const go = useCallback((d: number) => setI((x) => (x + d + total) % total), [total]);

  // «Раскрыть пары» нажимают внизу экрана ожидания — слайды должны начинаться с шапки, а не с прокрученной середины
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (paused) return; // смена слайда — не движение; при reduced motion выключены только эффекты, пауза есть всегда
    const id = setTimeout(() => go(1), SLIDE_MS);
    return () => clearTimeout(id);
  }, [i, paused, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        go(1);
      } else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key.toLowerCase() === 'p') setPaused((p) => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  // звук и искры на каждом слайде; на угаданной паре и на финале — салют
  useEffect(() => {
    chime(i);
    const r = stage.current?.getBoundingClientRect();
    if (!r) return;
    const p = pairs[i];
    const big = !p || p.guess?.right;
    fx.current?.fire(big ? 'burst' : 'sparks', r.left + r.width / 2, r.top + r.height * 0.35);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps -- эффекты только на смену слайда

  const p = pairs[i];
  const sleuths = pairs.filter((x) => x.guess?.right).map((x) => x.receiver);
  return (
    <div className="pt-show">
      <RevealFx ref={fx} />
      <div className="pt-slide" ref={stage} key={i} aria-live="polite">
        {p ? (
          <>
            <p className="pt-sub">{t('Пара {n} из {total}', { n: i + 1, total: pairs.length })}</p>
            <div className="pt-pair">
              <figure>
                <Avatar id={p.giver.avatar} size={150} />
                <figcaption>{p.giver.name}</figcaption>
                <small>{t('Тайный Санта')}</small>
              </figure>
              <div className="pt-arrow" aria-hidden="true">
                <Icon name="gift" size={44} />
              </div>
              <figure>
                <Avatar id={p.receiver.avatar} size={150} />
                <figcaption>{p.receiver.name}</figcaption>
                <small>{t('получатель')}</small>
              </figure>
            </div>
            {p.guess ? (
              <p className={`pt-guess ${p.guess.right ? 'right' : 'miss'}`}>
                {p.guess.right
                  ? t('{name} угадал(а) своего Санту!', { name: p.receiver.name })
                  : t('{name} думал(а) на: {who}', { name: p.receiver.name, who: p.guess.name })}
              </p>
            ) : p.guess === null ? (
              <p className="pt-guess none">{t('{name}: без догадки', { name: p.receiver.name })}</p>
            ) : null}
            {p.thanks && <blockquote className="pt-thanks">«{p.thanks}»</blockquote>}
          </>
        ) : (
          <div className="pt-final">
            <p className="pt-sub">{t('Угадай Санту: итоги')}</p>
            <p className="pt-big">
              {data.guesses && data.guesses.guessed > 0
                ? t('Угадали {right} из {guessed}', { right: data.guesses.right, guessed: data.guesses.guessed })
                : t('В этот раз никто не гадал')}
            </p>
            {sleuths.length > 0 && (
              <>
                <h2 className="pt-sleuth-h">{t('Лучшие сыщики')}</h2>
                <ul className="pt-sleuths">
                  {sleuths.map((s, k) => (
                    <li key={k}>
                      <Avatar id={s.avatar} size={72} />
                      <span>{s.name}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="pt-sub">{t('С Новым годом! 🎄')}</p>
          </div>
        )}
      </div>
      <div className="pt-nav">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(-1)} aria-label={t('Назад')}>
          ‹
        </button>
        <div className="pt-dots" aria-hidden="true">
          {Array.from({ length: total }, (_, k) => (
            <span key={k} className={k === i ? 'on' : ''} />
          ))}
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPaused((x) => !x)}>
          {paused ? t('Продолжить показ') : t('Пауза')}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(1)} aria-label={t('Вперёд')}>
          ›
        </button>
      </div>
    </div>
  );
}
