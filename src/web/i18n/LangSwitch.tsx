import { useEffect } from 'react';
import { LANGS, lang, setLang, t, type Lang } from './index';
import { api } from '../lib/api';

/**
 * Переключатель языка в шапке. Видно и до входа. Вошедшему запоминаем язык и на сервере —
 * уведомления и Telegram придут на нём. Смена перезагружает страницу (см. i18n/index.ts).
 */
export function LangSwitch({ signedIn, serverLang }: { signedIn: boolean; serverLang?: Lang }) {
  const cur = lang();
  // язык на этом устройстве главный: если в профиле другой (вошли с нового устройства, сменили без сети) — догоняем
  useEffect(() => {
    if (signedIn && serverLang && serverLang !== cur) api('/me', { method: 'PATCH', body: { lang: cur } }).catch(() => {});
  }, [signedIn, serverLang, cur]);
  return (
    <label className="lang-switch">
      <span className="sr-only">{t('Язык')}</span>
      <select
        value={cur}
        onChange={async (e) => {
          const next = e.target.value as Lang;
          setLang(next);
          if (signedIn) {
            try {
              await api('/me', { method: 'PATCH', body: { lang: next } });
            } catch {
              /* язык интерфейса уже сменился локально; на сервере догоним при следующем входе */
            }
          }
          window.location.reload();
        }}
      >
        {LANGS.map((l) => (
          <option key={l.id} value={l.id}>
            {l.short} · {l.label}
          </option>
        ))}
      </select>
      <span className="lang-switch-face" aria-hidden="true">
        {LANGS.find((l) => l.id === cur)?.short}
      </span>
    </label>
  );
}
