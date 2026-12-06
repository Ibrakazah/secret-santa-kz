import { useState } from 'react';
import type { Wishlist, WishItem } from '../../shared/api';
import { money } from '../lib/format';
import { searchLinks, storeOf, type Store } from '../../shared/stores';
import { Empty } from './Ui';
import { IlluWishlist } from './Illustrations';
import { Icon } from './Icon';
import { GiftIcon } from './GiftIcon';

import { t } from '../i18n';
const isHttp = (u?: string | null) => !!u && /^https?:\/\//i.test(u);

export function host(u: string) {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}

/**
 * Позиция без фото: значок по названию товара (книга, наушники, плед…) на цветной плитке,
 * чтобы карточка не выглядела как незагрузившаяся картинка. Без названия — общий значок подарка.
 */
function ThumbFallback({ title, className = '' }: { title?: string; className?: string }) {
  return (
    <div className={`thumb thumb-empty ${title ? 'thumb-gift' : ''} ${className}`} role="img" aria-label={t('Фото нет')}>
      {title ? <GiftIcon title={title} size={64} /> : <Icon name="gift" size={28} />}
    </div>
  );
}

export function Thumb({ url, title, className = '' }: { url: string | null; title?: string; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!isHttp(url) || failed === url) return <ThumbFallback title={title} className={className} />;
  return (
    <img
      className={`thumb ${className}`}
      src={`/api/img?u=${encodeURIComponent(url!)}`}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(url)}
    />
  );
}

/** Плашка магазина в его фирменном цвете. */
export function StoreBadge({ store, href }: { store: Store; href?: string | null }) {
  const style = { ['--store' as string]: store.color };
  return href ? (
    <a className="store-badge" style={style} href={href} target="_blank" rel="noopener noreferrer nofollow">
      <i className="store-dot" aria-hidden="true" />
      {t(store.name)} <span aria-hidden="true">↗</span>
    </a>
  ) : (
    <span className="store-badge" style={style}><i className="store-dot" aria-hidden="true" />{t(store.name)}</span>
  );
}

/** Цена желания в тенге; если сохранена в другой валюте (старые данные) — пересчёт с «≈». */
export function PriceChip({ price, currency }: { price: number; currency: string | null; groupCurrency?: string }) {
  const foreign = !!currency && currency !== 'KZT';
  return (
    <span className="chip chip-gold" title={foreign ? t('Пересчёт по грубому курсу — для ориентира') : undefined}>
      {money(price, currency)}
    </span>
  );
}

export function ItemBody({ item, groupCurrency, search }: { item: WishItem; groupCurrency?: string; search?: boolean }) {
  const store = storeOf(item.url);
  return (
    <div className="item-body">
      <strong className="item-title" title={item.title}>{item.title}</strong>
      {item.comment && <p className="item-note">{item.comment}</p>}
      <div className="item-meta">
        {item.price != null && <PriceChip price={item.price} currency={item.currency} groupCurrency={groupCurrency} />}
        {isHttp(item.url) &&
          (store ? (
            <StoreBadge store={store} href={item.url} />
          ) : (
            <a href={item.url!} target="_blank" rel="noopener noreferrer nofollow">
              {host(item.url!)} <span aria-hidden="true">↗</span>
            </a>
          ))}
      </div>
      {search && (
        <div className="item-search">
          <small>{t('Найти:')}</small>
          {searchLinks(item.title)
            .filter((l) => l.store.id !== storeOf(item.url)?.id)
            .map((l) => (
              <a key={l.store.id} className="store-badge ghost" style={{ ['--store' as string]: l.store.color }} href={l.url} target="_blank" rel="noopener noreferrer nofollow">
                {t(l.store.name)}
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
      <Empty art={<IlluWishlist />} title={t('Вишлист пока пуст')}>
        {t('Получатель ещё ничего не добавил. Загляните позже или попросите идею у помощника.')}
      </Empty>
    );
  return (
    <div className="stack-sm">
      {wishlist.items.length > 0 && (
        <ul className="items">
          {wishlist.items.map((it) => (
            <li key={it.id} className="item">
              <Thumb url={it.imageUrl} title={it.title} />
              <ItemBody item={it} groupCurrency={groupCurrency} search />
            </li>
          ))}
        </ul>
      )}
      {wishlist.dontGift && (
        <div className="notice notice-no">
          <strong>{t('Что точно не дарить')}</strong>
          <p>{wishlist.dontGift}</p>
        </div>
      )}
      {wishlist.sizes && (
        <div className="notice notice-info">
          <strong>{t('Размеры')}</strong>
          <p>{wishlist.sizes}</p>
        </div>
      )}
    </div>
  );
}
