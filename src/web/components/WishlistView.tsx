import type { Wishlist, WishItem } from '../../shared/api';
import { money } from '../lib/format';
import { convert, searchLinks, storeOf, type Store } from '../../shared/stores';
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

/** Плашка магазина в его фирменном цвете. */
export function StoreBadge({ store, href }: { store: Store; href?: string | null }) {
  const style = { ['--store' as string]: store.color };
  return href ? (
    <a className="store-badge" style={style} href={href} target="_blank" rel="noopener noreferrer nofollow">
      {store.name} ↗
    </a>
  ) : (
    <span className="store-badge" style={style}>{store.name}</span>
  );
}

/** Цена желания; если валюта магазина другая — рядом ориентир в валюте группы. */
export function PriceChip({ price, currency, groupCurrency }: { price: number; currency: string | null; groupCurrency?: string }) {
  const approx = groupCurrency && currency && currency !== groupCurrency ? convert(price, currency, groupCurrency) : null;
  return (
    <span className="chip chip-gold" title={approx != null ? 'Пересчёт по грубому курсу — для ориентира' : undefined}>
      {money(price, currency)}
      {approx != null && <span className="chip-approx"> ≈ {money(approx, groupCurrency)}</span>}
    </span>
  );
}

export function ItemBody({ item, groupCurrency, search }: { item: WishItem; groupCurrency?: string; search?: boolean }) {
  const store = storeOf(item.url);
  return (
    <div className="item-body">
      <strong>{item.title}</strong>
      {item.comment && <p>{item.comment}</p>}
      <div className="item-meta">
        {item.price != null && <PriceChip price={item.price} currency={item.currency} groupCurrency={groupCurrency} />}
        {isHttp(item.url) &&
          (store ? (
            <StoreBadge store={store} href={item.url} />
          ) : (
            <a href={item.url!} target="_blank" rel="noopener noreferrer nofollow">
              {host(item.url!)} ↗
            </a>
          ))}
      </div>
      {search && (
        <div className="item-search">
          <small>Найти:</small>
          {searchLinks(item.title)
            .filter((l) => l.store.id !== storeOf(item.url)?.id)
            .map((l) => (
              <a key={l.store.id} className="store-badge ghost" style={{ ['--store' as string]: l.store.color }} href={l.url} target="_blank" rel="noopener noreferrer nofollow">
                {l.store.name}
              </a>
            ))}
        </div>
      )}
    </div>
  );
}

/** Вишлист только для чтения (получателя). */
export function WishlistView({ wishlist, groupCurrency }: { wishlist: Wishlist; groupCurrency?: string }) {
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
              <ItemBody item={it} groupCurrency={groupCurrency} search />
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
