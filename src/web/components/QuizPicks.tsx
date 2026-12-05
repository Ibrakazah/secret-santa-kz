import type { ReactNode } from 'react';
import type { CatalogItem } from '../../shared/api';
import type { SuggestedIdea } from '../../shared/ideaTemplates';
import { money } from '../lib/format';
import { storeOf } from '../../shared/stores';
import { GiftSkeleton } from './GiftParts';
import { IdeaGlyph, ideaTint } from './GiftCard';
import { whyFits } from './GiftProductCard';
import { Icon } from './Icon';
import { PriceChip, Thumb, host } from './WishlistView';

import { t } from '../i18n';
export { whyFits };

/** Название без артикулов («… 1234567»), с заглавной буквы. */
const cleanTitle = (t: string) => {
  const c = t.replace(/\s[\d_]{6,}\S*/g, '').replace(/\s+/g, ' ').trim();
  return c ? c.charAt(0).toUpperCase() + c.slice(1) : t;
};

/** Компактная карточка 3.1: фото 104px слева, отметка выбора на фото, тело справа. Вся строка — чекбокс. */
function PickRow({ on, onToggle, label, photo, children }: {
  on: boolean;
  onToggle: () => void;
  label: string;
  photo: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className={`qp-row ${on ? 'on' : ''}`}>
      <input type="checkbox" className="qp-check" checked={on} onChange={onToggle} aria-label={t('Добавить в вишлист: {label}', { label })} />
      <span className="qp-row-photo">
        {photo}
        <span className="qp-mark" aria-hidden="true">
          <Icon name={on ? 'check' : 'plus'} size={18} />
        </span>
      </span>
      <span className="qp-row-body">{children}</span>
    </label>
  );
}

/** Карточка реального товара из каталога с чекбоксом выбора. */
export function QuizProduct({ item, interests, currency, on, onToggle }: {
  item: CatalogItem;
  interests: string[];
  currency: string;
  on: boolean;
  onToggle: () => void;
}) {
  const store = storeOf(item.url);
  const title = cleanTitle(item.title);
  return (
    <PickRow on={on} onToggle={onToggle} label={title} photo={<Thumb url={item.imageUrl} title={title} className="qp-thumb" />}>
      <strong className="qp-title">{title}</strong>
      <span className="qp-meta">
        {item.price != null && item.price > 0 && <PriceChip price={item.price} currency={item.currency} groupCurrency={currency} />}
        <span className="qp-shop">{store ? t(store.name) : item.store || host(item.url)}</span>
      </span>
      <small className="qp-why">{whyFits(item, interests)}</small>
      <a className="qp-link" href={item.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={t('Открыть в магазине: {title}', { title })} onClick={(e) => e.stopPropagation()}>
        {t('В магазине')} <span aria-hidden="true">↗</span>
      </a>
    </PickRow>
  );
}

/** Идея без конкретного товара: значок вместо фото, цена-ориентир. */
function QuizIdea({ idea, currency, on, onToggle }: { idea: SuggestedIdea; currency: string; on: boolean; onToggle: () => void }) {
  const price = idea.priceMin === idea.priceMax ? money(idea.priceMax, currency) : `${money(idea.priceMin, currency).replace(/\s\S+$/, '')}–${money(idea.priceMax, currency)}`;
  return (
    <PickRow on={on} onToggle={onToggle} label={t(idea.title)} photo={<span className="qp-glyph" style={ideaTint(idea.title)}><IdeaGlyph title={idea.title} category={idea.interest} size={72} /></span>}>
      <strong className="qp-title">{t(idea.title)}</strong>
      <span className="qp-meta">
        <span className="chip chip-gold">{price}</span>
        {idea.specific && <span className="qp-shop">{t('по ответам')}</span>}
      </span>
      <small className="qp-why">{t(idea.why)}</small>
    </PickRow>
  );
}

/**
 * Подборка в конце опросника: сначала конкретные идеи по ответам, затем реальные товары из каталога,
 * ниже — «ещё идеи» названиями. Если по интересам в каталоге пусто — понятное сообщение, и идеи выходят на первое место.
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
  ideas: SuggestedIdea[];
  ideaSel: Set<string>;
  onToggleIdea: (idea: SuggestedIdea) => void;
}) {
  const empty = !loading && !products.length;
  const specific = ideas.filter((i) => i.specific);
  const general = ideas.filter((i) => !i.specific);
  return (
    <div className="stack-sm">
      {specific.length > 0 && (
        <div className="qp-ideas qp-specific">
          <h4>{t('По вашим ответам')}</h4>
          <p className="muted small">{t('Конкретные вещи, которые вы описали, — Санта сразу поймёт, что искать.')}</p>
          <ul className="qp-rows">
            {specific.map((r) => (
              <li key={r.id}>
                <QuizIdea idea={r} currency={currency} on={ideaSel.has(r.id)} onToggle={() => onToggleIdea(r)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {loading && <GiftSkeleton count={2} compact />}
      {failed && !products.length && (
        <div className="notice notice-warn" role="alert">
          {t('Каталог не открылся — пока можно выбрать идеи ниже.')}{' '}
          <button type="button" className="btn-link" onClick={onRetry}>{t('Повторить')}</button>
        </div>
      )}
      {empty && !failed && (
        <div className="notice notice-info">
          <strong>{interests.length ? t('В каталоге пока нет товаров под эти интересы.') : t('В каталоге пока нет товаров под этот бюджет.')}</strong>{' '}
          {t('Выберите идеи ниже — их можно будет заменить ссылкой на товар.')}
        </div>
      )}
      {products.length > 0 && (
        <div className="qp-ideas">
          <h4>{t('Товары из каталога')}</h4>
          <ul className="qp-rows" aria-label={t('Товары из каталога')}>
            {products.map((it) => (
              <li key={it.id}>
                <QuizProduct item={it} interests={interests} currency={currency} on={selected.has(it.id)} onToggle={() => onToggle(it)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {hasMore && (
        <button type="button" className="btn btn-ghost-paper show-more" disabled={loadingMore} onClick={onMore}>
          {loadingMore ? t('Загружаем…') : t('Показать ещё товары')}
        </button>
      )}
      {general.length > 0 && (
        <div className="qp-ideas">
          <h4>{products.length || specific.length ? t('Ещё идеи') : t('Общие идеи')}</h4>
          <p className="muted small">{t('Без конкретного товара — название и ориентир по цене. Ссылку на товар можно добавить потом.')}</p>
          <ul className="qp-rows">
            {general.map((r) => (
              <li key={r.id}>
                <QuizIdea idea={r} currency={currency} on={ideaSel.has(r.id)} onToggle={() => onToggleIdea(r)} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
