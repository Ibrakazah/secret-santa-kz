import { Link } from 'react-router-dom';
import type { GroupSummary } from '../../../shared/api';
import { budgetText, dateRu, daysUntil, plural } from '../../lib/format';
import { Illu } from '../Illustrations';
import { Icon } from '../Icon';
import { StatusChip } from '../StatusChip';

import { t } from '../../i18n';
/** Минимум участников для жеребьёвки. */
const MIN_MEMBERS = 3;

export function nextStep(g: GroupSummary): string {
  if (g.status === 'open') {
    if (g.memberCount < MIN_MEMBERS) {
      const n = MIN_MEMBERS - g.memberCount;
      return t('Ждём ещё {n} {unit}', { n, unit: plural(n, 'участника', 'участников', 'участников') });
    }
    return g.isOrganizer ? t('Можно проводить жеребьёвку') : t('Ждём жеребьёвку от организатора');
  }
  if (g.status === 'drawn') return t('Выберите подарок и напишите в тайном чате');
  return t('Пары открыты: загляните в «Раскрытие»');
}

function Countdown({ date }: { date: string }) {
  const d = daysUntil(date);
  if (d < 0) return <span className="hm-count done">{t('Вручено')}</span>;
  if (d === 0) return <span className="hm-count today">{t('Сегодня!')}</span>;
  return (
    <span className="hm-count">
      <b>{d}</b>
      <small>{t('{unit} до вручения', { unit: plural(d, 'день', 'дня', 'дней') })}</small>
    </span>
  );
}

export function GroupCard({ group: g, index }: { group: GroupSummary; index: number }) {
  return (
    <Link
      to={`/g/${g.id}`}
      className={`hm-card stage-${g.status}`}
      style={{ ['--i' as string]: Math.min(index, 8) }}
      // без aria-label: имя ссылки — весь видимый текст карточки (WCAG 2.5.3, axe label-content-name-mismatch);
      // прежняя подпись «название, бюджет» не совпадала с тем, что видит и называет голосом пользователь
    >
      <span className="hm-mark">
        <Illu name={`stage-${g.status}` as 'stage-open' | 'stage-drawn' | 'stage-revealed'} size={64} />
      </span>
      <span className="hm-body">
        <span className="hm-title">
          {/* корона — внутри заголовка, чтобы на длинном переносе стояла сразу после текста */}
          <h3>
            {g.name}
            {g.isOrganizer && (
              <span className="hm-crown" title={t('Вы организатор')}>
                <Icon name="crown" size={16} />
                <span className="sr-only">{t('Вы организатор')}</span>
              </span>
            )}
          </h3>
        </span>
        <span className="hm-meta">
          <span>
            {g.memberCount} {plural(g.memberCount, 'участник', 'участника', 'участников')}
          </span>
          <span>{budgetText(g.budget, g.currency)}</span>
          <span>{t('Вручение {date}', { date: dateRu(g.exchangeDate, false) })}</span>
        </span>
        <span className="hm-next">{nextStep(g)}</span>
        <StatusChip status={g.status} />
      </span>
      {g.status === 'revealed' ? <span className="hm-count done">{t('Пары открыты')}</span> : <Countdown date={g.exchangeDate} />}
    </Link>
  );
}
