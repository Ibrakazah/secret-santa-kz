import { useState } from 'react';
import { useTitle } from '../lib/title';
import { Link, useNavigate } from 'react-router-dom';
import type { GroupDetail } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { dateInput, localInputToIso } from '../lib/format';
import { Switch } from '../components/Ui';
import { DatePicker, TimePicker } from '../components/DatePicker';
import { Icon } from '../components/Icon';

const BUDGETS = [5000, 10000, 15000, 20000];
const nf = new Intl.NumberFormat('ru-RU');

export function NewGroupPage() {
  useTitle('Новая группа');
  const nav = useNavigate();
  const now = new Date();
  const todayStr = dateInput(now);
  const tomorrow = dateInput(new Date(now.getTime() + 24 * 3600 * 1000));
  const inWeek = dateInput(new Date(now.getTime() + 7 * 24 * 3600 * 1000));

  const [name, setName] = useState('');
  const [budget, setBudget] = useState('10000');
  const [drawDate, setDrawDate] = useState(tomorrow);
  const [drawTime, setDrawTime] = useState('20:00');
  const [exchangeDate, setExchangeDate] = useState(inWeek);
  const [autoDraw, setAutoDraw] = useState(false);
  const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const drawAt = `${drawDate}T${drawTime}`;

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
          budget: Math.max(0, Math.round(Number(budget.replace(/\s/g, '')) || 0)),
          currency: 'KZT',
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
          <span id="budget-label">Бюджет подарка</span>
          <div className="dp-chips" role="group" aria-labelledby="budget-label">
            {BUDGETS.map((b) => (
              <button key={b} type="button" className={`dp-chip ${budget === String(b) ? 'sel' : ''}`} aria-pressed={budget === String(b)} onClick={() => setBudget(String(b))}>
                {nf.format(b)} ₸
              </button>
            ))}
          </div>
          <div className="budget-input">
            <input
              className="input"
              inputMode="numeric"
              value={budget ? nf.format(Number(budget)) : ''}
              onChange={(e) => setBudget(e.target.value.replace(/[^\d]/g, '').slice(0, 9))}
              aria-label="Своя сумма бюджета в тенге"
              placeholder="Своя сумма"
            />
            <span className="budget-cur" aria-hidden="true">₸</span>
          </div>
          <small className="muted">0 или пусто — без ограничения</small>
        </div>

        <div className="field">
          <span>Дата жеребьёвки</span>
          <DatePicker value={drawDate} onChange={pickDrawDate} label="Дата жеребьёвки" />
        </div>
        <div className="field">
          <span>Время жеребьёвки</span>
          <TimePicker value={drawTime} onChange={setDrawTime} label="Время жеребьёвки" minTime={drawDate === todayStr ? nowTime : undefined} />
        </div>
        <div className="field">
          <span>Дата вручения подарков</span>
          <DatePicker value={exchangeDate} onChange={setExchangeDate} min={drawDate} label="Дата вручения подарков" />
        </div>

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
