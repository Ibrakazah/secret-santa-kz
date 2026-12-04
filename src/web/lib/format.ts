import { convert } from '../../shared/stores';

/** Приложение работает только в тенге. */
export function currencySymbol(_c?: string | null) {
  return '₸';
}

const nf = new Intl.NumberFormat('ru-RU');

/** Сумма в тенге. Если сохранённая сумма в другой валюте (старые данные) — пересчёт с пометкой «≈». */
export function money(amount: number, currency?: string | null) {
  if (currency && currency !== 'KZT') {
    const kzt = convert(amount, currency, 'KZT');
    if (kzt != null) return `≈ ${nf.format(kzt)} ₸`;
  }
  return `${nf.format(amount)} ₸`;
}

export function budgetText(amount: number, currency?: string | null) {
  return amount > 0 ? `до ${money(amount, currency)}` : 'без ограничения бюджета';
}

/** 'YYYY-MM-DD' → «25 декабря 2026» */
export function dateRu(iso: string, withYear = true) {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d)
    .toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      ...(withYear ? { year: 'numeric' } : {}),
    })
    .replace(/\s?г\.$/, '');
}

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

/** 'YYYY-MM-DD' → «5 декабря, пт» (с годом, если он не текущий) */
export function dateLong(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  const yr = y === new Date().getFullYear() ? '' : ` ${y}`;
  return `${d} ${MONTHS_GEN[m - 1]}${yr}, ${WD[dt.getDay()]}`;
}

export function dateTimeRu(iso: string, tz?: string) {
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: tz,
    });
  } catch {
    return iso;
  }
}

export function timeRu(iso: string) {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function relTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ч назад`;
  return new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

/** Сегодняшняя дата в часовом поясе группы, 'YYYY-MM-DD'. */
export function todayIn(tz?: string) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA').format(new Date());
  }
}

export function daysUntil(isoDate: string, tz?: string) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const [ty, tm, td] = todayIn(tz).split('-').map(Number);
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((a - b) / 86400000);
}

export function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Значение для <input type="datetime-local"> из ISO. */
export function isoToLocalInput(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 'YYYY-MM-DDTHH:mm' (локальное время) → ISO со смещением, например 2026-12-20T20:00:00+06:00. */
export function localInputToIso(v: string) {
  const d = new Date(v);
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${v.length === 16 ? v + ':00' : v}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** ISO → 'YYYY-MM-DD' и 'HH:mm' в локальном времени. */
export function isoToDateTime(iso: string): { date: string; time: string } {
  const v = isoToLocalInput(iso);
  return { date: v.slice(0, 10), time: v.slice(11, 16) };
}

export function dateInput(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallthrough */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
