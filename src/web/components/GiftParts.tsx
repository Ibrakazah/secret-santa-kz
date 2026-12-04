import { useEffect, useRef, useState } from 'react';
import type { CatalogItem } from '../../shared/api';
import { money } from '../lib/format';
import { GiftPlaceholder } from './GiftIcon';

const isHttp = (u?: string | null) => !!u && /^https?:\/\//i.test(u);

/**
 * Фото товара. Порядок: через наш прокси /api/img (чужой магазин не видит IP Санты) → при ошибке для карточек каталога
 * (адреса из проверенного куратором каталога, не из вишлиста) пробуем напрямую без Referer → красивая заглушка со значком по названию.
 * Пока грузится — мерцающий скелетон. Почему не грузилось: часть магазинов отдаёт картинки с неверным Content-Type
 * (Alser: binary/octet-stream), а наш прокси такие отбрасывает; браузер же такой файл спокойно показывает.
 */
export function GiftPhoto({ url, title, category, direct = false, className = '' }: {
  url: string | null;
  title: string;
  category?: string | null;
  /** разрешить запасной путь напрямую (только для каталога) */
  direct?: boolean;
  className?: string;
}) {
  return <PhotoInner key={url ?? ''} url={url} title={title} category={category} direct={direct} className={className} />;
}

function PhotoInner({ url, title, category, direct, className }: { url: string | null; title: string; category?: string | null; direct: boolean; className: string }) {
  const [stage, setStage] = useState<'proxy' | 'direct' | 'failed'>(isHttp(url) ? 'proxy' : 'failed');
  const [loaded, setLoaded] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // картинка могла загрузиться из кеша до того, как React повесил onLoad
  useEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth > 0) setLoaded(true);
  }, [stage]);
  if (stage === 'failed' || !url) return <div className={`gphoto ${className}`}><GiftPlaceholder title={title} category={category} /></div>;
  const src = stage === 'proxy' ? `/api/img?u=${encodeURIComponent(url)}` : url;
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
        onError={() => setStage(stage === 'proxy' && direct ? 'direct' : 'failed')}
      />
    </div>
  );
}

/** Ленточка-уголок: «Новинка» — проверена за последнюю неделю, «Хит» — совпало несколько интересов, иначе «Из каталога». */
export function ribbonFor(item: Pick<CatalogItem, 'matched' | 'checkedAt'>): { label: string; kind: 'new' | 'hit' | 'cat' } {
  if (item.matched >= 2) return { label: 'Хит', kind: 'hit' };
  const t = item.checkedAt ? Date.parse(item.checkedAt) : NaN;
  if (Number.isFinite(t) && Date.now() - t < 7 * 86_400_000) return { label: 'Новинка', kind: 'new' };
  return { label: 'Из каталога', kind: 'cat' };
}

export function GiftRibbon({ label, kind = 'cat' }: { label: string; kind?: 'new' | 'hit' | 'cat' | 'idea' | 'special' }) {
  return <span className={`gribbon gribbon-${kind}`}>{label}</span>;
}

/** Золотая плашка цены. Цены всегда в тенге (чужая валюта пересчитывается с «≈»). */
export function GiftPrice({ price, currency }: { price: number | null; currency?: string | null }) {
  if (price == null || price <= 0) return <span className="gprice gprice-none">цена не указана</span>;
  return <span className="gprice">{money(price, currency)}</span>;
}

/** Диапазон цены для идеи без конкретного товара: «5 000–12 000 ₸». */
export function GiftPriceRange({ min, max }: { min: number; max: number }) {
  const nf = new Intl.NumberFormat('ru-RU');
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
    <div className={`gcard-grid ${compact ? 'compact' : ''}`} role="status" aria-label="Загружаем подарки">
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
