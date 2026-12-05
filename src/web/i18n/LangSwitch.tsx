import { useEffect } from 'react';
import { LANGS, explicitLang, lang, setLang, t, type Lang } from './index';

let synced = false;
import { api } from '../lib/api';

/**
 * Переключатель языка в шапке. Видно и до входа. Вошедшему запоминаем язык и на сервере —
 * уведомления и Telegram придут на нём. Смена перезагружает страницу (см. i18n/index.ts).
 */
export function LangSwitch({ signedIn, serverLang }: { signedIn: boolean; serverLang?: Lang }) {
  const cur = lang();
  useLangSync(signedIn, serverLang);
  return <LangSelect cur={cur} signedIn={signedIn} />;
}

/** Сверка языка устройства с профилем. Нужна и там, где шапки нет (экран вечеринки открывают сразу по ссылке). */
export function useLangSync(signedIn: boolean, serverLang?: Lang) {
  const cur = lang();
  // Сверяем с профилем один раз за загрузку страницы (иначе две вкладки с разными языками переписывали бы друг друга
  // на каждом опросе /me). Язык выбран на устройстве явно — он главный, догоняем профиль; не выбран (автоопределение) —
  // берём язык из профиля: вошли с нового устройства.
  useEffect(() => {
    if (!signedIn || !serverLang || synced || serverLang === cur) return;
    synced = true;
    if (explicitLang()) api('/me', { method: 'PATCH', body: { lang: cur } }).catch(() => {});
    else {
      setLang(serverLang);
      window.location.reload();
    }
  }, [signedIn, serverLang, cur]);
}

function LangSelect({ cur, signedIn }: { cur: Lang; signedIn: boolean }) {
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
