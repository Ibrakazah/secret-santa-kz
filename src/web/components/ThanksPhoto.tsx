import { useState } from 'react';
import { Sheet } from './Sheet';

import { t } from '../i18n';
/** Фото подарка под благодарностью: миниатюра-«снимок», по нажатию — крупно в шторке. */
export function ThanksPhoto({ url, receiver }: { url: string; receiver: string }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <>
      <button type="button" className="rv-photo" onClick={() => setOpen(true)} aria-label={t('Фото подарка от {receiver}: открыть крупнее', { receiver })}>
        <img src={url} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('Фото подарка')}>
        <img className="rv-photo-big" src={url} alt={t('Фото подарка от {receiver}', { receiver })} />
      </Sheet>
    </>
  );
}
