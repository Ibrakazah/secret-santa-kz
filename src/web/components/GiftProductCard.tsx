import type { ReactNode } from 'react';
import type { CatalogItem } from '../../shared/api';
import { tagKind, tagTitle } from '../../shared/catalog';
import { storeOf } from '../../shared/stores';
import { Icon } from './Icon';
import { GiftPhoto, GiftPrice, GiftRibbon, GiftSparks, ribbonFor } from './GiftParts';
import { StoreBadge, host } from './WishlistView';

import { t } from '../i18n';
/** «Почему подходит» одной строкой: по какому интересу нашли товар. */
export function whyFits(item: CatalogItem, interests: string[]): string {
  const hit = item.tags.filter((t) => interests.includes(t)).map((x) => t(tagTitle(x)).toLowerCase());
  if (hit.length) return t('по интересу: {list}', { list: hit.slice(0, 2).join(', ') });
  return t('подходит под бюджет группы');
}

/** Первый интерес товара — нужен заглушке, чтобы подобрать запасной значок. */
const interestOf = (item: CatalogItem) => item.tags.find((t) => tagKind(t) === 'interest') ?? null;

/**
 * Праздничная карточка товара из каталога: крупное фото 4:5, ленточка-уголок, золотая плашка цены, плашка магазина,
 * зелёно-красная каёмка сверху. Работает в трёх видах: обычная, compact (строка в узком блоке) и selectable (чекбокс в опроснике).
 */
export function GiftProductCard({ item, currency: _currency, interests = [], compact, why, selected, onToggle, onReport, reporting, action }: {
  item: CatalogItem;
  currency: string;
  interests?: string[];
  compact?: boolean;
  why?: string;
  /** режим выбора: карточка целиком — чекбокс */
  selected?: boolean;
  onToggle?: () => void;
  onReport?: () => void;
  reporting?: boolean;
  action?: ReactNode;
}) {
  const store = storeOf(item.url);
  const ribbon = ribbonFor(item);
  const topics = item.tags.filter((t) => tagKind(t) === 'interest').slice(0, 2);
  const selectable = !!onToggle;
  const note = why ?? (topics.length && !compact ? topics.map((x) => t(tagTitle(x))).join(' · ') : null);

  const inner = (
    <>
      <div className="gcard-media">
        <GiftPhoto url={item.imageUrl} title={item.title} category={interestOf(item)} direct />
        <GiftRibbon label={ribbon.label} kind={ribbon.kind} />
        <GiftSparks />
        {!compact && <span className="gcard-price-slot"><GiftPrice price={item.price} currency={item.currency} /></span>}
        {onReport && (
          <button type="button" className="gcard-report" aria-label={t('Пожаловаться на карточку «{title}»', { title: item.title })} title={t('Пожаловаться: неверная цена, ссылка или не подарок')} disabled={reporting} onClick={onReport}>
            <Icon name="flag" size={16} />
          </button>
        )}
        {selectable && <span className="gcard-mark" aria-hidden="true">{selected ? <Icon name="check" size={18} /> : <Icon name="plus" size={18} />}</span>}
      </div>
      <div className="gcard-body">
        <div className="gcard-top">
          {store ? <StoreBadge store={store} /> : <span className="chip">{item.store || host(item.url)}</span>}
        </div>
        <strong className="gcard-title">{item.title}</strong>
        {note && <small className="gcard-note">{note}</small>}
        {compact && <GiftPrice price={item.price} currency={item.currency} />}
        <div className="gcard-actions">
          <a className={selectable ? 'gcard-link' : 'btn btn-sm btn-ghost-paper'} href={item.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={t('Открыть в магазине: {title}', { title: item.title })}>
            {selectable ? t('В магазине') : t('Открыть в магазине')} <span aria-hidden="true">↗</span>
          </a>
          {action}
        </div>
      </div>
    </>
  );

  const cls = `gcard gcard-product ${compact ? 'compact' : ''} ${selectable ? 'selectable' : ''} ${selected ? 'on' : ''}`;
  if (selectable) {
    return (
      <label className={cls}>
        <input type="checkbox" className="gcard-check" checked={!!selected} onChange={onToggle} aria-label={t('Добавить в вишлист: {title}', { title: item.title })} />
        {inner}
      </label>
    );
  }
  return <article className={cls}>{inner}</article>;
}
