import { useEffect, useMemo, useRef, useState } from 'react';
import { chime } from '../lib/sound';
import { markRevealUnwrapped } from '../lib/unwrap';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { GroupDetail, RevealResult } from '../../shared/api';
import { api, ApiError } from '../lib/api';
import { useAct, useMe, useReveal, useRevealStatus } from '../lib/hooks';
import { dateTimeRu, daysUntil } from '../lib/format';
import { ErrorBox, Spinner } from '../components/Ui';
import { ConfirmSheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { RevealCountdown } from '../components/RevealEnvelope';
import { RevealCeremony } from '../components/RevealCeremony';
import { Avatar } from '../components/Avatar';
import { Confetti } from '../components/Confetti';
import { Icon } from '../components/Icon';
import { Illu } from '../components/Illustrations';
import { ThanksPhoto } from '../components/ThanksPhoto';
import { useSkyMode } from '../components/sky';
import { preparePhoto, type PreparedPhoto } from '../lib/photo';

import { StoryButton, type StoryInput } from '../components/StoryCard';
import { t } from '../i18n';
type Pair = RevealResult['pairs'][number];
type RevealMe = { name: string; avatar: Pair['giver']['avatar'] } | null;

/** Пара «моя»: я получатель (toMe) или я Санта (совпали имя и аватар — других признаков в контракте нет). */
const pairRole = (p: Pair, me: RevealMe): 'recv' | 'give' | null =>
  p.toMe ? 'recv' : me && p.giver.name === me.name && p.giver.avatar === me.avatar ? 'give' : null;

const seenKey = (id: string) => `santa:reveal-seen:${id}`;
const wasSeen = (id: string) => {
  try {
    return localStorage.getItem(seenKey(id)) === '1';
  } catch {
    return false;
  }
};
const markSeen = (id: string) => {
  try {
    localStorage.setItem(seenKey(id), '1');
  } catch {
    /* приватный режим — не страшно */
  }
};

function ThanksForm({ groupId, pairs }: { groupId: string; pairs: RevealResult['pairs'] }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const [editing, setEditing] = useState(false);
  // уже отправленное фото: при правке его можно оставить или убрать (тогда уйдёт photo: null)
  const [keepOld, setKeepOld] = useState(false);
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [preparing, setPreparing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const mine = pairs.find((p) => p.toMe);
  // превью живёт в памяти как blob: — отпускаем при замене и уходе с экрана
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.previewUrl)), [photo]);
  const send = useAct(
    () =>
      api(`/groups/${groupId}/thanks`, {
        body: photo
          ? { text: text.trim(), photo: photo.base64 }
          : editing && mine?.thanksPhotoUrl && !keepOld
            ? { text: text.trim(), photo: null }
            : { text: text.trim() },
      }),
    {
      invalidate: [['reveal', groupId]],
      onSuccess: () => {
        setSent(true);
        setPhoto(null);
        toast(editing ? t('Благодарность обновлена') : t('Спасибо отправлено'));
        setEditing(false);
      },
    },
  );
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setPreparing(true);
    try {
      setPhoto(await preparePhoto(file));
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : t('Не получилось открыть фото'), 'error');
    } finally {
      setPreparing(false);
      if (fileRef.current) fileRef.current.value = ''; // то же фото можно выбрать снова
    }
  };
  if (!mine)
    return (
      <section className="card center-text" id="rv-thanks">
        <p>{t('Ваш Санта решил остаться тайным.')}</p>
      </section>
    );
  if ((sent || mine.thanks) && !editing)
    return (
      <section className="card center-text stack-sm" id="rv-thanks">
        <p>{t('Вы поблагодарили своего Санту.')}</p>
        <button
          type="button"
          className="btn btn-ghost-paper btn-sm"
          onClick={() => {
            setText(mine.thanks ?? text);
            setKeepOld(!!mine.thanksPhotoUrl);
            setPhoto(null);
            setEditing(true);
          }}
        >
          {t('Изменить текст или фото')}
        </button>
      </section>
    );
  return (
    <form
      id="rv-thanks"
      className="card stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() && !preparing) send.mutate();
      }}
    >
      <h3>{editing ? t('Изменить благодарность') : t('Сказать спасибо Санте')}</h3>
      <textarea id="rv-thanks-text" className="input" rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Спасибо за подарок, он как раз то, что нужно!')} aria-label={t('Благодарность')} />
      {!photo && keepOld && mine.thanksPhotoUrl ? (
        <div className="thanks-photo-preview">
          <img src={mine.thanksPhotoUrl} alt={t('Отправленное фото подарка')} />
          <button type="button" className="btn btn-ghost-paper btn-sm" onClick={() => setKeepOld(false)} disabled={send.isPending}>
            <Icon name="trash" size={18} /> {t('Убрать фото')}
          </button>
        </div>
      ) : photo ? (
        <div className="thanks-photo-preview">
          <img src={photo.previewUrl} alt={t('Выбранное фото подарка')} />
          <button type="button" className="btn btn-ghost-paper btn-sm" onClick={() => setPhoto(null)} disabled={send.isPending}>
            <Icon name="trash" size={18} /> {t('Убрать фото')}
          </button>
        </div>
      ) : (
        <label className={`btn btn-ghost-paper btn-sm thanks-photo-pick ${preparing ? 'is-busy' : ''}`}>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="visually-hidden-input"
            disabled={preparing || send.isPending}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
          <Icon name="plus" size={18} /> {preparing ? t('Готовим фото…') : t('Приложить фото подарка')}
        </label>
      )}
      <p className="muted thanks-photo-hint">{t('Необязательно. Фото уменьшим и уберём из него геометку; увидят все участники группы.')}</p>
      <button className="btn btn-primary btn-block" disabled={!text.trim() || send.isPending || preparing}>
        {editing ? t('Сохранить') : t('Отправить')}
      </button>
      {editing && (
        <button type="button" className="btn btn-ghost-paper btn-sm" onClick={() => { setEditing(false); setPhoto(null); }} disabled={send.isPending}>
          {t('Отмена')}
        </button>
      )}
    </form>
  );
}

/** 112px, 14 зубцов: край сургуча неровный (clip-path на кнопке, тень — на обёртке). */
const SEAL_CLIP = `polygon(${Array.from({ length: 28 }, (_, i) => {
  const a = (i / 28) * Math.PI * 2;
  const r = i % 2 ? 46 : 50;
  return `${(50 + r * Math.cos(a)).toFixed(1)}% ${(50 + r * Math.sin(a)).toFixed(1)}%`;
}).join(',')})`;

/** До раскрытия: запечатанное письмо и живой отсчёт. Когда время вышло, печать дрожит, пока сервер подтверждает раскрытие. */
function Waiting({ detail, seconds, shaking }: { detail: GroupDetail; seconds: number; shaking: boolean }) {
  const { group, me } = detail;
  const toast = useToast();
  const [ask, setAsk] = useState(false);
  const open = useAct(() => api(`/groups/${group.id}/reveal/open`, { body: { confirmEarly: true } }), {
    invalidate: [['revealStatus', group.id], ['group', group.id], ['groups']],
    silent: true,
    onSuccess: () => setAsk(false),
    onError: (e) => {
      setAsk(false);
      toast(e instanceof ApiError ? e.message : t('Не получилось'), 'error');
    },
  });
  return (
    <div className="stack">
      <section className="rv-wait">
        <div className={`rv-seal-art ${shaking ? 'shaking' : ''}`}>
          <Illu name="seal-closed" size={160} />
        </div>
        <h2>{shaking ? t('Печать трескается…') : t('Конверт запечатан')}</h2>
        {shaking ? <p className="lead">{t('Секунду, открываем конверт для всех.')}</p> : <RevealCountdown seconds={seconds} />}
        <p className="rv-when">{t('Все пары откроются одновременно {when}', { when: dateTimeRu(group.revealAt, group.tz) })}</p>
      </section>
      <p className="hint-dark">{t('До этого момента никто не знает, кто кому дарит: ни организатор, ни сами Санты. Вишлист своего получателя вы видите во вкладке «Кому я дарю», а кто он — узнаете здесь.')}</p>
      <Link className="btn btn-ghost party-link" to={`/party/${group.id}`}>
        <Icon name="star" size={16} /> {t('Режим вечеринки — показать на проекторе')}
      </Link>
      {me.isOrganizer && (
        <section className="rv-organizer">
          <span className="rv-seal-wrap">
            <button className="rv-seal-btn" style={{ clipPath: SEAL_CLIP }} disabled={open.isPending || shaking} onClick={() => setAsk(true)} aria-label={t('Раскрыть сейчас')}>
              {t('Раскрыть')}
              <br />
              {t('сейчас')}
            </button>
          </span>
          <p className="muted">{t('Время раскрытия можно поменять во вкладке «Управление». Раскрытие нельзя отменить.')}</p>
        </section>
      )}
      <ConfirmSheet open={ask} onClose={() => setAsk(false)} title={t('Раскрыть всех сейчас?')} confirmLabel={t('Раскрыть сейчас')} busy={open.isPending} onConfirm={() => open.mutate()}>
        <p>{t('Запланировано на {when}. Если раскрыть сейчас, все участники сразу увидят, кто кому дарил.', { when: dateTimeRu(group.revealAt, group.tz) })}</p>
        <p>{t('Отменить это нельзя.')}</p>
      </ConfirmSheet>
    </div>
  );
}

/** Карточка пары: в покое виден оборот, по касанию — лицо. Сама не переворачивается. */
function FlipCard({ p, role, flipped, onFlip, index }: { p: Pair; role: 'recv' | 'give' | null; flipped: boolean; onFlip: () => void; index: number }) {
  return (
    <>
    <div className="rv-flip-cell">
    <button
      type="button"
      className={`rv-flip ${flipped ? 'rv-flipped' : ''} ${role ? 'rv-mine' : ''}`}
      aria-label={t('Пара {n}', { n: index + 1 })}
      aria-expanded={flipped}
      onClick={onFlip}
      style={{ ['--i' as string]: Math.min(index, 8) }}
    >
      <span className="rv-flip-inner">
        <span className="rv-face rv-face-back" aria-hidden={flipped}>
          <span className="rv-seal-44">
            <Icon name="star" size={18} />
          </span>
          <span className="rv-flip-num">{t('Пара {n}', { n: index + 1 })}</span>
          <span className="rv-flip-hint">{t('Нажмите, чтобы узнать')}</span>
        </span>
        <span className="rv-face rv-face-front" aria-hidden={!flipped}>
          {role && <span className="rv-badge">{role === 'recv' ? t('Ваш Санта') : t('Вы дарили')}</span>}
          <span className="rv-pair">
            <span className="rv-side">
              <Avatar id={p.giver.avatar} size={56} />
              <strong>{p.giver.name}</strong>
              <small>{t('Санта')}</small>
            </span>
            <span className="rv-link">
              {/* aria-label на div/span без роли скринридеры игнорируют — связка «А дарит Б» терялась */}
              <span className="sr-only">{t('дарит')}</span>
              <span className="rv-ribbon" />
              <span className="rv-gift">
                <Icon name="gift" size={20} />
              </span>
              <span className="rv-ribbon" />
            </span>
            <span className="rv-side">
              <Avatar id={p.receiver.avatar} size={56} />
              <strong>{p.receiver.name}</strong>
              <small>{t('Получатель')}</small>
            </span>
          </span>
          {p.guess && (
            <span className={`rv-guess${p.guess.right ? ' right' : ''}`}>
              {p.guess.right ? t('Угадал(а) своего Санту!') : t('Думал(а) на: {who}', { who: p.guess.name })}
            </span>
          )}
          {p.thanks && (
            <span className="rv-note">
              <span>{t('Спасибо от получателя')}</span>
              «{p.thanks}»
            </span>
          )}
        </span>
      </span>
    </button>
    {/* Фото — отдельная кнопка под карточкой: внутри кнопки-карточки другая кнопка недопустима. */}
    {flipped && p.thanksPhotoUrl && <ThanksPhoto url={p.thanksPhotoUrl} receiver={p.receiver.name} />}
    </div>
    <span className="sr-only" aria-live="polite">
      {flipped ? t('Пара {n}: {giver} дарит {receiver}', { n: index + 1, giver: p.giver.name, receiver: p.receiver.name }) : ''}
    </span>
    </>
  );
}

/** Хоровод: после переворота всех карточек (≥768px, CSS) — аватары по кругу, ленты-стрелки прорисовываются по очереди. */
function Round({ pairs, me, past }: { pairs: Pair[]; me: RevealMe; past: boolean }) {
  const layout = useMemo(() => {
    const key = (x: Pair['giver']) => `${x.name}|${x.avatar}`;
    const next = new Map(pairs.map((p) => [key(p.giver), key(p.receiver)]));
    const info = new Map<string, Pair['giver']>();
    for (const p of pairs) {
      info.set(key(p.giver), p.giver);
      info.set(key(p.receiver), p.receiver);
    }
    // порядок обхода по цепочкам, чтобы стрелки шли между соседями
    const order: string[] = [];
    const seen = new Set<string>();
    for (const start of info.keys()) {
      let k: string | undefined = start;
      while (k && !seen.has(k)) {
        seen.add(k);
        order.push(k);
        k = next.get(k);
      }
    }
    const pos = new Map(
      order.map((k, i) => {
        const a = (i / order.length) * Math.PI * 2 - Math.PI / 2;
        return [k, { x: 50 + 36 * Math.cos(a), y: 50 + 36 * Math.sin(a) }] as const;
      }),
    );
    const arrows = pairs.flatMap((p) => {
      const a = pos.get(key(p.giver));
      const b = pos.get(key(p.receiver));
      if (!a || !b) return [];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const gap = 9; // отступ от аватара (в % контейнера)
      const x1 = a.x + ux * gap, y1 = a.y + uy * gap, x2 = b.x - ux * gap, y2 = b.y - uy * gap;
      const h = 2.6;
      const c1 = [x2 - ux * h - uy * h * 0.7, y2 - uy * h + ux * h * 0.7];
      const c2 = [x2 - ux * h + uy * h * 0.7, y2 - uy * h - ux * h * 0.7];
      return [`M${x1} ${y1} L${x2} ${y2} M${c1[0]} ${c1[1]} L${x2} ${y2} L${c2[0]} ${c2[1]}`];
    });
    return { order, info, pos, arrows };
  }, [pairs]);
  if (pairs.length < 2 || layout.order.length > 12) return null;
  return (
    <section className="rv-round" aria-label={past ? t('Хоровод: кто кому дарил') : t('Хоровод: кто кому дарит')}>
      <div className="rv-round-box">
        <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
          {layout.arrows.map((d, i) => (
            <path key={i} d={d} pathLength={1} style={{ ['--k' as string]: i }} />
          ))}
        </svg>
        {layout.order.map((k) => {
          const who = layout.info.get(k)!;
          const at = layout.pos.get(k)!;
          const mine = me && who.name === me.name && who.avatar === me.avatar;
          return (
            <span key={k} className={`rv-node ${mine ? 'rv-node-me' : ''}`} style={{ left: `${at.x}%`, top: `${at.y}%` }}>
              <Avatar id={who.avatar} size={44} />
              <small>{who.name}</small>
            </span>
          );
        })}
      </div>
    </section>
  );
}

/**
 * play — сыграть церемонию (конверт открывается, пары раскрываются каскадом); иначе сразу открытые карточки.
 * past — день обмена уже наступил: «кто кому дарил»; если организатор раскрыл раньше — «кто кому дарит».
 */
function Revealed({ groupId, groupName, year, play, past }: { groupId: string; groupName: string; year: string; play: boolean; past: boolean }) {
  const q = useReveal(groupId, true);
  const { data: user } = useMe();
  const me: RevealMe = user ? { name: user.name, avatar: user.avatar } : null;
  const [opened, setOpened] = useState<Set<number> | null>(null);
  const [burst, setBurst] = useState(0);
  const [ceremony, setCeremony] = useState(play ? 1 : 0); // >0 — идёт церемония (число — номер повтора)
  // салют за карточками — когда пары уже на экране: сразу, если церемонии нет, или как только развязали бант
  const [unwrapped, setUnwrapped] = useState(!play);
  useSkyMode(unwrapped || ceremony === 0 ? 'fireworks' : null);
  // пары на экране (бант развязан или сразу карточки) — шпаргалка пробной группы засчитает последний шаг
  const pairsShown = !!q.data && (unwrapped || ceremony === 0);
  useEffect(() => {
    if (pairsShown) markRevealUnwrapped(groupId);
  }, [pairsShown, groupId]);
  const total = q.data?.pairs.length ?? 0;

  // первый показ данных: карточки открыты (церемония показывает пары сама)
  useEffect(() => {
    if (q.data && opened === null) setOpened(new Set(q.data.pairs.map((_, i) => i)));
  }, [q.data, opened]);

  const change = (next: Set<number>) => {
    if (next.size > 0) markSeen(groupId);
    if (total > 0 && next.size === total && (opened?.size ?? 0) < total) setBurst((b) => b + 1);
    setOpened(next);
  };

  if (q.isPending || (q.data && opened === null))
    return (
      <div className="rv-wait">
        <div className="rv-seal-art shaking">
          <Illu name="seal-closed" size={160} />
        </div>
        <h2>{t('Открываем конверт…')}</h2>
      </div>
    );
  // фоновый перезапрос упал, а данные есть — экран (и открытая форма с набранным текстом) остаётся
  if (q.isError && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const pairs = q.data.pairs;
  const toMe = pairs.find((p) => p.toMe);
  const story: StoryInput = {
    group: groupName,
    year,
    santa: toMe?.giver ?? null,
    gifted: pairs.find((p) => pairRole(p, me) === 'give')?.receiver ?? null,
    thanks: toMe?.thanks ?? null,
  };
  const storyBtn = story.santa || story.gifted ? <StoryButton story={story} /> : null;
  if (ceremony > 0) {
    const mine = pairs.some((p) => p.toMe);
    return (
      <div className="stack">
        <RevealCeremony
          key={ceremony}
          pairs={pairs}
          me={me}
          thanks={<ThanksForm groupId={groupId} pairs={pairs} />}
          canThank={mine}
          past={past}
          onStart={() => {
            markSeen(groupId);
            setUnwrapped(false); // «показать ещё раз» — снова ночь над закрытой коробкой
          }}
          onUnwrap={() => setUnwrapped(true)}
          onThankClick={() => document.getElementById('rv-thanks')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
        />
        {storyBtn}
        <div className="rv-actions">
          <button className="rv-replay" onClick={() => setCeremony(0)}>
            {t('Показать карточками и хороводом')}
          </button>
          <Link className="rv-replay" to={`/party/${groupId}`}>
            {t('Режим вечеринки')}
          </Link>
        </div>
      </div>
    );
  }
  const open = opened ?? new Set<number>();
  const allOpen = total > 0 && open.size === total;
  const mineIdx = pairs.findIndex((p) => p.toMe);
  const showThanks = allOpen || (mineIdx >= 0 && open.has(mineIdx));

  return (
    <div className="stack">
      <Confetti burst={burst} />
      <section className="reveal-head rv-head">
        <h2>{past ? t('Вот кто кому дарил') : t('Вот кто кому дарит')}</h2>
        {total > 0 && (
          <p className="rv-progress" aria-live="polite">
            {allOpen ? t('Все пары открыты') : t('Нажмите на карточку, чтобы узнать. Открыто {size} из {total}', { size: open.size, total })}
          </p>
        )}
        <div className="rv-actions">
          {total > 0 && !allOpen && (
            <button className="btn btn-ghost btn-sm" onClick={() => change(new Set(pairs.map((_, i) => i)))}>
              {t('Открыть все')}
            </button>
          )}
          <button className="rv-replay" onClick={() => setCeremony((n) => n + 1)}>
            {t('Показать раскрытие ещё раз')}
          </button>
          <Link className="rv-replay" to={`/party/${groupId}`}>
            {t('Режим вечеринки')}
          </Link>
        </div>
      </section>
      {total === 0 ? (
        <div className="card center-text">
          <p>{t('В этой группе нет пар для показа.')}</p>
        </div>
      ) : (
        <div className="rv-grid">
          {pairs.map((p, i) => (
            <FlipCard
              key={i}
              index={i}
              p={p}
              role={pairRole(p, me)}
              flipped={open.has(i)}
              onFlip={() => {
                const n = new Set(open);
                if (n.has(i)) n.delete(i);
                else {
                  n.add(i);
                  chime(i);
                }
                change(n);
              }}
            />
          ))}
        </div>
      )}
      {allOpen && <Round pairs={pairs} me={me} past={past} />}
      {showThanks && <ThanksForm groupId={groupId} pairs={pairs} />}
      {storyBtn}
    </div>
  );
}

export function RevealTab({ detail }: { detail: GroupDetail }) {
  const id = detail.group.id;
  const qc = useQueryClient();
  const [fast, setFast] = useState(false);
  const st = useRevealStatus(id, true, fast);
  const { refetch } = st;

  // Серверные часы: смещение берём в момент ответа, дальше тикаем таймером клиента.
  const offset = useRef(0);
  useEffect(() => {
    if (st.data) offset.current = Date.parse(st.data.serverNow) - st.dataUpdatedAt;
  }, [st.data, st.dataUpdatedAt]);
  const revealed = !!st.data?.revealed;
  // фон экрана раскрытия — ночь; салют включает Revealed, когда пары открыты
  useSkyMode('night');
  const [now, setNow] = useState(() => Date.now());
  // часы нужны только для отсчёта: после раскрытия не перерисовываем всю цепочку 4 раза в секунду
  useEffect(() => {
    if (revealed) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [revealed]);

  const target = st.data ? Date.parse(st.data.revealAt) : 0;
  const seconds = st.data ? Math.max(0, Math.ceil((target - (now + offset.current)) / 1000)) : 0;
  const due = !!st.data && !revealed && seconds <= 0;

  // время вышло, а сервер ещё не подтвердил — спрашиваем чаще
  useEffect(() => setFast(due), [due]);
  // за 2 секунды до срока поправить дрейф часов
  useEffect(() => {
    if (st.data && !revealed && seconds === 2) void refetch();
  }, [seconds, st.data, revealed, refetch]);

  // раскрытие подтвердилось — обновить группу: статус, вкладки, списки
  useEffect(() => {
    if (revealed && detail.group.status !== 'revealed') {
      void qc.invalidateQueries({ queryKey: ['group', id] });
      void qc.invalidateQueries({ queryKey: ['groups'] });
    }
  }, [revealed, detail.group.status, id, qc]);

  // церемонию играем, если видели отсчёт в этой вкладке или ещё ни разу не показывали; иначе — готовая цепочка
  const sawWaiting = useRef(false);
  if (st.data && !revealed) sawWaiting.current = true;
  const decided = useRef<boolean | null>(null);
  if (revealed && decided.current === null) decided.current = sawWaiting.current || !wasSeen(id);

  if (!revealed) {
    if (st.isPending) return <Spinner label={t('Считаем время…')} />;
    if (st.isError && !st.data) return <ErrorBox error={st.error} onRetry={() => void refetch()} />;
    return <Waiting detail={detail} seconds={seconds} shaking={due} />;
  }
  return (
    <Revealed
      groupId={id}
      groupName={detail.group.name}
      year={detail.group.exchangeDate.slice(0, 4)}
      play={!!decided.current}
      past={daysUntil(detail.group.exchangeDate, detail.group.tz) <= 0}
    />
  );
}
