import { useEffect, useRef, useState } from 'react';
import type { CatalogItem } from '../../shared/api';
import { money } from '../lib/format';
import { GiftPlaceholder } from './GiftIcon';

import { locale, t } from '../i18n';
const isHttp = (u?: string | null) => !!u && /^https?:\/\//i.test(u);

/**
 * Фото товара: только через наш прокси /api/img (чужой магазин не видит IP Санты; CSP сайта запрещает чужие img-src, прямой путь
 * не работал бы на проде). Прокси определяет тип по сигнатуре файла, поэтому фото Alser/Halyk (binary/octet-stream) тоже грузятся.
 * Не загрузилось — красивая заглушка со значком по названию. Пока грузится — мерцающий скелетон.
 */
export function GiftPhoto({ url, title, category, className = '' }: {
  url: string | null;
  title: string;
  category?: string | null;
  /** устарело: прямого пути нет (CSP), параметр ничего не делает */
  direct?: boolean;
  className?: string;
}) {
  return <PhotoInner key={url ?? ''} url={url} title={title} category={category} className={className} />;
}

function PhotoInner({ url, title, category, className }: { url: string | null; title: string; category?: string | null; className: string }) {
  const [stage, setStage] = useState<'proxy' | 'retry' | 'failed'>(isHttp(url) ? 'proxy' : 'failed');
  const [loaded, setLoaded] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // картинка могла загрузиться из кеша до того, как React повесил onLoad
  useEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth > 0) setLoaded(true);
  }, [stage]);
  if (stage === 'failed' || !url) return <div className={`gphoto ${className}`}><GiftPlaceholder title={title} category={category} /></div>;
  const src = `/api/img?u=${encodeURIComponent(url)}${stage === 'retry' ? '&r=1' : ''}`;
  return (
    <div className={`gphoto ${loaded ? 'is-loaded' : 'is-loading'} ${className}`}>
      {!loaded && <span className="gphoto-skel shimmer" aria-hidden="true" />}
      <img
        key={stage}
        ref={img}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        // одна повторная попытка: прокси иногда не успевает за медленным магазином
        onError={() => setStage((st) => (st === 'proxy' ? 'retry' : 'failed'))}
      />
    </div>
  );
}

/** Ленточка-уголок: «Новинка» — проверена за последнюю неделю, «Хит» — совпало несколько интересов, иначе «Из каталога». */
export function ribbonFor(item: Pick<CatalogItem, 'matched' | 'checkedAt'>): { label: string; kind: 'new' | 'hit' | 'cat' } {
  if (item.matched >= 2) return { label: t('Хит'), kind: 'hit' };
  const at = item.checkedAt ? Date.parse(item.checkedAt) : NaN;
  if (Number.isFinite(at) && Date.now() - at < 7 * 86_400_000) return { label: t('Новинка'), kind: 'new' };
  return { label: t('Из каталога'), kind: 'cat' };
}

export function GiftRibbon({ label, kind = 'cat' }: { label: string; kind?: 'new' | 'hit' | 'cat' | 'idea' | 'special' }) {
  return <span className={`gribbon gribbon-${kind}`}>{label}</span>;
}

/** Золотая плашка цены. Цены всегда в тенге (чужая валюта пересчитывается с «≈»). */
export function GiftPrice({ price, currency }: { price: number | null; currency?: string | null }) {
  if (price == null || price <= 0) return <span className="gprice gprice-none">{t('цена не указана')}</span>;
  return <span className="gprice">{money(price, currency)}</span>;
}

/** Диапазон цены для идеи без конкретного товара: «5 000–12 000 ₸». */
export function GiftPriceRange({ min, max }: { min: number; max: number }) {
  const nf = new Intl.NumberFormat(locale());
  return <span className="gprice">{min >= max ? `${nf.format(max)} ₸` : `${nf.format(min)}–${nf.format(max)} ₸`}</span>;
}

/** Декоративные искры на углу карточки. */
export function GiftSparks() {
  return (
    <span className="gsparks" aria-hidden="true">
      <i>✦</i>
      <i>❄</i>
    </span>
  );
}

/** Скелетон карточки, пока каталог грузится. */
export function GiftSkeleton({ count = 3, compact = false }: { count?: number; compact?: boolean }) {
  return (
    <div className={`gcard-grid ${compact ? 'compact' : ''}`} role="status" aria-label={t('Загружаем подарки')}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`gcard gcard-skel ${compact ? 'compact' : ''}`} aria-hidden="true">
          <div className="gphoto"><span className="gphoto-skel shimmer" /></div>
          <div className="gcard-body">
            <span className="shimmer-line short" />
            <span className="shimmer-line" />
            <span className="shimmer-line" style={{ width: '70%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}
