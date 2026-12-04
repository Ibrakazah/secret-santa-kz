import type { ReactNode } from 'react';
import type { InvitePreview } from '../../../shared/api';
import { budgetText, dateRu, plural } from '../../lib/format';
import { Icon } from '../Icon';

import { t } from '../../i18n';
/** Конверт приглашения: используется на /j/КОД и (компактно) на /auth?next=/j/КОД. */
export function InviteEnvelope({ invite: g, as: Title = 'h1', children, compact = false }: { invite: InvitePreview; as?: 'h1' | 'h2'; children?: ReactNode; compact?: boolean }) {
  return (
    <section className={`card postcard invite-card env${compact ? ' env-compact' : ''}`} aria-label={t('Приглашение')}>
      <span className="env-flap" aria-hidden="true" />
      <div className="env-letter">
        <span className="env-badge" aria-hidden="true">
          <Icon name="envelope" size={24} />
        </span>
        <p className="eyebrow">{g.personalName ? t('{personalName}, вас приглашает {organizerName}', { personalName: g.personalName, organizerName: g.organizerName }) : t('Вас приглашает {organizerName}', { organizerName: g.organizerName })}</p>
        <Title>{g.name}</Title>
        <dl className="env-facts">
          <div>
            <dt>{t('Бюджет')}</dt>
            <dd>{budgetText(g.budget, g.currency)}</dd>
          </div>
          <div>
            <dt>{t('Вручение')}</dt>
            <dd>{dateRu(g.exchangeDate)}</dd>
          </div>
          <div>
            <dt>{t('Участники')}</dt>
            <dd>
              {g.memberCount} {plural(g.memberCount, 'участник', 'участника', 'участников')}
            </dd>
          </div>
        </dl>
        {children}
      </div>
    </section>
  );
}
