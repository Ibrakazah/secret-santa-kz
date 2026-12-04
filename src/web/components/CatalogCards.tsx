import { useState, type ReactNode } from 'react';
import type { CatalogItem, CatalogReportResult } from '../../shared/api';
import { tagKind, tagTitle } from '../../shared/catalog';
import { storeOf } from '../../shared/stores';
import { api } from '../lib/api';
import { fitsBudget, notBanned, useCatalogFeed } from '../lib/catalog';
import { useAct } from '../lib/hooks';
import { Icon } from './Icon';
import { useToast } from './Toast';
import { Spinner } from './Ui';
import { PriceChip, StoreBadge, host } from './WishlistView';

const isHttp = (u?: string | null) => !!u && /^https?:\/\//i.test(u);

function Photo({ url }: { url: string | null }) {
  const [bad, setBad] = useState(false);
  if (!isHttp(url) || bad) return <div className="cat-photo cat-photo-empty" aria-hidden="true">🎁</div>;
  return (
    <div className="cat-photo">
      <img src={`/api/img?u=${encodeURIComponent(url!)}`} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />
    </div>
  );
}

/** Карточка из общего каталога: фото, магазин, цена (≈ в валюте группы), «Открыть в магазине», «Пожаловаться» и слот под своё действие. */
export function CatalogCard({ item, currency, action, onReport, reporting, compact }: {
  item: CatalogItem;
  currency: string;
  action?: ReactNode;
  onReport?: () => void;
  reporting?: boolean;
  compact?: boolean;
}) {
  const store = storeOf(item.url);
  const topics = item.tags.filter((t) => tagKind(t) === 'interest').slice(0, 2);
  return (
    <article className={`cat-card ${compact ? 'compact' : ''}`}>
      <Photo url={item.imageUrl} />
      <div className="cat-body">
        <div className="cat-top">
          {store ? <StoreBadge store={store} /> : <span className="chip">{item.store || host(item.url)}</span>}
          {onReport && (
            <button type="button" className="cat-report" aria-label={`Пожаловаться на карточку «${item.title}»`} title="Пожаловаться: неверная цена, ссылка или не подарок" disabled={reporting} onClick={onReport}>
              <Icon name="flag" size={16} />
            </button>
          )}
        </div>
        <strong className="cat-title">{item.title}</strong>
        {topics.length > 0 && !compact && <small className="cat-tags">{topics.map(tagTitle).join(' · ')}</small>}
        <div className="cat-foot">
          {item.price != null && item.price > 0 ? <PriceChip price={item.price} currency={item.currency} groupCurrency={currency} /> : <span className="chip">цена не указана</span>}
        </div>
        <div className="cat-actions">
          <a className="btn btn-sm btn-ghost-paper" href={item.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Открыть в магазине: ${item.title}`}>
            Открыть в магазине <span aria-hidden="true">↗</span>
          </a>
          {action}
        </div>
      </div>
    </article>
  );
}

/**
 * Блок «Из каталога»: одобренные карточки по тегам и бюджету. Бюджет и «что не дарить» дополнительно отсеиваются на клиенте.
 * renderCard позволяет обернуть карточку (например, чекбоксом в опроснике), renderAction — добавить кнопку («В вишлист»).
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
    onSuccess: () => toast('Спасибо! Куратор проверит карточку.', 'ok'),
    onError: (e) => toast(e instanceof Error && e.message ? e.message : 'Не получилось отправить жалобу', 'error'),
  });
  const send = (id: string) => {
    setGone((s) => new Set(s).add(id));
    report.mutate(id);
  };

  const all = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((i) => !gone.has(i.id) && fitsBudget(i, budget, currency) && notBanned(i, dontGift));
  if (q.isPending) return <Spinner label="Смотрим каталог…" />;
  if (q.isError) {
    if (hideWhenEmpty) return null;
    return (
      <div className="notice notice-warn" role="alert">
        Каталог сейчас не открылся.{' '}
        <button type="button" className="btn-link" onClick={() => q.refetch()}>Повторить</button>
      </div>
    );
  }
  if (!all.length && !q.hasNextPage) {
    if (hideWhenEmpty) return null;
    return (
      <div className="cat-empty">
        <strong>В каталоге пока нет подходящих подарков</strong>
        <p>{emptyHint ?? 'Попробуйте другие интересы или бюджет побольше. Кураторы добавляют новые карточки каждый день.'}</p>
      </div>
    );
  }
  return (
    <div className="stack-sm">
      <div className={`cat-grid ${compact ? 'compact' : ''}`}>
        {all.map((it) => {
          const card = (
            <CatalogCard item={it} currency={currency} compact={compact} onReport={() => send(it.id)} reporting={report.isPending} action={renderAction?.(it)} />
          );
          return <div key={it.id} className="cat-cell">{renderCard ? renderCard(it, card) : card}</div>;
        })}
      </div>
      {q.hasNextPage && (
        <button type="button" className="btn btn-ghost show-more" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
          {q.isFetchingNextPage ? 'Загружаем…' : 'Показать ещё'}
        </button>
      )}
    </div>
  );
}
