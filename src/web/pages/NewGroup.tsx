import { useState } from 'react';
import { useTitle } from '../lib/title';
import { Link, useNavigate } from 'react-router-dom';
import type { GroupDetail } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { dateInput, localInputToIso } from '../lib/format';
import { Switch } from '../components/Ui';
import { Icon } from '../components/Icon';

const CURRENCIES = [
  ['KZT', '₸'],
  ['RUB', '₽'],
  ['USD', '$'],
  ['EUR', '€'],
] as const;

const pad = (n: number) => String(n).padStart(2, '0');

export function NewGroupPage() {
  useTitle('Новая группа');
  const nav = useNavigate();
  const now = new Date();
  const draw = new Date(now.getTime() + 24 * 3600 * 1000);
  draw.setHours(20, 0, 0, 0);
  const exch = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

  const [name, setName] = useState('');
  const [budget, setBudget] = useState('10000');
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number][0]>('KZT');
  const [drawAt, setDrawAt] = useState(
    `${draw.getFullYear()}-${pad(draw.getMonth() + 1)}-${pad(draw.getDate())}T${pad(draw.getHours())}:${pad(draw.getMinutes())}`,
  );
  const [exchangeDate, setExchangeDate] = useState(dateInput(exch));
  const [autoDraw, setAutoDraw] = useState(false);

  const create = useAct(
    () =>
      api<GroupDetail>('/groups', {
        body: {
          name: name.trim(),
          budget: Math.max(0, Math.round(Number(budget.replace(/\s/g, '')) || 0)),
          currency,
          drawAt: localInputToIso(drawAt),
          exchangeDate,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Almaty',
          autoDraw,
        },
      }),
    { invalidate: [['groups']], onSuccess: (g) => nav(`/g/${g.group.id}`) },
  );

  return (
    <div className="stack">
      <Link to="/" className="back-link">
        <Icon name="back" size={18} /> Мои группы
      </Link>
      <h1>Новая группа</h1>
      <form
        className="card stack-sm postcard"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <label className="field">
          <span>Название</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Офис 2026" required />
        </label>

        <div className="field">
          <span>Бюджет подарка</span>
          <div className="inline-field">
            <input
              className="input"
              inputMode="numeric"
              value={budget}
              onChange={(e) => setBudget(e.target.value.replace(/[^\d]/g, ''))}
              aria-label="Сумма бюджета"
              placeholder="10000"
            />
            <div className="seg" role="radiogroup" aria-label="Валюта">
              {CURRENCIES.map(([c, s]) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={currency === c}
                  aria-label={c}
                  className={currency === c ? 'sel' : ''}
                  onClick={() => setCurrency(c)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <small className="muted">0 — без ограничения</small>
        </div>

        <label className="field">
          <span>Дата и время жеребьёвки</span>
          <input className="input" lang="ru" type="datetime-local" value={drawAt} onChange={(e) => setDrawAt(e.target.value)} required />
        </label>
        <label className="field">
          <span>Дата вручения подарков</span>
          <input className="input" lang="ru" type="date" value={exchangeDate} onChange={(e) => setExchangeDate(e.target.value)} required />
        </label>

        <Switch
          checked={autoDraw}
          onChange={setAutoDraw}
          label="Автожеребьёвка"
          hint={autoDraw ? 'Жеребьёвка пройдёт сама в назначенное время' : 'Выключена: вы запустите жеребьёвку вручную'}
        />

        <button className="btn btn-primary btn-block" disabled={!name.trim() || !drawAt || !exchangeDate || create.isPending}>
          {create.isPending ? 'Создаём…' : 'Создать группу'}
        </button>
      </form>
    </div>
  );
}
