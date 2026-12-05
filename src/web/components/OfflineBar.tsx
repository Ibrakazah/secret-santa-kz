import { useSyncExternalStore } from 'react';
import { onlineManager } from '@tanstack/react-query';

import { t } from '../i18n';
/** Тонкая полоса «Нет сети»: запросы react-query на паузе, отправка сообщений упадёт с тостом. */
export function OfflineBar() {
  const online = useSyncExternalStore(
    (cb) => onlineManager.subscribe(cb),
    () => onlineManager.isOnline(),
    () => true,
  );
  if (online) return null;
  return (
    <div className="offline-bar" role="status" aria-live="polite">
      {t('Нет сети. Покажем свежие данные, когда связь вернётся.')}
    </div>
  );
}
