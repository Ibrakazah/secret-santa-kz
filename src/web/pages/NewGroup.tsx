import { useMemo, useState } from 'react';
import { useTitle } from '../lib/title';
import { Link, useNavigate } from 'react-router-dom';
import type { GroupDetail } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useMe } from '../lib/hooks';
import { amountInput, dateInput, dateRu, localInputToIso, plural } from '../lib/format';
import { Switch } from '../components/Ui';
import { DatePicker, TimePicker, newYearChips, shiftDate } from '../components/DatePicker';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { RevealTimeField, defaultRevealState, revealIso } from '../components/RevealTimeField';

import { locale, t } from '../i18n';
const BUDGETS = [5000, 10000, 15000, 20000];
const nf = new Intl.NumberFormat(locale());
const nbsp = (n: number) => `${nf.format(n).replace(/\s/g, '\u00a0')}\u00a0₸`;
type BudgetMode = 'preset' | 'custom' | 'none';

const dayDiff = (a: string, b: string) => Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86400000);

export function NewGroupPage() {
  useTitle(t('Новая группа'));
  const nav = useNavigate();
  const now = new Date();
  const todayStr = dateInput(now);
  const tomorrow = dateInput(new Date(now.getTime() + 24 * 3600 * 1000));
  const inWeek = dateInput(new Date(now.getTime() + 7 * 24 * 3600 * 1000));

  const [name, setName] = useState('');
  const { data: me } = useMe();
  const [budget, setBudget] = useState('10000');
  const [mode, setMode] = useState<BudgetMode>('preset');
  const [drawDate, setDrawDate] = useState(tomorrow);
  const [drawTime, setDrawTime] = useState('20:00');
  const [exchangeDate, setExchangeDate] = useState(inWeek);
  const [autoDraw, setAutoDraw] = useState(false);
  const [reveal, setReveal] = useState(defaultRevealState);
  const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const drawAt = `${drawDate}T${drawTime}`;

  const revealBad = reveal.custom && `${reveal.date}T${reveal.time}` < drawAt;

  // дата вручения — не раньше жеребьёвки
  const pickDrawDate = (v: string) => {
    setDrawDate(v);
    if (exchangeDate < v) setExchangeDate(v);
  };

  const create = useAct(
    () =>
      api<GroupDetail>('/groups', {
        body: {
          name: name.trim(),
          budget: Math.max(0, Math.round(Number(mode === 'none' ? 0 : budget) || 0)),
          currency: 'KZT',
          drawAt: localInputToIso(drawAt),
          exchangeDate,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Almaty',
          autoDraw,
          revealAt: revealIso(reveal),
        },
      }),
    { invalidate: [['groups']], onSuccess: (g) => nav(`/g/${g.group.id}`) },
  );

  const budgetNum = mode === 'none' ? 0 : Math.max(0, Math.round(Number(budget) || 0));
  const exchangeNote = useMemo(() => {
    const n = dayDiff(drawDate, exchangeDate);
    if (n <= 0) return t('в день жеребьёвки');
    return t('через {n} {unit} после жеребьёвки', { n, unit: plural(n, 'день', 'дня', 'дней') });
  }, [drawDate, exchangeDate]);
  const exchangeChips = useMemo(
    () => [{ label: t('Через 3 дня'), value: shiftDate(drawDate, 3) }, { label: t('Через неделю'), value: shiftDate(drawDate, 7) }, ...newYearChips(drawDate)],
    [drawDate],
  );
  const missing = [!name.trim() && t('название'), revealBad && t('время раскрытия')].filter(Boolean) as string[];
  const drawLabel = `${dateRu(drawDate, false)}, ${drawTime}`;

  return (
    <div className="stack np">
      <Link to="/" className="back-link">
        <Icon name="back" size={18} /> {t('Мои группы')}
      </Link>
      <h1>{t('Новая группа')}</h1>
      <form
        className="card postcard np-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!missing.length) create.mutate();
        }}
      >
        <section className="np-sec" aria-labelledby="np-s-group">
          <h2 className="np-sec-title" id="np-s-group">{t('Группа')}</h2>
          <label className="field">
            <span>{t('Название')}</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t('Офис 2026')} required autoComplete="off" />
          </label>
        </section>

        <section className="np-sec" aria-labelledby="np-s-budget">
          <h2 className="np-sec-title" id="np-s-budget">{t('Бюджет')}</h2>
          <div className="field">
            <span id="budget-label">{t('Бюджет подарка')}</span>
            <div className="np-budget" role="group" aria-labelledby="budget-label">
              {BUDGETS.map((b) => {
                const sel = mode === 'preset' && budget === String(b);
                return (
                  <button
                    key={b}
                    type="button"
                    className={`dp-chip ${sel ? 'sel' : ''}`}
                    aria-pressed={sel}
                    onClick={() => {
                      setMode('preset');
                      setBudget(String(b));
                    }}
                  >
                    {nbsp(b)}
                  </button>
                );
              })}
            </div>
            <div className="np-budget-more">
              <button type="button" className={`dp-chip ${mode === 'custom' ? 'sel' : ''}`} aria-pressed={mode === 'custom'} onClick={() => setMode('custom')}>
                {t('Другая')}
              </button>
              <button type="button" className={`dp-chip ${mode === 'none' ? 'sel' : ''}`} aria-pressed={mode === 'none'} onClick={() => setMode('none')}>
                {t('Без лимита')}
              </button>
            </div>
            {mode === 'custom' && (
              <div className="budget-input">
                <input
                  className="input"
                  inputMode="numeric"
                  value={budget ? nf.format(Number(budget)) : ''}
                  onChange={(e) => setBudget(amountInput(e.target.value, budget).slice(0, 9))}
                  aria-label={t('Своя сумма бюджета в тенге')}
                  placeholder={t('Своя сумма')}
                  autoFocus
                />
                <span className="budget-cur" aria-hidden="true">₸</span>
              </div>
            )}
            {mode === 'custom' && budgetNum === 0 && <small className="muted">{t('Пусто или 0 — без лимита бюджета')}</small>}
          </div>
        </section>

        <section className="np-sec" aria-labelledby="np-s-dates">
          <h2 className="np-sec-title" id="np-s-dates">{t('Сроки')}</h2>
          <div className="field">
            <span>{t('Жеребьёвка')}</span>
            <DatePicker value={drawDate} onChange={pickDrawDate} label={t('Дата жеребьёвки')} />
            <TimePicker value={drawTime} onChange={setDrawTime} label={t('Время жеребьёвки')} minTime={drawDate === todayStr ? nowTime : undefined} />
          </div>
          <div className="field">
            <span>{t('Вручение подарков')}</span>
            <DatePicker value={exchangeDate} onChange={setExchangeDate} min={drawDate} label={t('Дата вручения подарков')} chips={exchangeChips} />
            <small className="np-note">{exchangeNote}</small>
          </div>

          <RevealTimeField value={reveal} onChange={setReveal} exchangeDate={exchangeDate} minDate={drawDate} drawLocal={drawAt} />
          {revealBad && <p className="notice notice-warn">{t('Раскрытие не может быть раньше жеребьёвки. Выберите время позже.')}</p>}

          <Switch
            checked={autoDraw}
            onChange={setAutoDraw}
            label={t('Автожеребьёвка')}
            hint={autoDraw ? t('Жеребьёвка пройдёт сама в назначенное время') : t('Выключена: вы запустите жеребьёвку вручную')}
          />
        </section>

        <div className="np-dock">
          <div className="np-invite" aria-label={t('Предпросмотр приглашения')}>
            <Avatar id={me?.avatar ?? 'santa'} size={40} className="np-invite-ava" />
            <div className="np-invite-text">
              <span className="np-invite-eye">{t('Вас приглашает {organizerName}', { organizerName: me?.name ?? t('организатор') })}</span>
              <strong className={name.trim() ? '' : 'empty'}>{name.trim() || t('Название группы')}</strong>
              <span className="np-invite-meta">
                {budgetNum > 0 ? t('до {sum}', { sum: nbsp(budgetNum) }).replace(' ', '\u00a0') : t('без лимита')} · {t('жеребьёвка {when}', { when: drawLabel })}
              </span>
            </div>
            <span className="np-invite-stamp" aria-hidden="true">
              <Icon name="envelope" size={20} />
            </span>
          </div>
          <button className="btn btn-primary btn-block" disabled={missing.length > 0 || !drawAt || !exchangeDate || create.isPending}>
            {create.isPending ? t('Создаём…') : t('Создать группу')}
          </button>
          {missing.length > 0 && (
            <small className="np-why" aria-live="polite">
              {t('Осталось: {list}', { list: missing.join(', ') })}
            </small>
          )}
        </div>
      </form>
    </div>
  );
}
