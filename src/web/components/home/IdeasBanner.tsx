import { Link } from 'react-router-dom';
import { Icon } from '../Icon';

import { t } from '../../i18n';
export function IdeasBanner() {
  return (
    <Link to="/ideas" className="hm-ideas">
      <span className="hm-ideas-icon" aria-hidden="true">
        <Icon name="gift" size={28} />
      </span>
      <span className="hm-ideas-text">
        <strong>{t('Что подарить?')}</strong>
        <small>{t('Подборки идей по интересам и бюджету')}</small>
      </span>
      <span className="hm-ideas-arrow" aria-hidden="true">
        <Icon name="external" size={20} />
      </span>
    </Link>
  );
}
