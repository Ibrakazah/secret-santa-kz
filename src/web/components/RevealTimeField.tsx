import { dateInput, localInputToIso } from '../lib/format';
import { DatePicker, TimePicker } from './DatePicker';

import { t } from '../i18n';
/** custom=false — «как по умолчанию»: день вручения, 12:00 (следует за датой вручения). */
export type RevealTimeState = { custom: boolean; date: string; time: string };

export const DEFAULT_REVEAL_TIME = '12:00';
export const defaultRevealState = (): RevealTimeState => ({ custom: false, date: '', time: DEFAULT_REVEAL_TIME });

/** Значение для API: ISO с поясом или null (сервер возьмёт 12:00 дня вручения). */
export const revealIso = (s: RevealTimeState): string | null => (s.custom && s.date ? localInputToIso(`${s.date}T${s.time}`) : null);

export const sameReveal = (a: RevealTimeState, b: RevealTimeState) => a.custom === b.custom && (!a.custom || (a.date === b.date && a.time === b.time));

/** Одна строка формы: «Время раскрытия» — дата и время, когда все пары раскроются одновременно. */
export function RevealTimeField({
  value,
  onChange,
  exchangeDate,
  minDate,
  drawLocal,
}: {
  value: RevealTimeState;
  onChange: (v: RevealTimeState) => void;
  exchangeDate: string;
  /** не раньше этой даты (жеребьёвка) */
  minDate?: string;
  /** жеребьёвка по местному времени, ГГГГ-ММ-ДДTчч:мм — чтобы предупредить, что 12:00 по умолчанию раньше неё */
  drawLocal?: string;
}) {
  const date = value.custom ? value.date : exchangeDate;
  const time = value.custom ? value.time : DEFAULT_REVEAL_TIME;
  const defaultTooEarly = !value.custom && !!drawLocal && `${exchangeDate}T${DEFAULT_REVEAL_TIME}` < drawLocal;
  const nowTime = new Date().toTimeString().slice(0, 5);
  return (
    <div className="field">
      <span id="reveal-time-label">{t('Время раскрытия')}</span>
      <div className="rv-time" role="group" aria-labelledby="reveal-time-label">
        <DatePicker value={date} onChange={(d) => onChange({ custom: true, date: d, time })} min={minDate} chips={[]} label={t('Дата раскрытия')} />
        <TimePicker value={time} onChange={(t) => onChange({ custom: true, date, time: t })} label={t('Время раскрытия')} minTime={date === dateInput(new Date()) ? nowTime : undefined} />
        <small className="rv-time-note">
          {t('Все пары раскроются одновременно.')}{' '}
          {value.custom ? (
            <button type="button" className="btn-link" onClick={() => onChange(defaultRevealState())}>
              {t('Сбросить: в день вручения в 12:00')}
            </button>
          ) : (
            t('По умолчанию: в день вручения в 12:00.')
          )}
        </small>
        {defaultTooEarly && (
          <small className="notice notice-warn">{t('12:00 дня вручения раньше жеребьёвки: пары раскроются через час после неё. Чтобы выбрать другое время, поменяйте дату или время выше.')}</small>
        )}
      </div>
    </div>
  );
}
