import { useState } from 'react';
import type { CatalogItem } from '../../shared/api';
import { tagTitle } from '../../shared/catalog';
import type { Recommended } from '../../shared/gifts';
import { storeOf } from '../../shared/stores';
import { money } from '../lib/format';
import { Icon } from './Icon';
import { Spinner } from './Ui';
import { PriceChip, StoreBadge, host } from './WishlistView';

const isHttp = (u?: string | null) => !!u && /^https?:\/\//i.test(u);

function QuizPhoto({ url }: { url: string | null }) {
  const [bad, setBad] = useState(false);
  if (!isHttp(url) || bad) return <div className="qp-photo qp-photo-empty" aria-hidden="true">🎁</div>;
  return (
    <div className="qp-photo">
      <img src={`/api/img?u=${encodeURIComponent(url!)}`} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />
    </div>
  );
}

/** «Почему подходит» одной строкой: по какому интересу нашли товар. */
export function whyFits(item: CatalogItem, interests: string[]): string {
  const hit = item.tags.filter((t) => interests.includes(t)).map((t) => tagTitle(t).toLowerCase());
  if (hit.length) return `по интересу: ${hit.slice(0, 2).join(', ')}`;
  return 'подходит под бюджет группы';
}

/** Крупная карточка реального товара из каталога: фото, название, цена, магазин, ссылка и чекбокс выбора. */
export function QuizProduct({ item, interests, currency, on, onToggle }: {
  item: CatalogItem;
  interests: string[];
  currency: string;
  on: boolean;
  onToggle: () => void;
}) {
  const store = storeOf(item.url);
  return (
    <label className={`qp-card ${on ? 'on' : ''}`}>
      <input type="checkbox" className="qp-check" checked={on} onChange={onToggle} aria-label={`Добавить в вишлист: ${item.title}`} />
      <QuizPhoto url={item.imageUrl} />
      <div className="qp-body">
        <div className="qp-top">
          {store ? <StoreBadge store={store} /> : <span className="chip">{item.store || host(item.url)}</span>}
          <span className="qp-mark" aria-hidden="true">{on ? <Icon name="check" size={16} /> : null}</span>
        </div>
        <strong className="qp-title">{item.title}</strong>
        <small className="qp-why">{whyFits(item, interests)}</small>
        <div className="qp-foot">
          {item.price != null && item.price > 0 ? <PriceChip price={item.price} currency={item.currency} groupCurrency={currency} /> : <span className="chip">цена не указана</span>}
          <a className="qp-link" href={item.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Открыть в магазине: ${item.title}`}>
            В магазине <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </label>
  );
}

/**
 * Последний шаг опросника: сначала реальные товары из каталога, ниже — «ещё идеи» названиями.
 * Если по интересам в каталоге пусто — понятное сообщение и общие идеи выходят на первое место.
 */
export function QuizPicks({ interests, currency, products, loading, failed, hasMore, loadingMore, onMore, onRetry, selected, onToggle, ideas, ideaSel, onToggleIdea }: {
  interests: string[];
  currency: string;
  products: CatalogItem[];
  loading: boolean;
  failed: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  onRetry: () => void;
  selected: Map<string, CatalogItem>;
  onToggle: (it: CatalogItem) => void;
  ideas: Recommended[];
  ideaSel: Set<string>;
  onToggleIdea: (id: string) => void;
}) {
  const empty = !loading && !products.length;
  return (
    <div className="stack-sm">
      {loading && <Spinner label="Ищем товары в каталоге…" />}
      {failed && !products.length && (
        <div className="notice notice-warn" role="alert">
          Каталог не открылся — пока можно выбрать общие идеи ниже.{' '}
          <button type="button" className="btn-link" onClick={onRetry}>Повторить</button>
        </div>
      )}
      {empty && !failed && (
        <div className="notice notice-info">
          <strong>В каталоге пока нет товаров под {interests.length ? 'эти интересы' : 'этот бюджет'}.</strong>{' '}
          Выберите общие идеи ниже — их можно будет заменить ссылкой на товар.
        </div>
      )}
      {products.length > 0 && (
        <ul className="qp-list" aria-label="Товары из каталога">
          {products.map((it) => (
            <li key={it.id}>
              <QuizProduct item={it} interests={interests} currency={currency} on={selected.has(it.id)} onToggle={() => onToggle(it)} />
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <button type="button" className="btn btn-ghost-paper show-more" disabled={loadingMore} onClick={onMore}>
          {loadingMore ? 'Загружаем…' : 'Показать ещё товары'}
        </button>
      )}
      {ideas.length > 0 && (
        <div className="qp-ideas">
          <h4>{products.length ? 'Ещё идеи' : 'Общие идеи'}</h4>
          <p className="muted small">Без конкретного товара — просто название и ориентир по цене.</p>
          <ul className="qp-idea-list">
            {ideas.map((r) => {
              const on = ideaSel.has(r.id);
              return (
                <li key={r.id}>
                  <label className={`qp-idea ${on ? 'on' : ''}`}>
                    <input type="checkbox" checked={on} onChange={() => onToggleIdea(r.id)} />
                    <span className="qp-idea-title">{r.title}</span>
                    <small>до {money(r.priceMax, currency)}</small>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
