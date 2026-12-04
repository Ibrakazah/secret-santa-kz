import { useState } from 'react';
import { Sheet } from './Sheet';

/** Фото подарка под благодарностью: миниатюра-«снимок», по нажатию — крупно в шторке. */
export function ThanksPhoto({ url, receiver }: { url: string; receiver: string }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <>
      <button type="button" className="rv-photo" onClick={() => setOpen(true)} aria-label={`Фото подарка от ${receiver}: открыть крупнее`}>
        <img src={url} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Фото подарка">
        <img className="rv-photo-big" src={url} alt={`Фото подарка от ${receiver}`} />
      </Sheet>
    </>
  );
}
