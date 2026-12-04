import type { ReactNode } from 'react';
import { kaspiSearch, type Recommended } from '../../shared/gifts';
import { money } from '../lib/format';

/** Карточка идеи из каталога: эмодзи категории на цветной плашке, цена-ориентир, поиск в Kaspi и слот под действие. */
export function GiftCard({ r, currency, action, compact }: { r: Recommended; currency: string; action?: ReactNode; compact?: boolean }) {
  const price = r.priceMin >= r.priceMax ? money(r.priceMax, currency) : `${money(r.priceMin, currency).replace(/\s\S+$/, '')}–${money(r.priceMax, currency)}`;
  return (
    <article className={`gift-card ${compact ? 'compact' : ''}`} style={{ ['--tint' as string]: r.category.tint }}>
      <div className="gift-badge" aria-hidden="true">
        <span>{r.category.emoji}</span>
      </div>
      <div className="gift-body">
        <div className="gift-top">
          <small className="gift-cat">{r.category.title}</small>
          {r.kind === 'experience' && <small className="gift-kind">впечатление</small>}
          {r.match && <small className="gift-match">по интересам</small>}
        </div>
        <strong>{r.title}</strong>
        {!compact && <p>{r.why}</p>}
        <div className="gift-foot">
          <span className="chip chip-gold">{price}</span>
          <a href={kaspiSearch(r.q)} target="_blank" rel="noopener noreferrer nofollow">
            Найти в Kaspi ↗
          </a>
          {action}
        </div>
      </div>
    </article>
  );
}
