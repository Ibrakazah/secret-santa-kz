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

/** Запас между жеребьёвкой и раскрытием по умолчанию: пары не должны раскрыться раньше, чем их успели «отправить» участникам. */
export const REVEAL_GAP_MS = 60 * 60_000;

/**
 * Действующее время раскрытия: выбранное организатором или по умолчанию (12:00 дня вручения).
 * Если передан drawAt, значение по умолчанию не может оказаться раньше жеребьёвки + 1 час
 * (жеребьёвка вечером в день вручения → раскрытие через час, а не «в 12:00 до жеребьёвки»).
 */
export function effectiveRevealAt(g: { revealAt: Date | null; exchangeDate: string; tz: string; drawAt?: Date | null; drawnAt?: Date | null }): Date {
  if (g.revealAt) return g.revealAt;
  const def = defaultRevealAt(g.exchangeDate, g.tz);
  // жеребьёвка уже прошла — считаем от фактического времени, а не от планового (ранняя ручная жеребьёвка не сдвигает раскрытие на вечер)
  const base = g.drawnAt ?? g.drawAt;
  if (base && def.getTime() < base.getTime() + REVEAL_GAP_MS) return new Date(base.getTime() + REVEAL_GAP_MS);
  return def;
}

/** Сколько секунд осталось (≥ 0). */
export const secondsUntil = (at: Date, now: Date) => Math.max(0, Math.ceil((at.getTime() - now.getTime()) / 1000));
