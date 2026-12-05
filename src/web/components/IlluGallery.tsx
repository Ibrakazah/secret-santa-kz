// Dev-витрина (?illu=all): все сцены и все значки идей на светлом и тёмном фоне — для проверки единого стиля глазами.
import { createRoot } from 'react-dom/client';
import { ILLU_NAMES, Illu } from './Illustrations';
import { GiftBadge, IDEA_ICON_KEYS, IdeaIcon } from './ideaIcons';

import { t } from '../i18n';
function Gallery() {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, overflow: 'auto', background: '#f6f9fd', color: '#16233d', padding: 16, font: '13px Manrope, sans-serif' }}>
      <h2>{t('Сцены ({n})', { n: ILLU_NAMES.length })}</h2>
      {[false, true].map((dark) => (
        <div key={String(dark)} style={{ display: 'flex', flexWrap: 'wrap', gap: 16, padding: 12, marginBottom: 12, background: dark ? '#0b2a25' : '#f8f0de', borderRadius: 12, color: dark ? '#f8f3e8' : '#2a1c18' }}>
          {ILLU_NAMES.map((n) => (
            <figure key={n} style={{ margin: 0, textAlign: 'center', minWidth: 120 }}>
              <Illu name={n} halo={dark} />
              <figcaption>{n}</figcaption>
            </figure>
          ))}
        </div>
      ))}
      <h2>{t('Значки идей ({n})', { n: IDEA_ICON_KEYS.length })}</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {IDEA_ICON_KEYS.map((k) => (
          <figure key={k} style={{ margin: 0, textAlign: 'center', width: 84 }}>
            <GiftBadge title={k} pick={k} size={64} />
            <figcaption style={{ marginTop: 4 }}>{k}</figcaption>
          </figure>
        ))}
      </div>
      <h2>{t('Без подложки')}</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{IDEA_ICON_KEYS.map((k) => <IdeaIcon key={k} name={k} size={48} />)}</div>
    </div>
  );
}

export function mountIlluGallery() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  createRoot(el).render(<Gallery />);
}
