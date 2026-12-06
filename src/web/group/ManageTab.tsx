import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { DrawCheck, ExclusionsBody, GroupDetail, Member, Progress } from '../../shared/api';
import { api, ApiError } from '../lib/api';
import { useAct, useExclusions, useProgress } from '../lib/hooks';
import { dateInput, dateRu, dateTimeRu, isoToDateTime, localInputToIso, plural } from '../lib/format';
import { DatePicker, TimePicker } from '../components/DatePicker';
import { RevealTimeField, revealIso, sameReveal, type RevealTimeState } from '../components/RevealTimeField';
import { Avatar } from '../components/Avatar';
import { Ring, Spinner, Switch } from '../components/Ui';
import { Icon } from '../components/Icon';
import { ConfirmSheet, Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { startDrawShuffle } from '../components/DrawShuffle';
import { ANON_README_URL, serverReplyPreview } from '../lib/anonProof';

import { t } from '../i18n';
import { tr } from '../i18n/rich';
type Blockers = { userId: string; name: string }[];

const keyOf = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function dedupe(pairs: [string, string][]) {
  const seen = new Set<string>();
  const out: [string, string][] = [];
  for (const [a, b] of pairs) {
    if (a === b) continue;
    const k = keyOf(a, b);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([a, b]);
  }
  return out;
}

// ---------- прогресс ----------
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
            stroke="#305a4f"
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

function ProgressBlock({ id, remind, bots = 0 }: { id: string; remind?: ReactNode; bots?: number }) {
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
          <ProgressGarland total={p.total} bought={p.bought} received={p.received} />
          <ul className="progress-legend">
            <li>
              <i className="dot dot-bought" /> {t('купили')}
            </li>
            <li>
              <i className="dot dot-received" /> {t('получили')}
            </li>
          </ul>
          <div className="progress-rings">
            <Ring value={p.bought} total={p.total} label={t('купили')} color="#b3263f" />
            <Ring value={p.received} total={p.total} label={t('получили')} color="#2f8f5b" />
          </div>
          {remind}
        </div>
      )}
    </section>
  );
}

// ---------- исключения ----------
function Exclusions({ detail }: { detail: GroupDetail }) {
  const id = detail.group.id;
  const members = detail.members.filter((m) => !m.gone);
  const byId = new Map(detail.members.map((m) => [m.userId, m]));
  const q = useExclusions(id, true);
  const [mode, setMode] = useState<null | 'pair' | 'family'>(null);
  const [pairSel, setPairSel] = useState<[string, string]>(['', '']);
  const [famSel, setFamSel] = useState<string[]>([]);

  const put = useAct((pairs: [string, string][]) => api<ExclusionsBody>(`/groups/${id}/exclusions`, { method: 'PUT', body: { pairs } }), {
    onSuccess: (r) => {
      setMode(null);
      setPairSel(['', '']);
      setFamSel([]);
      // сбрасываем старый результат проверки
      window.dispatchEvent(new CustomEvent('santa:exclusions-changed'));
      q.refetch();
      void r;
    },
  });

  const current = (q.data?.pairs ?? []).filter(([a, b]) => byId.has(a) && byId.has(b));
  const add = (extra: [string, string][]) => put.mutate(dedupe([...(q.data?.pairs ?? []), ...extra]));
  const remove = (a: string, b: string) => put.mutate((q.data?.pairs ?? []).filter(([x, y]) => keyOf(x, y) !== keyOf(a, b)));

  const familyPairs = (ids: string[]) => {
    const out: [string, string][] = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.push([ids[i], ids[j]]);
    return out;
  };

  return (
    <section className="card stack-sm">
      <h2>{t('Кто кому не дарит')}</h2>
      <p className="muted">{t('Например, пары и семьи. Эти люди не вытянут друг друга.')}</p>
      {q.isPending ? (
        <Spinner />
      ) : current.length === 0 ? (
        <p className="notice notice-info">{t('Исключений нет — жеребьёвка пройдёт среди всех.')}</p>
      ) : (
        <ul className="pairs">
          {current.map(([a, b]) => (
            <li key={keyOf(a, b)}>
              <span className="pair-who">
                <Avatar id={byId.get(a)!.avatar} size={30} /> {byId.get(a)!.name}
              </span>
              <span aria-label={t('не дарят друг другу')}>↔</span>
              <span className="pair-who">
                <Avatar id={byId.get(b)!.avatar} size={30} /> {byId.get(b)!.name}
              </span>
              <button className="icon-btn dark" aria-label={t('Убрать исключение')} onClick={() => remove(a, b)} disabled={put.isPending}>
                <Icon name="x" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row-btns">
        <button className="btn btn-ghost-paper" onClick={() => setMode('pair')} disabled={members.length < 2}>
          {t('Добавить пару')}
        </button>
        <button className="btn btn-ghost-paper" onClick={() => setMode('family')} disabled={members.length < 3}>
          {t('Добавить семью')}
        </button>
      </div>

      <Sheet
        open={mode === 'pair'}
        onClose={() => setMode(null)}
        title={t('Добавить пару')}
        footer={
          <button
            className="btn btn-primary btn-block"
            disabled={!pairSel[0] || !pairSel[1] || pairSel[0] === pairSel[1] || put.isPending}
            onClick={() => add([[pairSel[0], pairSel[1]]])}
          >
            {t('Добавить')}
          </button>
        }
      >
        <div className="stack-sm">
          <p>{t('Выберите двоих, кто не должен дарить друг другу.')}</p>
          {[0, 1].map((i) => (
            <label key={i} className="field">
              <span>{i === 0 ? t('Первый') : t('Второй')}</span>
              <select
                className="input"
                value={pairSel[i]}
                onChange={(e) => {
                  const n: [string, string] = [...pairSel] as [string, string];
                  n[i] = e.target.value;
                  setPairSel(n);
                }}
              >
                <option value="">{t('— выберите —')}</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </Sheet>

      <Sheet
        open={mode === 'family'}
        onClose={() => setMode(null)}
        title={t('Добавить семью')}
        footer={
          <button
            className="btn btn-primary btn-block"
            disabled={famSel.length < 2 || put.isPending}
            onClick={() => add(familyPairs(famSel))}
          >
            {famSel.length >= 2 ? t('Добавить ({length} пар)', { length: familyPairs(famSel).length }) : t('Выберите минимум двоих')}
          </button>
        }
      >
        <div className="stack-sm">
          <p>{t('Отметьте всех членов семьи: никто из них не вытянет другого.')}</p>
          <ul className="check-list">
            {members.map((m: Member) => {
              const on = famSel.includes(m.userId);
              return (
                <li key={m.userId}>
                  <label className={`check-row ${on ? 'on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => setFamSel((s) => (on ? s.filter((x) => x !== m.userId) : [...s, m.userId]))}
                    />
                    <Avatar id={m.avatar} size={36} />
                    <span>{m.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      </Sheet>
    </section>
  );
}

// ---------- проверка и жеребьёвка ----------
/** Запуск жеребьёвки с подтверждением. Используется и в «Управлении», и на вкладке «Участники». */
export function useDrawAction(detail: GroupDetail, onFail: (e: unknown) => void) {
  const id = detail.group.id;
  const toast = useToast();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const n = detail.members.filter((m) => !m.gone).length;
  // при открытии подтверждения — сухой прогон: предупреждение organizer_hint должно дойти до того, кто жмёт кнопку
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!confirm) return;
    let alive = true;
    api<DrawCheck>(`/groups/${id}/draw/check`, { method: 'POST' })
      .then((r) => alive && setHint(r.ok && r.warning === 'organizer_hint'))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [confirm, id]);
  const draw = useAct(() => api<GroupDetail>(`/groups/${id}/draw`, { method: 'POST' }), {
    invalidate: [['group', id], ['groups']],
    silent: true,
    errors: { already_drawn: t('Жеребьёвка уже прошла') },
    onSuccess: () => {
      setConfirm(false);
      // тасовка конвертов поверх экрана, тост — после неё (слой живёт в оболочке и переживает перерисовку вкладки)
      startDrawShuffle(
        detail.members.filter((m) => !m.gone).map((m) => m.avatar),
        () => {
          // после тасовки сразу к снежному шару: следующий шаг всегда «узнать, кому дарю»
          toast(t('Пары готовы — встряхните шар'));
          nav(`/g/${id}/give`);
        },
      );
    },
    onError: (e) => {
      setConfirm(false);
      onFail(e);
    },
  });
  const sheet = (
    <ConfirmSheet open={confirm} onClose={() => setConfirm(false)} title={t('Провести жеребьёвку?')} confirmLabel={t('Провести')} busy={draw.isPending} onConfirm={() => draw.mutate()}>
      <p>{t('Пары определятся прямо сейчас. После жеребьёвки в группу уже не вступить; отменить её можно до раскрытия во вкладке «Управление», но тогда все пары и чаты удалятся.')}</p>
      {n === 3 && <p className="notice notice-warn">{t('В группе из 3 человек пары легко вычислить — лучше 4 и больше.')}</p>}
      {hint && n > 3 && (
        <p className="notice notice-warn">
          {t('С такими исключениями вы, зная своего получателя, сможете догадаться о части чужих пар. Чтобы сохранить тайну, позовите ещё людей или уберите часть исключений.')}
        </p>
      )}
      {detail.members.some((m) => m.isBot && !m.gone) && (
        <p className="notice notice-warn">
          {t('В группе есть боты ({n}). Они участвуют наравне со всеми: кому-то из людей Сантой может выпасть бот, а кто-то будет дарить боту. Для настоящего обмена подарками уберите ботов во вкладке «Участники».', { n: detail.members.filter((m) => m.isBot && !m.gone).length })}
        </p>
      )}
    </ConfirmSheet>
  );
  return { confirm, setConfirm, draw, sheet };
}

function DrawBlock({ detail }: { detail: GroupDetail }) {
  const id = detail.group.id;
  const toast = useToast();
  const [res, setRes] = useState<DrawCheck | null>(null);
  const [failBlockers, setFailBlockers] = useState<Blockers | null>(null);
  const n = detail.members.filter((m) => !m.gone).length;

  useEffect(() => {
    const reset = () => {
      setRes(null);
      setFailBlockers(null);
    };
    window.addEventListener('santa:exclusions-changed', reset);
    return () => window.removeEventListener('santa:exclusions-changed', reset);
  }, []);
  useEffect(() => {
    setRes(null);
  }, [n]);

  const check = useAct(() => api<DrawCheck>(`/groups/${id}/draw/check`, { method: 'POST' }), {
    onSuccess: (r) => {
      setRes(r);
      setFailBlockers(null);
    },
  });
  const action = useDrawAction(detail, (e) => {
    if (e instanceof ApiError && e.code === 'draw_impossible') {
      const b = (e.details as { blockers?: Blockers } | undefined)?.blockers;
      setFailBlockers(b ?? []);
      setRes(null);
    } else if (e instanceof ApiError && e.code === 'too_few_members') {
      setRes({ ok: false, reason: 'too_few', blockers: [] });
    } else {
      toast(e instanceof ApiError ? e.message : t('Не получилось'), 'error');
    }
  });

  return (
    <section className="card stack-sm">
      <h2>{t('Жеребьёвка')}</h2>
      <p className="muted">
        {t('Каждый подарит одному и получит от одного. Результат увидит только сам даритель — даже вы не узнаете чужие пары.')}
      </p>

      {res?.ok && !res.warning && <p className="notice notice-ok">{t('Всё в порядке: жеребьёвка возможна.')}</p>}
      {res?.ok && res.warning === 'small_group' && (
        <p className="notice notice-warn">
          <strong>{t('Жеребьёвка возможна, но…')}</strong> {t('в группе из 3 пары легко вычислить, лучше 4+.')}
        </p>
      )}
      {res?.ok && res.warning === 'organizer_hint' && (
        <p className="notice notice-warn">
          <strong>{t('Жеребьёвка возможна, но…')}</strong> {t('с такими исключениями и таким числом людей вы, зная своего получателя, сможете догадаться о части чужих пар. Чтобы сохранить тайну, позовите ещё людей или уберите часть исключений.')}
        </p>
      )}
      {res && !res.ok && (
        <div className="notice notice-no" role="alert">
          {res.reason === 'too_few' ? (
            <strong>{t('Нужно минимум 3 участника.')}</strong>
          ) : (
            <>
              <strong>
                {res.reason === 'too_constrained'
                  ? t('Исключений так много, что пары почти предопределены — по ним можно было бы вычислить, кто кому дарит.')
                  : t('С такими исключениями жеребьёвка невозможна.')}
              </strong>
              {res.blockers.length > 0 && (
                <p>
                  {t('Не хватает вариантов для:')} <b>{res.blockers.map((b) => b.name).join(', ')}</b>. {t('Уберите часть исключений или позовите ещё людей.')}
                </p>
              )}
            </>
          )}
        </div>
      )}
      {failBlockers && (
        <div className="notice notice-no" role="alert">
          <strong>{t('Жеребьёвка невозможна.')}</strong>
          {failBlockers.length > 0 && <p>{t('Не хватает вариантов для:')} <b>{failBlockers.map((b) => b.name).join(', ')}</b>.</p>}
        </div>
      )}

      <div className="row-btns">
        <button className="btn btn-ghost-paper" onClick={() => check.mutate()} disabled={check.isPending} title={t('Проверить, что пары с учётом исключений возможны, — без запуска жеребьёвки')}>
          {check.isPending ? t('Проверяем…') : t('Проверить без запуска')}
        </button>
        <button className="btn btn-primary" onClick={() => action.setConfirm(true)} disabled={n < 3}>
          {t('Провести жеребьёвку')}
        </button>
      </div>
      {n < 3 && <small className="muted">{t('Осталось: минимум 3 участника — позовите ещё {n}.', { n: 3 - n })}</small>}
      {action.sheet}
    </section>
  );
}

// ---------- редактирование ----------
function EditGroup({ detail, open, onClose }: { detail: GroupDetail; open: boolean; onClose: () => void }) {
  const g = detail.group;
  const drawn = g.status !== 'open';
  const [name, setName] = useState(g.name);
  const [budget, setBudget] = useState(String(g.budget));
  const [drawDate, setDrawDate] = useState(isoToDateTime(g.drawAt).date);
  const [drawTime, setDrawTime] = useState(isoToDateTime(g.drawAt).time);
  const [exchangeDate, setExchangeDate] = useState(g.exchangeDate);
  const [autoDraw, setAutoDraw] = useState(g.autoDraw);
  const initReveal = (): RevealTimeState => ({ custom: g.revealAtCustom, ...(({ date, time }) => ({ date, time }))(isoToDateTime(g.revealAt)) });
  const [reveal, setReveal] = useState<RevealTimeState>(initReveal);
  useEffect(() => {
    if (open) {
      setName(g.name);
      setBudget(String(g.budget));
      setDrawDate(isoToDateTime(g.drawAt).date);
      setDrawTime(isoToDateTime(g.drawAt).time);
      setExchangeDate(g.exchangeDate);
      setAutoDraw(g.autoDraw);
      setReveal(initReveal());
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAct(
    () =>
      api(`/groups/${g.id}`, {
        method: 'PATCH',
        // После жеребьёвки сервер разрешает менять только дату вручения.
        body: {
          ...(drawn ? { exchangeDate } : { name: name.trim(), budget: Number(budget) || 0, exchangeDate, drawAt: localInputToIso(`${drawDate}T${drawTime}`), autoDraw }),
          // время раскрытия шлём, только если его меняли (null — вернуть «12:00 дня вручения»)
          ...(sameReveal(reveal, initReveal()) ? {} : { revealAt: revealIso(reveal) }),
        },
      }),
    { invalidate: [['group', g.id], ['groups']], onSuccess: onClose },
  );
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Параметры группы')}
      footer={
        <button className="btn btn-primary btn-block" disabled={!name.trim() || !exchangeDate || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? t('Сохраняем…') : t('Сохранить')}
        </button>
      }
    >
      <div className="stack-sm">
        <label className="field">
          <span>{t('Название')}</span>
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Бюджет, ₸')}</span>
          <input className="input" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d]/g, ''))} />
        </label>
        <div className="field">
          <span>{t('Дата вручения')}</span>
          <DatePicker value={exchangeDate} onChange={setExchangeDate} min={drawn ? dateInput(new Date()) : drawDate} label={t('Дата вручения')} />
        </div>
        {g.status !== 'revealed' && <RevealTimeField value={reveal} onChange={setReveal} exchangeDate={exchangeDate} minDate={drawn ? dateInput(new Date()) : drawDate} drawLocal={drawn ? undefined : `${drawDate}T${drawTime}`} />}
        {!drawn && (
          <>
            <div className="field">
              <span>{t('Дата жеребьёвки')}</span>
              <DatePicker
                value={drawDate}
                onChange={(v) => {
                  setDrawDate(v);
                  if (exchangeDate < v) setExchangeDate(v);
                }}
                label={t('Дата жеребьёвки')}
              />
            </div>
            <div className="field">
              <span>{t('Время жеребьёвки')}</span>
              <TimePicker value={drawTime} onChange={setDrawTime} label={t('Время жеребьёвки')} minTime={drawDate === dateInput(new Date()) ? new Date().toTimeString().slice(0, 5) : undefined} />
            </div>
            <Switch checked={autoDraw} onChange={setAutoDraw} label={t('Автожеребьёвка')} hint={t('Пройдёт сама в назначенное время')} />
          </>
        )}
      </div>
    </Sheet>
  );
}

export function ManageTab({ detail }: { detail: GroupDetail }) {
  const g = detail.group;
  const nav = useNavigate();
  const toast = useToast();
  const open = g.status === 'open';
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const [undo, setUndo] = useState(false);
  const goneCount = detail.members.filter((m) => m.gone).length;
  const qc = useQueryClient();
  const cancel = useAct(() => api<GroupDetail>(`/groups/${g.id}/draw/cancel`, { method: 'POST' }), {
    invalidate: [['group', g.id], ['groups']],
    onSuccess: () => {
      // получателя больше нет: убираем из кеша, а не перезапрашиваем (перезапрос до обновления группы даёт 404)
      qc.removeQueries({ queryKey: ['recipient', g.id] });
      setUndo(false);
      toast(t('Жеребьёвка отменена — группа снова открыта'));
    },
  });

  const remind = useAct(() => api(`/groups/${g.id}/remind`, { method: 'POST' }), {
    onSuccess: () => toast(t('Напомнили всем')),
    errors: { rate_limited: t('Напоминали совсем недавно — повторить можно через 10 минут') },
  });
  const remove = useAct(() => api(`/groups/${g.id}`, { method: 'DELETE' }), {
    invalidate: [['groups']],
    onSuccess: () => nav('/'),
  });

  return (
    <div className="stack">
      <section className="card stack-sm">
        <div className="card-head">
          <h2>{t('Параметры')}</h2>
          <button className="btn btn-ghost-paper btn-sm" onClick={() => setEdit(true)}>
            <Icon name="edit" size={16} /> {t('Изменить')}
          </button>
        </div>
        <ul className="facts">
          <li>
            <span>{t('Вручение')}</span>
            <strong>{dateRu(g.exchangeDate)}</strong>
          </li>
          <li>
            <span>{t('Раскрытие')}</span>
            <strong>{dateTimeRu(g.revealAt, g.tz)}</strong>
          </li>
          <li>
            <span>{t('Автожеребьёвка')}</span>
            <strong>{g.autoDraw ? t('включена') : t('выключена')}</strong>
          </li>
        </ul>
      </section>

      {open && <Exclusions detail={detail} />}
      {open && <DrawBlock detail={detail} />}

      {!open && (
        <ProgressBlock
          id={g.id}
          bots={detail.members.filter((m) => m.isBot && !m.gone).length}
          remind={
            g.status === 'drawn' ? (
              <div className="progress-remind">
                <button className="btn btn-gold btn-sm" onClick={() => remind.mutate()} disabled={remind.isPending}>
                  <Icon name="bell" size={16} /> {t('Напомнить всем')}
                </button>
                <small>{t('Отправим всем участникам напоминание о дате вручения и подарках.')}</small>
              </div>
            ) : null
          }
        />
      )}

      {g.status === 'drawn' && (
        <section className={`card stack-sm ${goneCount ? 'card-alert' : ''}`}>
          <h2>{t('Провести жеребьёвку заново')}</h2>
          {goneCount > 0 ? (
            <p className="notice notice-warn">
              {goneCount === 1
                ? t('Один участник удалил аккаунт — кто-то остался без Санты. Отмените жеребьёвку и проведите её снова без ушедших.')
                : t('Удалили аккаунт: {goneCount} {unit} — кто-то остался без Санты. Отмените жеребьёвку и проведите её снова без ушедших.', { goneCount, unit: plural(goneCount, 'участник', 'участника', 'участников') })}
            </p>
          ) : (
            <p className="muted">{t('Если кто-то ушёл или нужно добавить человека — отмените жеребьёвку. Группа снова откроется для вступления.')}</p>
          )}
          <button className="btn btn-ghost-paper btn-block" onClick={() => setUndo(true)}>
            {t('Отменить жеребьёвку')}
          </button>
        </section>
      )}

      {open && (
        <div className="danger-zone">
          <button className="btn btn-link-danger" onClick={() => setDel(true)}>
            {t('Удалить группу')}
          </button>
        </div>
      )}
      <EditGroup detail={detail} open={edit} onClose={() => setEdit(false)} />
      <ConfirmSheet
        open={undo}
        onClose={() => setUndo(false)}
        title={t('Отменить жеребьёвку?')}
        confirmLabel={t('Отменить жеребьёвку')}
        danger
        busy={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      >
        <p>{t('Текущие пары, анонимные чаты и отметки «купил» и «получил» удалятся. Ушедшие участники уйдут из группы. Всем придёт уведомление, что будут новые пары.')}</p>
        <p>{t('Вы по-прежнему не узнаете, кто кому дарил.')}</p>
      </ConfirmSheet>
      <ConfirmSheet
        open={del}
        onClose={() => setDel(false)}
        title={t('Удалить группу?')}
        confirmLabel={t('Удалить')}
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
      >
        <p>{t('Группа «{name}» исчезнет у всех участников вместе с вишлистами. Это нельзя отменить.', { name: g.name })}</p>
      </ConfirmSheet>
    </div>
  );
}
