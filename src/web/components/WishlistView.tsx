import type { Wishlist, WishItem } from '../../shared/api';
import { money } from '../lib/format';
import { Empty } from './Ui';
import { IlluWishlist } from './Illustrations';

const isHttp = (u?: string | null) => !!u && /^https?:\/\//i.test(u);

export function host(u: string) {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}

export function Thumb({ url }: { url: string | null }) {
  if (!isHttp(url)) return <div className="thumb thumb-empty" aria-hidden="true">🎁</div>;
  return (
    <img
      className="thumb"
      src={`/api/img?u=${encodeURIComponent(url!)}`}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
      }}
    />
  );
}

export function ItemBody({ item }: { item: WishItem }) {
  return (
    <div className="item-body">
      <strong>{item.title}</strong>
      {item.comment && <p>{item.comment}</p>}
      <div className="item-meta">
        {item.price != null && <span className="chip chip-gold">{money(item.price, item.currency)}</span>}
        {isHttp(item.url) && (
          <a href={item.url!} target="_blank" rel="noopener noreferrer nofollow">
            {host(item.url!)} ↗
          </a>
        )}
      </div>
    </div>
  );
}

/** Вишлист только для чтения (получателя). */
export function WishlistView({ wishlist }: { wishlist: Wishlist }) {
  const hasAny = wishlist.items.length || wishlist.dontGift || wishlist.sizes;
  if (!hasAny)
    return (
      <Empty art={<IlluWishlist />} title="Вишлист пока пуст">
        Получатель ещё ничего не добавил. Загляните позже или попросите идею у помощника.
      </Empty>
    );
  return (
    <div className="stack-sm">
      {wishlist.items.length > 0 && (
        <ul className="items">
          {wishlist.items.map((it) => (
            <li key={it.id} className="item">
              <Thumb url={it.imageUrl} />
              <ItemBody item={it} />
            </li>
          ))}
        </ul>
      )}
      {wishlist.dontGift && (
        <div className="notice notice-no">
          <strong>Что точно не дарить</strong>
          <p>{wishlist.dontGift}</p>
        </div>
      )}
      {wishlist.sizes && (
        <div className="notice notice-info">
          <strong>Размеры</strong>
          <p>{wishlist.sizes}</p>
        </div>
      )}
    </div>
  );
}
