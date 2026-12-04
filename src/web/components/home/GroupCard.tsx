import { Link } from 'react-router-dom';
import type { GroupSummary } from '../../../shared/api';
import { budgetText, dateRu, daysUntil, plural } from '../../lib/format';
import { Illu } from '../Illustrations';
import { Icon } from '../Icon';
import { StatusChip } from '../StatusChip';

/** Минимум участников для жеребьёвки. */
const MIN_MEMBERS = 3;

export function nextStep(g: GroupSummary): string {
  if (g.status === 'open') {
    if (g.memberCount < MIN_MEMBERS) {
      const n = MIN_MEMBERS - g.memberCount;
      return `Ждём ещё ${n} ${plural(n, 'участника', 'участников', 'участников')}`;
    }
    return g.isOrganizer ? 'Можно проводить жеребьёвку' : 'Ждём жеребьёвку от организатора';
  }
  if (g.status === 'drawn') return 'Выберите подарок и напишите в тайном чате';
  return 'Пары открыты: загляните в «Раскрытие»';
}

function Countdown({ date }: { date: string }) {
  const d = daysUntil(date);
  if (d < 0) return <span className="hm-count done">Вручено</span>;
  if (d === 0) return <span className="hm-count today">Сегодня!</span>;
  return (
    <span className="hm-count">
      <b>{d}</b>
      <small>{plural(d, 'день', 'дня', 'дней')} до вручения</small>
    </span>
  );
}

export function GroupCard({ group: g, index }: { group: GroupSummary; index: number }) {
  return (
    <Link
      to={`/g/${g.id}`}
      className={`hm-card stage-${g.status}`}
      style={{ ['--i' as string]: Math.min(index, 8) }}
      aria-label={`${g.name}, ${budgetText(g.budget, g.currency)}`}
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
              <span className="hm-crown" title="Вы организатор">
                <Icon name="crown" size={16} />
                <span className="sr-only">Вы организатор</span>
              </span>
            )}
          </h3>
        </span>
        <span className="hm-meta">
          <span>
            {g.memberCount} {plural(g.memberCount, 'участник', 'участника', 'участников')}
          </span>
          <span>{budgetText(g.budget, g.currency)}</span>
          <span>Вручение {dateRu(g.exchangeDate, false)}</span>
        </span>
        <span className="hm-next">{nextStep(g)}</span>
        <StatusChip status={g.status} />
      </span>
      {g.status === 'revealed' ? <span className="hm-count done">Пары открыты</span> : <Countdown date={g.exchangeDate} />}
    </Link>
  );
}
