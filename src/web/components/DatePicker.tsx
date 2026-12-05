import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { dateInput, dateLong } from '../lib/format';

import { t } from '../i18n';
// Календарь вместо нативного input type=date: русский, понедельник первым, сегодня выделен,
// прошедшие даты недоступны. Значение наружу — 'YYYY-MM-DD'. Время — отдельный TimePicker ('HH:mm').

const MONTHS = [t('Январь'), t('Февраль'), t('Март'), t('Апрель'), t('Май'), t('Июнь'), t('Июль'), t('Август'), t('Сентябрь'), t('Октябрь'), t('Ноябрь'), t('Декабрь')];
const WEEKDAYS = [t('пн'), t('вт'), t('ср'), t('чт'), t('пт'), t('сб'), t('вс')];
const MONTHS_GEN = [t('января'), t('февраля'), t('марта'), t('апреля'), t('мая'), t('июня'), t('июля'), t('августа'), t('сентября'), t('октября'), t('ноября'), t('декабря')];

const parse = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (iso: string, n: number) => {
  const d = parse(iso);
  d.setDate(d.getDate() + n);
  return dateInput(d);
};
/** Сдвиг даты 'YYYY-MM-DD' на n дней (для быстрых чипов снаружи). */
export const shiftDate = (iso: string, n: number) => addDays(iso, n);
const addMonths = (iso: string, n: number) => {
  const d = parse(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return dateInput(d);
};
const clamp = (v: string, min?: string) => (min && v < min ? min : v);

export type Chip = { label: string; value: string };

/** Новогодние чипы: «Канун НГ» (31.12) и «1 января» — ближайшие к дате `from`. */
export function newYearChips(from: string): Chip[] {
  const y = parse(from).getFullYear();
  const ny = `${y}-12-31` >= from ? y : y + 1;
  return [
    { label: t('Канун НГ'), value: `${ny}-12-31` },
    { label: t('1 января'), value: `${ny + 1}-01-01` },
  ];
}

function defaultChips(today: string): Chip[] {
  return [{ label: t('Завтра'), value: addDays(today, 1) }, { label: t('Через неделю'), value: addDays(today, 7) }, ...newYearChips(today)];
}

export function DatePicker({
  value,
  onChange,
  min,
  label,
  chips,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  /** раньше этой даты ('YYYY-MM-DD') выбрать нельзя; по умолчанию — сегодня */
  min?: string;
  /** подпись для скринридера, например «Дата вручения» */
  label: string;
  chips?: Chip[];
  id?: string;
}) {
  const today = dateInput(new Date());
  const lo = min && min > today ? min : today;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const uid = useId();
  const quick = (chips ?? defaultChips(today)).filter((c) => c.value >= lo);
  return (
    <div className="dp">
      <button
        type="button"
        id={id}
        ref={trigger}
        className="input dp-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? uid : undefined}
        aria-label={t('{label}: {value}. Открыть календарь', { label, value: value ? dateLong(value) : t('не выбрана') })}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="calendar" size={18} />
        <span className="dp-value">{value ? dateLong(value) : t('Выберите дату')}</span>
        <Icon name="down" size={18} />
      </button>
      <div className="dp-chips" role="group" aria-label={t('{label}: быстрый выбор', { label })}>
        {quick.map((c) => (
          <button key={c.label} type="button" className={`dp-chip ${value === c.value ? 'sel' : ''}`} aria-pressed={value === c.value} onClick={() => onChange(c.value)}>
            {c.label}
          </button>
        ))}
      </div>
      {open && (
        <Calendar
          uid={uid}
          label={label}
          value={value}
          min={lo}
          today={today}
          anchor={trigger}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
            trigger.current?.focus();
          }}
          onClose={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function Calendar({
  uid,
  label,
  value,
  min,
  today,
  anchor,
  onPick,
  onClose,
}: {
  uid: string;
  label: string;
  value: string;
  min: string;
  today: string;
  anchor: React.RefObject<HTMLButtonElement | null>;
  onPick: (v: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const start = clamp(value || today, min);
  const [focus, setFocus] = useState(start);
  const [bottom, setBottom] = useState(() => window.innerWidth < 640);
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null);

  const place = useCallback(() => {
    const narrow = window.innerWidth < 640;
    setBottom(narrow);
    const a = anchor.current;
    if (narrow || !a) return;
    const r = a.getBoundingClientRect();
    const w = 340;
    const h = ref.current?.offsetHeight ?? 380;
    const below = window.innerHeight - r.bottom;
    const aboveRoom = r.top;
    // не помещается снизу и сверху места больше — открываем над полем
    const above = below < h + 12 && aboveRoom > below;
    const top = above ? Math.max(8, r.top - h - 6) : Math.min(r.bottom + 6, Math.max(8, window.innerHeight - h - 8));
    const left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - w - 8));
    setPos({ top, left, above });
  }, [anchor]);

  useLayoutEffect(() => {
    place();
  }, [place, focus]);

  // Десктоп: если снизу не хватает места, прокручиваем страницу, чтобы календарь открылся вниз
  // и не накрыл заголовок формы (вверх — только когда прокрутить нельзя).
  useEffect(() => {
    const a = anchor.current;
    if (window.innerWidth < 640 || !a) return;
    const r = a.getBoundingClientRect();
    const h = ref.current?.offsetHeight ?? 380;
    const need = r.bottom + 6 + h + 8 - window.innerHeight;
    if (need > 0 && r.top - need >= 96) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollBy({ top: need, behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [anchor]);
  useEffect(() => {
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [place]);

  useEffect(() => {
    if (!bottom) return;
    const had = document.body.classList.contains('no-scroll');
    document.body.classList.add('no-scroll');
    return () => {
      if (!had) document.body.classList.remove('no-scroll');
    };
  }, [bottom]);

  // фокус на выбранный день при открытии и после перехода по клавиатуре
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button[data-day][tabindex="0"]')?.focus({ preventScroll: true });
  }, [focus, bottom, pos === null]);

  // клик вне календаря закрывает его
  useEffect(() => {
    if (bottom) return;
    const h = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [bottom, anchor, onClose]);

  const fd = parse(focus);
  const y = fd.getFullYear();
  const m = fd.getMonth();
  const days = useMemo(() => {
    const first = new Date(y, m, 1);
    const lead = (first.getDay() + 6) % 7; // понедельник первым
    const cells: string[] = [];
    const total = Math.ceil((lead + new Date(y, m + 1, 0).getDate()) / 7) * 7;
    for (let i = 0; i < total; i++) cells.push(dateInput(new Date(y, m, 1 - lead + i)));
    return cells;
  }, [y, m]);

  const go = (v: string) => setFocus(clamp(v, min));
  const canPrev = dateInput(new Date(y, m, 0)) >= min;

  const onKey = (e: KeyboardEvent) => {
    // не даём внешней шторке (Sheet) поймать Esc/Tab раньше нас
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'Tab' && ref.current) {
      e.stopPropagation();
      const f = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"])')];
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (!(e.target as HTMLElement).dataset.day) return;
    const map: Record<string, string> = {
      ArrowLeft: addDays(focus, -1),
      ArrowRight: addDays(focus, 1),
      ArrowUp: addDays(focus, -7),
      ArrowDown: addDays(focus, 7),
      PageUp: addMonths(focus, -1),
      PageDown: addMonths(focus, 1),
      Home: addDays(focus, -((fd.getDay() + 6) % 7)),
      End: addDays(focus, 6 - ((fd.getDay() + 6) % 7)),
    };
    if (map[e.key]) {
      e.preventDefault();
      e.stopPropagation();
      go(map[e.key]);
    }
  };

  const body = (
    <div
      ref={ref}
      id={uid}
      role="dialog"
      aria-modal={bottom}
      aria-label={t('{label}: выбор даты', { label })}
      className={`dp-pop ${bottom ? 'dp-bottom' : ''} ${pos?.above ? 'above' : ''}`}
      style={bottom || !pos ? undefined : { top: pos.top, left: pos.left, visibility: 'visible' }}
      onKeyDown={onKey}
    >
      {bottom && <div className="sheet-grip" aria-hidden="true" />}
      <div className="dp-head">
        <button type="button" className="dp-nav" aria-label={t('Предыдущий месяц')} disabled={!canPrev} onClick={() => go(addMonths(focus, -1))}>
          <Icon name="back" size={18} />
        </button>
        <strong aria-live="polite">
          {MONTHS[m]} {y}
        </strong>
        <button type="button" className="dp-nav" aria-label={t('Следующий месяц')} onClick={() => go(addMonths(focus, 1))}>
          <Icon name="back" size={18} />
        </button>
      </div>
      <div className="dp-grid" role="grid" aria-label={`${MONTHS[m]} ${y}`}>
        {WEEKDAYS.map((w) => (
          <span key={w} className="dp-wd" aria-hidden="true">
            {w}
          </span>
        ))}
        {days.map((d) => {
          const dd = parse(d);
          const out = dd.getMonth() !== m;
          const off = d < min;
          const sel = d === value;
          const wd = dd.getDay();
          const md = d.slice(5);
          const ny = md === '12-31' ? t('канун Нового года') : md === '01-01' ? t('Новый год') : '';
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              data-day={d}
              tabIndex={d === focus ? 0 : -1}
              disabled={off}
              aria-selected={sel}
              aria-current={d === today ? 'date' : undefined}
              aria-label={`${dd.getDate()} ${MONTHS_GEN[dd.getMonth()]} ${dd.getFullYear()}${d === today ? `, ${t('сегодня')}` : ''}${ny ? `, ${ny}` : ''}`}
              className={`dp-day ${out ? 'out' : ''} ${sel ? 'sel' : ''} ${d === today ? 'today' : ''} ${wd === 0 || wd === 6 ? 'we' : ''} ${ny ? 'ny' : ''}`}
              onClick={() => onPick(d)}
            >
              {dd.getDate()}
            </button>
          );
        })}
      </div>
      <div className="dp-foot">
        <button type="button" className="btn btn-ghost-paper btn-sm" onClick={onClose}>
          {t('Закрыть')}
        </button>
      </div>
    </div>
  );

  if (bottom)
    return createPortal(
      <div className="dp-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        {body}
      </div>,
      document.body,
    );
  return createPortal(body, document.body);
}

const PRESETS = ['09:00', '12:00', '18:00', '20:00'];

/** Время чипами; «Другое…» открывает поле времени. Значение 'HH:mm'. */
export function TimePicker({
  value,
  onChange,
  minTime,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  /** для сегодняшней даты: более раннее время недоступно */
  minTime?: string;
  label: string;
}) {
  const ok = (t: string) => !minTime || t >= minTime;
  const [other, setOther] = useState(false);
  const custom = other || (!!value && !PRESETS.includes(value));
  return (
    <div className="dp-time" role="group" aria-label={label}>
      <div className="dp-chips">
        {PRESETS.map((t) => (
          <button
            key={t}
            type="button"
            disabled={!ok(t)}
            className={`dp-chip ${!custom && value === t ? 'sel' : ''}`}
            aria-pressed={!custom && value === t}
            onClick={() => {
              setOther(false);
              onChange(t);
            }}
          >
            {t}
          </button>
        ))}
        <button type="button" className={`dp-chip ${custom ? 'sel' : ''}`} aria-pressed={custom} aria-expanded={custom} onClick={() => setOther(true)}>
          {t('Другое…')}
        </button>
      </div>
      {custom && (
        <input
          type="time"
          className="input dp-time-input"
          aria-label={t('{label}: своё время', { label })}
          value={value}
          min={minTime}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            onChange(minTime && v < minTime ? minTime : v);
          }}
        />
      )}
    </div>
  );
}
