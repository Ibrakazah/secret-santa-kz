// Время по поясу группы: «12:00 в день вручения» в UTC. Общий для сервера (revealAt) и фронта (подписи, предпросмотр).

/** Смещение пояса от UTC в миллисекундах в данный момент (восточнее UTC — плюс). */
export function tzOffsetMs(at: Date, tz: string): number {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at);
  const g = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Момент (UTC), когда на стенных часах пояса `tz` — дата `date` (ГГГГ-ММ-ДД) и время hh:mm. Переход на летнее время учтён. */
export function zonedTimeToUtc(date: string, hour: number, minute: number, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, hour, minute, 0);
  let utc = wall - tzOffsetMs(new Date(wall), tz);
  utc = wall - tzOffsetMs(new Date(utc), tz); // второй заход — если смещение на целевой момент другое (граница перехода)
  return new Date(utc);
}

/** Раскрытие по умолчанию: 12:00 в день вручения по поясу группы. */
export function defaultRevealAt(exchangeDate: string, tz: string): Date {
  try {
    return zonedTimeToUtc(exchangeDate, 12, 0, tz);
  } catch {
    return zonedTimeToUtc(exchangeDate, 12, 0, 'UTC');
  }
}

/** Действующее время раскрытия: выбранное организатором или по умолчанию. */
export function effectiveRevealAt(g: { revealAt: Date | null; exchangeDate: string; tz: string }): Date {
  return g.revealAt ?? defaultRevealAt(g.exchangeDate, g.tz);
}

/** Сколько секунд осталось (≥ 0). */
export const secondsUntil = (at: Date, now: Date) => Math.max(0, Math.ceil((at.getTime() - now.getTime()) / 1000));
