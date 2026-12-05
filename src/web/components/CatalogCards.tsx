import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CatalogItem, CatalogReportResult } from '../../shared/api';
import { CATEGORIES } from '../../shared/gifts';
import { tagKind, tagTitle } from '../../shared/catalog';
import { api } from '../lib/api';
import { buildFeed, cleanTitle, useCatalogFeed } from '../lib/catalog';
import { money } from '../lib/format';
import { useAct } from '../lib/hooks';
import { useToast } from './Toast';
import { Icon } from './Icon';
import { CardPhoto, CardSkeleton, SelectMark, SelectedBow, ShopTag, ideaTint } from './GiftCard';

import { t } from '../i18n';
const CAT_TINT = new Map(CATEGORIES.map((c) => [c.id, c.tint] as const));
const interestOf = (item: CatalogItem) => item.tags.find((t) => tagKind(t) === 'interest') ?? null;

/** Меню «⋯» карточки: пока в нём одно действие — «Пожаловаться». Закрывается по Esc и клику снаружи. */
function CardMenu({ title, onReport, busy }: { title: string; onReport: () => void; busy?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <span className="gc-menu" ref={box}>
      <button type="button" className="gc-more" aria-haspopup="menu" aria-expanded={open} aria-label={t('Ещё действия: {title}', { title })} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" size={20} />
      </button>
      {open && (
        <span className="gc-menu-pop" role="menu">
          <button type="button" role="menuitem" disabled={busy} onClick={() => { setOpen(false); onReport(); }}>
            <Icon name="flag" size={16} /> {t('Пожаловаться на карточку')}
          </button>
        </span>
      )}
    </span>
  );
}

/**
 * Карточка товара из общего каталога (витрина 3.1): фото на «столе» целиком, цена-чип, нейтральная плашка магазина,
 * вся карточка — ссылка в магазин (растянутая ссылка на названии), «⋯» с жалобой, слот action — «Хочу» в углу фото.
 * compact — горизонтальная строка для листов; selected/onToggle — карточка-чекбокс (опросник).
 */
export function CatalogCard({ item, currency, action, onReport, reporting, compact, selected, onToggle, why }: {
  item: CatalogItem;
  currency: string;
  action?: ReactNode;
  onReport?: () => void;
  reporting?: boolean;
  compact?: boolean;
  selected?: boolean;
  onToggle?: () => void;
  /** «почему подходит» одной строкой */
  why?: string;
}) {
  const title = cleanTitle(item.title);
  const selectable = !!onToggle;
  const cat = interestOf(item);
  const shopName = item.store;
  const topics = item.tags.filter((t) => tagKind(t) === 'interest').slice(0, 2).map((x) => t(tagTitle(x))).join(' · ');
  const note = why ?? (!compact && topics ? topics : null);
  const style = { ...ideaTint(item.title), ['--cat' as string]: (cat && CAT_TINT.get(cat)) || 'var(--cran)' };
  const label = t('Открыть «{title}» в магазине', { title });
  const price = item.price != null && item.price > 0 ? money(item.price, item.currency) : null;

  const inner = (
    <>
      <div className="gc-photo">
        <CardPhoto url={item.imageUrl} title={title} category={cat} direct />
        {selectable && <SelectMark on={!!selected} />}
        {!selectable && action && <span className="gc-want">{action}</span>}
        {selected && !compact && <SelectedBow />}
        <span className="gc-ext" aria-hidden="true"><Icon name="external" size={16} /></span>
      </div>
      <div className="gc-body">
        {selectable ? (
          <strong className="gc-title">{title}</strong>
        ) : (
          <a className="gc-title gc-link" href={item.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={label}>{title}</a>
        )}
        {note && <small className="gc-note-line">{note}</small>}
        <div className="gc-meta">
          {price ? <span className="gc-price">{price}</span> : <span className="gc-price gc-price-none">{t('цена не указана')}</span>}
          <ShopTag url={item.url} fallback={shopName} />
        </div>
        {selectable && (
          <a className="gc-links-one" href={item.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={label}>{t('В магазине')} <span aria-hidden="true">↗</span></a>
        )}
        {onReport && <CardMenu title={title} onReport={onReport} busy={reporting} />}
      </div>
    </>
  );

  const cls = `gc gc-product ${compact ? 'gc-compact' : ''} ${selectable ? 'is-selectable' : ''} ${selected ? 'is-on' : ''} ${!selectable && action ? 'has-want' : ''}`;
  if (selectable) {
    return (
      <label className={cls} style={style}>
        <input type="checkbox" className="gc-check" checked={!!selected} onChange={onToggle} aria-label={t('Добавить в вишлист: {title}', { title })} />
        {inner}
      </label>
    );
  }
  return <article className={cls} style={style}>{inner}</article>;
}

/**
 * Блок «Из каталога»: одобренные карточки по тегам и бюджету. Бюджет и «что не дарить» дополнительно отсеиваются на клиенте;
 * детское не показываем, в первых шести нет двух товаров одной подкатегории (buildFeed).
 * renderCard позволяет обернуть карточку, renderAction — добавить кнопку («Хочу»).
 */
export function CatalogFeed({ tags, budget = 0, currency, dontGift, limit = 12, compact, hideWhenEmpty, emptyHint, renderAction, renderCard }: {
  tags: string[];
  budget?: number;
  currency: string;
  dontGift?: string;
  limit?: number;
  compact?: boolean;
  /** в узких местах (подарок Санте) пустой блок лучше не показывать вовсе */
  hideWhenEmpty?: boolean;
  emptyHint?: ReactNode;
  renderAction?: (it: CatalogItem) => ReactNode;
  renderCard?: (it: CatalogItem, card: ReactNode) => ReactNode;
}) {
  const toast = useToast();
  const q = useCatalogFeed({ tags, budget, currency, limit });
  const [gone, setGone] = useState<Set<string>>(new Set());
  const report = useAct((id: string) => api<CatalogReportResult>(`/catalog/${id}/report`, { method: 'POST' }), {
    silent: true,
    onSuccess: () => toast(t('Спасибо! Куратор проверит карточку.'), 'ok'),
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t('Не получилось отправить жалобу'), 'error'),
  });
  const send = (id: string) => {
    setGone((s) => new Set(s).add(id));
    report.mutate(id);
  };

  const all = buildFeed(q.data?.pages, { tags, budget, currency, dontGift, gone });
  if (q.isPending) return <CardSkeleton count={compact ? 2 : 4} compact={compact} />;
  if (q.isError) {
    if (hideWhenEmpty) return null;
    return (
      <div className="notice notice-warn" role="alert">
        {t('Каталог сейчас не открылся.')}{' '}
        <button type="button" className="btn-link" onClick={() => q.refetch()}>{t('Повторить')}</button>
      </div>
    );
  }
  if (!all.length && !q.hasNextPage) {
    if (hideWhenEmpty) return null;
    return (
      <div className="cat-empty">
        <strong>{t('В каталоге пока нет подходящих подарков')}</strong>
        <p>{emptyHint ?? t('Попробуйте другие интересы или бюджет побольше. Кураторы добавляют новые карточки каждый день.')}</p>
      </div>
    );
  }
  return (
    <div className="stack-sm">
      <div className={`gc-grid ${compact ? 'is-compact' : ''}`}>
        {all.map((it, i) => {
          const card = (
            <CatalogCard item={it} currency={currency} compact={compact} onReport={() => send(it.id)} reporting={report.isPending} action={renderAction?.(it)} />
          );
          return <div key={it.id} className="gc-cell" style={{ ['--i' as string]: Math.min(i, 8) }}>{renderCard ? renderCard(it, card) : card}</div>;
        })}
      </div>
      {q.hasNextPage && (
        <button type="button" className="btn btn-ghost show-more" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
          {q.isFetchingNextPage ? t('Загружаем…') : t('Показать ещё')}
        </button>
      )}
    </div>
  );
}
