import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { CATEGORIES, kaspiSearch, wildberriesSearch, type Recommended } from '../../shared/gifts';
import type { SuggestedIdea } from '../../shared/ideaTemplates';
import { storeOf } from '../../shared/stores';
import { money } from '../lib/format';
import { Icon } from './Icon';

import { locale, t } from '../i18n';
/** Идея подарка в одном виде: и из встроенного списка (Recommended), и «по ответам» с сервера (SuggestedIdea). */
export type IdeaView = {
  id: string;
  title: string;
  why: string;
  priceMin: number;
  priceMax: number;
  interest: string;
  interestTitle: string;
  tint: string;
  emoji: string;
  kind: 'thing' | 'experience';
  specific: boolean;
  match: boolean;
  kaspi: string;
  wb: string;
};

const CAT = new Map(CATEGORIES.map((c) => [c.id, c] as const));

export function toIdeaView(r: Recommended | SuggestedIdea): IdeaView {
  if ('category' in r) {
    return {
      id: r.id, title: r.title, why: r.why, priceMin: r.priceMin, priceMax: r.priceMax, interest: r.category.id, interestTitle: r.category.title,
      tint: r.category.tint, emoji: r.emoji, kind: r.kind, specific: false, match: r.match, kaspi: kaspiSearch(r.q), wb: wildberriesSearch(r.q),
    };
  }
  const c = CAT.get(r.interest);
  return {
    id: r.id, title: r.title, why: r.why, priceMin: r.priceMin, priceMax: r.priceMax, interest: r.interest, interestTitle: c?.title ?? t('Идея'),
    tint: c?.tint ?? '#7a6a5a', emoji: r.emoji, kind: r.kind, specific: r.specific, match: false, kaspi: r.links.kaspi, wb: r.links.wildberries,
  };
}

// ---------- значок идеи: набор P2 (ideaIcons / pickIdeaIcon), пока его нет — буква-марка ----------
// Подключаем через glob: пока файлов P2 нет, сборка не падает и показывается буква-марка (DESIGN-BRIEF 4.3, п. 5).
type IconProps = { name: string; size?: number; title?: string };
type IconsMod = { IdeaIcon?: ComponentType<IconProps>; default?: ComponentType<IconProps> };
type PickMod = { pickIdeaIcon?: (title: string, category?: string | null) => string };
const iconMods = import.meta.glob<IconsMod>('./ideaIcons.tsx', { eager: true });
const pickMods = import.meta.glob<PickMod>('../lib/ideaIcon.ts', { eager: true });
const IconSet: ComponentType<IconProps> | undefined = Object.values(iconMods).map((m) => m.IdeaIcon ?? m.default).find(Boolean);
const pickIcon = Object.values(pickMods).map((m) => m.pickIdeaIcon).find(Boolean);

/** Значок категории (ключ из набора P2) для плиток «Интересы». */
const CATEGORY_ICON: Record<string, string> = {
  coffee: 'mug', books: 'book', games: 'gamepad', sport: 'star', travel: 'backpack', home: 'lamp', art: 'brush',
  music: 'headphones', tech: 'powerbank', food: 'chocolate', plants: 'plant', beauty: 'cream', photo: 'camera',
};

export function fnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Оттенок и наклон значка по названию: весь цветовой круг, подложка всегда смешивается с бумагой (пастель). */
export function ideaTint(title: string): CSSProperties {
  const h = fnv1a(title.toLowerCase());
  return { ['--tint' as string]: `hsl(${h % 360} 45% 55%)`, ['--r' as string]: `${((h >>> 8) % 9) - 4}deg` };
}

/** Значок идеи по названию. Без значка в наборе — буква-марка с зубчатым краем. */
export function IdeaGlyph({ title, category, size = 64 }: { title: string; category?: string | null; size?: number }) {
  const key = pickIcon?.(title, category);
  if (IconSet && key) return <span className="gc-glyph" style={{ width: size, height: size }}><IconSet name={key} size={size} /></span>;
  return <LetterStamp text={title} size={size} />;
}

/** Значок интереса для плиток-фильтров. */
export function CategoryGlyph({ id, title, size = 28 }: { id: string; title: string; size?: number }) {
  const key = CATEGORY_ICON[id];
  if (IconSet && key) return <span className="gc-glyph" style={{ width: size, height: size }}><IconSet name={key} size={size} /></span>;
  return <LetterStamp text={title} size={size} />;
}

function LetterStamp({ text, size }: { text: string; size: number }) {
  return (
    <span className="gc-stamp" style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">
      {(text.trim().charAt(0) || '·').toLocaleUpperCase(locale())}
    </span>
  );
}

// ---------- общие части карточек ----------

/** Нейтральная плашка магазина с точкой фирменного цвета (Kaspi, Wildberries… — без цветных заливок). */
export function ShopTag({ url, fallback }: { url: string; fallback?: string | null }) {
  const s = storeOf(url);
  let name = s ? t(s.name) : fallback ?? '';
  if (!name) {
    try { name = new URL(url).hostname.replace(/^www\./, ''); } catch { name = t('Магазин'); }
  }
  return (
    <span className="gc-shop">
      <i style={{ background: s?.color ?? 'var(--ink-3)' }} aria-hidden="true" />
      {name}
    </span>
  );
}

/** Круглая кнопка «Хочу» 44×44; в состоянии «добавлено» зелёная с галочкой. */
export function WantButton({ title, added, pending, onClick }: { title: string; added: boolean; pending?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`gc-wantbtn ${added ? 'is-added' : ''}`}
      disabled={added || pending}
      onClick={onClick}
      aria-label={added ? t('В вишлисте: {title}', { title }) : t('Добавить в вишлист: {title}', { title })}
      title={added ? t('В вашем вишлисте') : t('Хочу')}
    >
      <Icon name={added ? 'check' : 'plus'} size={22} />
    </button>
  );
}

/** Фото товара: через наш прокси (прямого пути нет: CSP сайта запрещает чужие img-src) → значок идеи. Показывается целиком (contain). */
export function CardPhoto({ url, title, category }: { url: string | null; title: string; category?: string | null; /** устарело, ничего не делает */ direct?: boolean }) {
  return <PhotoInner key={url ?? ''} url={url} title={title} category={category} />;
}

const isHttp = (u?: string | null) => !!u && /^https?:\/\//i.test(u);

function PhotoInner({ url, title, category }: { url: string | null; title: string; category?: string | null }) {
  const [stage, setStage] = useState<'proxy' | 'retry' | 'failed'>(isHttp(url) ? 'proxy' : 'failed');
  const [loaded, setLoaded] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth > 0) setLoaded(true);
  }, [stage]);
  if (stage === 'failed' || !url) {
    return (
      <span className="gc-ph" aria-hidden="true">
        <span className="gc-badge"><IdeaGlyph title={title} category={category} size={64} /></span>
      </span>
    );
  }
  return (
    <>
      {!loaded && <span className="gc-skel" aria-hidden="true" />}
      <img
        key={stage}
        ref={img}
        className={loaded ? 'is-loaded' : ''}
        src={`/api/img?u=${encodeURIComponent(url)}${stage === 'retry' ? '&r=1' : ''}`}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        // одна повторная попытка: прокси иногда не успевает за медленным магазином
        onError={() => setStage((st) => (st === 'proxy' ? 'retry' : 'failed'))}
      />
    </>
  );
}

/** Скелет карточки витрины: фото-квадрат и две строки. */
export function CardSkeleton({ count = 2, compact = false }: { count?: number; compact?: boolean }) {
  return (
    <div className={`gc-grid ${compact ? 'is-compact' : ''}`} role="status" aria-label={t('Загружаем подарки')}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`gc gc-sk ${compact ? 'gc-compact' : ''}`} aria-hidden="true">
          <div className="gc-photo"><span className="gc-skel" /></div>
          <div className="gc-body">
            <span className="gc-skel-line" />
            <span className="gc-skel-line short" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Бант на фото выбранной карточки (вишлист / опросник). */
export function SelectedBow() {
  return <span className="gc-bow" aria-hidden="true"><Icon name="gift" size={14} /></span>;
}

/** Круглая отметка выбора в углу карточки-чекбокса. */
export function SelectMark({ on }: { on: boolean }) {
  return <span className={`gc-mark ${on ? 'is-on' : ''}`} aria-hidden="true"><Icon name={on ? 'check' : 'plus'} size={on ? 18 : 16} /></span>;
}

/** Цена идеи: «до 10 000 ₸» или точная сумма, если вилки нет. */
function ideaPrice(v: IdeaView, currency: string) {
  return v.priceMin >= v.priceMax ? money(v.priceMax, currency) : t('до {sum}', { sum: money(v.priceMax, currency) });
}

/**
 * Карточка идеи подарка (без ссылки на товар) — витрина по 3.1: значок на подложке-тинте, ленточка категории, цена-чип,
 * «Найти в Kaspi ↗», слот action — круглая кнопка «Хочу» в углу. compact — строка 104px для листов; selected/onToggle — карточка-чекбокс.
 */
export function GiftCard({ r, currency, action, compact, selected, onToggle }: {
  r: Recommended | SuggestedIdea;
  currency: string;
  action?: ReactNode;
  compact?: boolean;
  /** режим выбора (опросник): карточка целиком — чекбокс */
  selected?: boolean;
  onToggle?: () => void;
}) {
  const v = toIdeaView(r);
  const selectable = !!onToggle;
  const inner = (
    <>
      <div className="gc-photo gc-photo-idea">
        <span className="gc-badge"><IdeaGlyph title={v.title} category={v.interest} size={compact ? 48 : 64} /></span>
        {selectable && <SelectMark on={!!selected} />}
        {!selectable && action && <span className="gc-want">{action}</span>}
        {selected && !compact && <SelectedBow />}
      </div>
      <div className="gc-body">
        <small className="gc-kicker">{t(v.interestTitle)}{v.kind === 'experience' ? ` · ${t('впечатление')}` : ''}</small>
        <strong className="gc-title">{t(v.title)}</strong>
        {!compact && <p className="gc-why">{t(v.why)}</p>}
        <div className="gc-meta">
          <span className="gc-price">{ideaPrice(v, currency)}</span>
          {v.specific && <span className="gc-note">{t('по ответам')}</span>}
        </div>
        <div className="gc-links">
          <a href={v.kaspi} target="_blank" rel="noopener noreferrer nofollow" aria-label={t('Найти в Kaspi: {title}', { title: t(v.title) })}>{t('Найти в Kaspi')} <span aria-hidden="true">↗</span></a>
          {!compact && <a href={v.wb} target="_blank" rel="noopener noreferrer nofollow" aria-label={t('Найти на Wildberries: {title}', { title: t(v.title) })}>Wildberries <span aria-hidden="true">↗</span></a>}
        </div>
      </div>
    </>
  );
  const cls = `gc gc-idea ${compact ? 'gc-compact' : ''} ${selectable ? 'is-selectable' : ''} ${selected ? 'is-on' : ''} ${!selectable && action ? 'has-want' : ''}`;
  const style = { ...ideaTint(v.title), ['--cat' as string]: v.tint };
  if (selectable) {
    return (
      <label className={cls} style={style}>
        <input type="checkbox" className="gc-check" checked={!!selected} onChange={onToggle} aria-label={t('Добавить в вишлист: {title}', { title: t(v.title) })} />
        {inner}
      </label>
    );
  }
  return <article className={cls} style={style}>{inner}</article>;
}
