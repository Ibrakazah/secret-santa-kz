import { useEffect, useRef, useState } from 'react';
import { convert } from '../../shared/stores';
import { useQueryClient } from '@tanstack/react-query';
import type { UnfurlResult, WishItem, Wishlist } from '../../shared/api';
import { parseShareText } from '../../shared/share';
import { api, errMsg } from '../lib/api';
import { createSerialSaver } from '../lib/serialSaver';
import { useAct, useWishlist } from '../lib/hooks';
import { Empty, ErrorBox, Spinner } from '../components/Ui';
import { Illu, IlluWishlist } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { ConfirmSheet, Sheet } from '../components/Sheet';
import { ItemBody, PriceChip, StoreBadge, Thumb } from '../components/WishlistView';
import { FEATURED_STORES, storeById, storeOf } from '../../shared/stores';
import { Link } from 'react-router-dom';
import { WishQuiz } from './WishQuiz';
import { Confetti } from '../components/Confetti';
import { useToast } from '../components/Toast';
import { amountInput, plural, priceNoteText } from '../lib/format';

import { locale, t } from '../i18n';
const isHttp = (u: string) => /^https?:\/\/\S+\.\S+/i.test(u.trim());

const SOURCE_NOTE: Record<string, string> = {
  api: t('Нашли в каталоге магазина'),
  page: t('Нашли карточку товара'),
};

/** Что парсер достал по ссылке: фото, название, цена, магазин и откуда данные. */
function ProductPreview(p: {
  found: UnfurlResult | null;
  url: string;
  title: string;
  imageUrl: string | null;
  price: number | null;
  currency: string | null;
  groupCurrency: string;
  onDropImage: () => void;
}) {
  const store = storeOf(p.url);
  const f = p.found;
  const geo = f?.source === 'url';
  return (
    <div className={`product-preview wish-tag ${geo ? 'partial' : ''}`}>
      <Thumb url={p.imageUrl} title={p.title || f?.title || undefined} />
      <div className="item-body">
        <div className="item-meta">
          {store && <StoreBadge store={store} />}
          {f?.source && f.source !== 'url' && (
            <small className="found-ok">
              <Icon name="check" size={14} /> {SOURCE_NOTE[f.source]}
            </small>
          )}
        </div>
        <strong>{p.title || f?.title || t('Без названия')}</strong>
        {p.price != null && p.price > 0 && <PriceChip price={p.price} currency={p.currency ?? p.groupCurrency} groupCurrency={p.groupCurrency} />}
        {f?.priceNote && <small className="muted">{t('Цена {note} — проверьте на сайте.', { note: priceNoteText(f.priceNote) })}</small>}
        {geo &&
          (store?.id === 'kaspi' ? (
            <small className="muted">
              {t('Kaspi не отдаёт карточку серверам за пределами Казахстана, поэтому название взяли из ссылки. Чтобы подтянуть точное название и цену — нажмите «Поделиться» в приложении Kaspi и вставьте сюда текст целиком.')}
            </small>
          ) : (
            <small className="muted">{store ? t('{name} не отдал карточку товара — название взяли из ссылки, проверьте его.', { name: t(store.name) }) : t('Магазин не отдал карточку товара — название взяли из ссылки, проверьте его.')}</small>
          ))}
        {p.imageUrl && (
          <button type="button" className="btn btn-link-danger btn-xs" onClick={p.onDropImage}>
            {t('Убрать фото')}
          </button>
        )}
      </div>
    </div>
  );
}

/*
 * Черновик нового желания живёт в sessionStorage по группе: шторку легко закрыть случайно («Назад», тап мимо, Esc),
 * и набранное не должно пропадать. Чистим после сохранения и по явной «Отмене». Правка готового желания черновик
 * не трогает и им не перетирается.
 */
type WishDraft = {
  title: string;
  comment: string;
  url: string;
  imageUrl: string | null;
  price: string;
  currency: string | null;
  found: UnfurlResult | null;
  lastFetched: string;
  titleTouched: boolean;
  imageTouched: boolean;
  priceTouched: boolean;
  /** название/цена пришли из превью товара (а не набраны руками) — уходят вместе со стёртой ссылкой */
  titleAuto?: boolean;
  priceAuto?: boolean;
};
const draftKey = (groupId: string) => `wish-draft:${groupId}`;
function readDraft(groupId: string): WishDraft | null {
  try {
    const raw = sessionStorage.getItem(draftKey(groupId));
    return raw ? (JSON.parse(raw) as WishDraft) : null;
  } catch {
    return null;
  }
}
function writeDraft(groupId: string, d: WishDraft | null) {
  try {
    if (d && (d.title.trim() || d.comment.trim() || d.url.trim() || d.price || d.imageUrl)) sessionStorage.setItem(draftKey(groupId), JSON.stringify(d));
    else sessionStorage.removeItem(draftKey(groupId));
  } catch {
    /* приватный режим без хранилища — черновик просто не переживёт закрытие */
  }
}

function ItemEditor({ groupId, item, onClose, groupCurrency, budget }: { groupId: string; item: WishItem | 'new' | null; onClose: () => void; groupCurrency: string; budget: number }) {
  const editing = item && item !== 'new' ? item : null;
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [url, setUrl] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const lastFetched = useRef('');
  const titleTouched = useRef(false);
  // фото и цену считаем «своими», только если человек сам их правил в этом окне: иначе они принадлежат прошлой ссылке
  const imageTouched = useRef(false);
  const priceTouched = useRef(false);
  // название и цена подставлены из найденного товара (или текста «Поделиться») и с тех пор не правились руками
  const titleAuto = useRef(false);
  const priceAuto = useRef(false);
  const [titleOpen, setTitleOpen] = useState(false);

  useEffect(() => {
    if (!item) return;
    const draft = editing ? null : readDraft(groupId);
    setTitle(editing?.title ?? draft?.title ?? '');
    setComment(editing?.comment ?? draft?.comment ?? '');
    setUrl(editing?.url ?? draft?.url ?? '');
    setImageUrl(editing ? editing.imageUrl ?? null : draft?.imageUrl ?? null);
    setPrice(editing ? (editing.price != null ? String(editing.price) : '') : draft?.price ?? '');
    setCurrency(editing ? editing.currency ?? null : draft?.currency ?? null);
    // в черновике нет найденного товара (закрыли, пока искали) — пусть ссылка разберётся заново
    lastFetched.current = editing?.url ?? (draft?.found ? draft.lastFetched : '');
    // при правке готового желания название тоже не «своё», пока его не трогали в этом окне:
    // вставили ссылку на другой товар — название сменится вместе с фото и ценой
    titleTouched.current = !!draft?.titleTouched;
    imageTouched.current = !!draft?.imageTouched;
    priceTouched.current = !!draft?.priceTouched;
    titleAuto.current = !!draft?.titleAuto;
    priceAuto.current = !!draft?.priceAuto;
    fromShare.current = false;
    setTitleOpen(!editing);
    setFound(draft?.found ?? null);
    reqSeq.current++; // ответ запроса из прошлого открытия окна больше не нужен
    setFetching(false);
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps -- заполняем форму один раз на открытие карточки

  const [found, setFound] = useState<UnfurlResult | null>(null);
  const fromShare = useRef(false);
  const reqSeq = useRef(0);
  const unfurl = async (raw: string) => {
    const u = raw.trim();
    if (!isHttp(u) || u === lastFetched.current) return;
    lastFetched.current = u;
    // ссылка сменилась: данные прошлого товара (фото, цена, пометка «нашли») больше не относятся к новому
    setFound(null);
    if (!imageTouched.current) setImageUrl(null);
    if (!priceTouched.current && !fromShare.current) {
      setPrice('');
      setCurrency(null);
      priceAuto.current = false;
    }
    setFetching(true);
    const my = ++reqSeq.current;
    try {
      const r = await api<UnfurlResult>('/unfurl', { body: { url: u } });
      if (my !== reqSeq.current) return; // ссылку уже сменили — этот ответ про старый товар
      // догадка по адресу хуже, чем название из текста «Поделиться» — его не перетираем
      if (r.partial && fromShare.current) return;
      setFound(r);
      if (r.title && !titleTouched.current) {
        titleAuto.current = true;
        setTitle(r.title);
      }
      if (r.imageUrl && !imageTouched.current) setImageUrl(r.imageUrl);
      if (r.price != null && !priceTouched.current) {
        priceAuto.current = true;
        setPrice(String(r.price));
        setCurrency(r.currency);
      }
    } catch {
      /* тихо: остаётся ручной ввод */
    } finally {
      if (my === reqSeq.current) setFetching(false);
    }
  };

  // ссылку набрали руками: разбираем после паузы в наборе, не дожидаясь ухода из поля
  // (только ссылка на страницу, а не голый домен: каждый запрос тратит часовой лимит разбора)
  useEffect(() => {
    const u = url.trim();
    if (!item || !isHttp(u) || u === lastFetched.current) return;
    try {
      const p = new URL(u);
      if (!p.hostname.includes('.') || p.pathname.replace(/\/+$/, '').length < 4) return;
    } catch {
      return;
    }
    const t = setTimeout(() => unfurl(u), 1500);
    return () => clearTimeout(t);
  }, [url, item]); // eslint-disable-line react-hooks/exhaustive-deps -- unfurl замыкает свежие ref, дебаунс держим по url

  // черновик пишем только для нового желания; на открытии шторки поля ещё старые, но и не меняются — эффект не сработает
  useEffect(() => {
    if (item !== 'new') return;
    writeDraft(groupId, {
      title,
      comment,
      url,
      imageUrl,
      price,
      currency,
      found,
      lastFetched: lastFetched.current,
      titleTouched: titleTouched.current,
      imageTouched: imageTouched.current,
      priceTouched: priceTouched.current,
      titleAuto: titleAuto.current,
      priceAuto: priceAuto.current,
    });
  }, [title, comment, url, imageUrl, price, currency, found]); // eslint-disable-line react-hooks/exhaustive-deps -- пишем по правке полей

  const hasPreview = !fetching && !!(found || imageUrl);

  const save = useAct(
    () => {
      const body = {
        title: title.trim(),
        comment: comment.trim() || null,
        // превью показано по lastFetched: если поле почему-то пустое, сохраняем ссылку, с которой нашли товар
        url: url.trim() || (found && isHttp(lastFetched.current) ? lastFetched.current : null),
        imageUrl,
        price: price ? Math.round(Number(price)) : null,
        currency: price ? currency ?? groupCurrency : null,
      };
      return editing
        ? api<WishItem>(`/groups/${groupId}/wishlist/items/${editing.id}`, { method: 'PATCH', body })
        : api<WishItem>(`/groups/${groupId}/wishlist/items`, { body });
    },
    {
      invalidate: [['wishlist', groupId]],
      onSuccess: () => {
        if (!editing) writeDraft(groupId, null);
        onClose();
      },
    },
  );
  const saveBtn = (
    <button type="submit" form="wish-form" className="btn btn-primary btn-block" disabled={!title.trim() || save.isPending || fetching}>
      {save.isPending ? t('Сохраняем…') : fetching ? t('Ищем товар…') : t('Сохранить')}
    </button>
  );

  return (
    <Sheet
      open={!!item}
      onClose={onClose}
      title={editing ? t('Изменить желание') : t('Новое желание')}
      footer={
        editing ? (
          saveBtn
        ) : (
          <div className="row-btns">
            <button
              type="button"
              className="btn btn-ghost-paper"
              disabled={save.isPending}
              onClick={() => {
                // явная отмена — черновик больше не нужен (случайное закрытие его сохраняет)
                reqSeq.current++;
                writeDraft(groupId, null);
                onClose();
              }}
            >
              {t('Отмена')}
            </button>
            {saveBtn}
          </div>
        )
      }
    >
      <form
        id="wish-form"
        className="stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() && !fetching) save.mutate();
        }}
      >
        <label className="field">
          <span>{t('Ссылка на товар (необязательно)')}</span>
          <small className="muted">{t('Вставьте ссылку — сами найдём фото, название и цену. Подходит и весь текст из кнопки «Поделиться».')}</small>
          <input
            className="input"
            type="url"
            inputMode="url"
            value={url}
            placeholder="https://…"
            onChange={(e) => {
              fromShare.current = false;
              setUrl(e.target.value);
              // ссылку стёрли сами — товар по ней больше не «наш», и при сохранении её не подставляем;
              // вместе с ней уходит всё, что пришло из превью: фото, цена и название, если их не правили руками
              if (!e.target.value.trim()) {
                reqSeq.current++; // ответ на запрос по стёртой ссылке не должен вернуть превью
                setFetching(false);
                setFound(null);
                lastFetched.current = '';
                setImageUrl(null);
                if (priceAuto.current) {
                  priceAuto.current = false;
                  priceTouched.current = false;
                  setPrice('');
                  setCurrency(null);
                }
                if (titleAuto.current && !titleTouched.current) {
                  titleAuto.current = false;
                  setTitle('');
                }
              }
            }}
            onPaste={(e) => {
              const t = e.clipboardData.getData('text');
              const shared = parseShareText(t);
              // вставили целиком текст «Поделиться» из приложения магазина: берём из него ссылку, название и цену
              if (shared && t.trim() !== shared.url) {
                e.preventDefault();
                setUrl(shared.url);
                fromShare.current = !!shared.title;
                if (shared.title && !titleTouched.current) {
                  titleAuto.current = true;
                  setTitle(shared.title);
                }
                if (shared.price != null) {
                  priceTouched.current = true;
                  priceAuto.current = true;
                  setPrice(String(shared.price));
                  setCurrency(shared.currency);
                }
                setTimeout(() => unfurl(shared.url), 0);
                return;
              }
              fromShare.current = false;
              // голую ссылку кладём в поле сами, а не ждём вставки браузером: в части WebView и клавиатур событие paste
              // приходит, а input — нет; тогда превью товара появлялось, а в поле (и в сохранённом желании) ссылки не было
              if (isHttp(t)) {
                e.preventDefault();
                setUrl(t.trim());
              }
              setTimeout(() => unfurl(t), 0);
            }}
            onBlur={(e) => unfurl(e.target.value)}
          />
        </label>
        {!url.trim() && !imageUrl && (
          <div className="store-strip mono" role="group" aria-label={t('Магазины, которые понимаем')}>
            {FEATURED_STORES.map((id) => (
              <StoreBadge key={id} store={storeById(id)} />
            ))}
            <span className="muted small">{t('и любые магазины с карточкой товара')}</span>
          </div>
        )}
        {fetching && (
          <div className="product-preview loading" aria-live="polite">
            <div className="thumb thumb-empty shimmer" aria-hidden="true" />
            <div className="item-body">
              <small className="muted">{storeOf(url) ? t('Ищем товар в {name}…', { name: t(storeOf(url)!.name) }) : t('Ищем товар…')}</small>
              <span className="shimmer-line" />
              <span className="shimmer-line short" />
            </div>
          </div>
        )}
        {hasPreview && (
          <ProductPreview
            found={found}
            url={url}
            title={title}
            imageUrl={imageUrl}
            price={price ? Number(price) : null}
            currency={currency}
            groupCurrency={groupCurrency}
            onDropImage={() => {
              imageTouched.current = true;
              setImageUrl(null);
            }}
          />
        )}
        {hasPreview && title.trim() && !titleOpen ? (
          <button type="button" className="btn-link wish-title-edit" onClick={() => setTitleOpen(true)}>
            <Icon name="edit" size={16} /> {t('Изменить название')}
          </button>
        ) : (
          <label className="field">
            <span>{t('Название')}</span>
            <input
              className="input"
              value={title}
              maxLength={120}
              placeholder={t('Например, тёплый плед')}
              onChange={(e) => {
                titleTouched.current = true;
                titleAuto.current = false;
                setTitle(e.target.value);
              }}
            />
          </label>
        )}
        <label className="field">
          <span>{t('Цена, примерно')}{currency && currency !== groupCurrency ? `, ${currency}` : ''}</span>
          <input className="input" inputMode="numeric" value={price} onChange={(e) => {
              const v = amountInput(e.target.value, price);
              if (v === price) return; // отклонённая правка («12.5», «-500») цену «своей» не делает
              priceTouched.current = true;
              priceAuto.current = false;
              setPrice(v);
            }}
            placeholder={t('Необязательно')}
          />
          {(() => {
            const n = Number(price);
            const inGroup = n > 0 ? (currency && currency !== groupCurrency ? convert(n, currency, groupCurrency) : n) : null;
            return inGroup != null && budget > 0 && inGroup > budget ? (
              <small className="muted">{t('Дороже бюджета группы ({budget} ₸). Можно оставить — Санта поймёт, что это мечта, но лучше добавить и вариант попроще.', { budget: budget.toLocaleString(locale()) })}</small>
            ) : null;
          })()}
        </label>
        <label className="field">
          <span>{t('Комментарий')}</span>
          <textarea className="input" rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('Цвет, размер, модель…')} />
        </label>
      </form>
    </Sheet>
  );
}

type MetaVals = { dontGift: string; sizes: string };
const sameMeta = (a: MetaVals, b: MetaVals) => a.dontGift === b.dontGift && a.sizes === b.sizes;

function Meta({ groupId, data }: { groupId: string; data: Wishlist }) {
  const [dontGift, setDontGift] = useState(data.dontGift);
  const [sizes, setSizes] = useState(data.sizes);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const alive = useRef(true);
  const qc = useQueryClient();
  const toast = useToast();
  // Один PUT за раз; «сохранено» — только по ответу сервера. Правка, сделанная во время
  // медленного запроса, досылается после него, а не теряется (см. lib/serialSaver).
  const saver = useRef<ReturnType<typeof createSerialSaver<MetaVals, Wishlist>>>(null);
  saver.current ??= createSerialSaver<MetaVals, Wishlist>({
    initial: { dontGift: data.dontGift, sizes: data.sizes },
    same: sameMeta,
    send: (v) => api<Wishlist>(`/groups/${groupId}/wishlist/meta`, { method: 'PUT', body: v }),
    // кладём ответ в кэш, чтобы при возврате на вкладку поля не откатились к старому снимку
    onSaved: (r) => qc.setQueryData(['wishlist', groupId], r),
  });
  saver.current.set({ dontGift, sizes });

  const flush = async () => {
    const sv = saver.current!;
    if (!sv.dirty()) return;
    if (alive.current) setState('saving');
    const outcome = await sv.flush().catch(() => 'error' as const);
    if (!alive.current || outcome === 'busy') return;
    if (outcome === 'error') {
      setState('error');
      toast(errMsg(sv.lastError), 'error');
    } else if (!sv.dirty()) setState('saved');
  };

  // ушли с вкладки до конца паузы — сохраняем сразу, а не теряем ввод
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      void flush();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- cleanup должен сохранить последнее состояние при уходе

  useEffect(() => {
    if (!saver.current!.dirty()) return;
    setState('saving');
    const t = setTimeout(() => void flush(), 800);
    return () => clearTimeout(t);
  }, [dontGift, sizes]); // eslint-disable-line react-hooks/exhaustive-deps -- дебаунс только по правке полей

  return (
    <section className="card stack-sm">
      <div className="card-head">
        <h2>{t('О чём важно знать')}</h2>
        <span className="save-state" aria-live="polite">
          {state === 'saving' ? t('Сохраняем…') : state === 'saved' ? t('✓ Сохранено') : state === 'error' ? (
            <button type="button" className="save-retry" onClick={() => void flush()}>
              {t('Не сохранено. Повторить')}
            </button>
          ) : ''}
        </span>
      </div>
      <label className="field">
        <span>{t('Что точно не дарить')}</span>
        <textarea className="input" rows={3} maxLength={1000} value={dontGift} onChange={(e) => setDontGift(e.target.value)} placeholder={t('Парфюм, свечи, кружки…')} />
      </label>
      <label className="field">
        <span>{t('Размеры')}</span>
        <textarea className="input" rows={2} maxLength={300} value={sizes} onChange={(e) => setSizes(e.target.value)} placeholder={t('Одежда M, обувь 39, перчатки S…')} />
      </label>
    </section>
  );
}

export function WishlistTab({ groupId, budget, currency }: { groupId: string; budget: number; currency: string }) {
  const q = useWishlist(groupId);
  const [editor, setEditor] = useState<WishItem | 'new' | null>(null);
  const [quiz, setQuiz] = useState(false);
  const [metaKey, setMetaKey] = useState(0);
  const [burst, setBurst] = useState(0);
  const toast = useToast();
  const [del, setDel] = useState<WishItem | null>(null);
  const remove = useAct((id: string) => api(`/groups/${groupId}/wishlist/items/${id}`, { method: 'DELETE' }), {
    invalidate: [['wishlist', groupId]],
    onSuccess: () => setDel(null),
  });

  if (q.isPending) return <Spinner />;
  // фоновый перезапрос упал, а данные есть — экран (и открытая форма с набранным текстом) остаётся
  if (q.isError && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;

  const empty = q.data.items.length === 0;
  const cta = (
        <section className={`quiz-cta ${empty ? 'big' : ''}`}>
          <div className="quiz-cta-art" aria-hidden="true">
            <Illu name="santa-silhouette" size={empty ? 66 : 54} />
          </div>
          <div className="quiz-cta-text">
            <strong>{empty ? t('Не знаете, что попросить?') : t('Добавить ещё идей?')}</strong>
            <small>{t('Пять вопросов — и готовый вишлист под бюджет группы.')}</small>
          </div>
          <div className="quiz-cta-btns">
            <button className="btn btn-gold btn-sm" onClick={() => setQuiz(true)}>
              <Icon name="sparkle" size={18} /> {t('Пройти опросник')}
            </button>
            <Link className="btn-link on-dark-link" to={`/ideas?g=${groupId}&budget=${budget}&cur=${currency}`}>
              {t('Смотреть подборки')}
            </Link>
          </div>
        </section>
  );
  return (
    <div className="stack">
      <Confetti burst={burst} />
      {empty && cta}
      <section className="card">
        <div className="card-head">
          <h2>{t('Мой вишлист')}</h2>
          <button className="btn btn-primary btn-sm" onClick={() => setEditor('new')}>
            <Icon name="plus" size={18} /> {t('Добавить')}
          </button>
        </div>
        {q.data.items.length === 0 ? (
          <Empty
            art={<IlluWishlist />}
            title={t('Расскажите, что бы вам хотелось')}
            action={
              <button className="btn btn-primary btn-sm" onClick={() => setEditor('new')}>
                <Icon name="plus" size={18} /> {t('Добавить желание')}
              </button>
            }
          >
            {t('Пройдите опросник выше или добавьте пару идей сами — можно просто вставить ссылку на товар.')}
          </Empty>
        ) : (
          <ul className="items">
            {q.data.items.map((it) => (
              <li key={it.id} className="item">
                <Thumb url={it.imageUrl} title={it.title} />
                <ItemBody item={it} groupCurrency={currency} />
                <div className="item-actions">
                  <button className="icon-btn dark" aria-label={t('Изменить «{title}»', { title: it.title })} onClick={() => setEditor(it)}>
                    <Icon name="edit" size={18} />
                  </button>
                  <button className="icon-btn dark" aria-label={t('Удалить «{title}»', { title: it.title })} onClick={() => setDel(it)}>
                    <Icon name="trash" size={18} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {!empty && cta}
      <Meta key={metaKey} groupId={groupId} data={q.data} />
      <WishQuiz
        open={quiz}
        onClose={() => setQuiz(false)}
        groupId={groupId}
        budget={budget}
        currency={currency}
        wishlist={q.data}
        onDone={(n) => {
          setMetaKey((k) => k + 1);
          setBurst((b) => b + 1);
          toast(n > 0 ? t('{n} {unit} положили в конверт', { n, unit: plural(n, 'желание', 'желания', 'желаний') }) : t('Ответы сохранены'), 'ok');
        }}
      />
      <ItemEditor groupId={groupId} item={editor} onClose={() => setEditor(null)} groupCurrency={currency} budget={budget} />
      <ConfirmSheet
        open={!!del}
        onClose={() => setDel(null)}
        title={t('Удалить желание?')}
        confirmLabel={t('Удалить')}
        danger
        busy={remove.isPending}
        onConfirm={() => del && remove.mutate(del.id)}
      >
        <p>{t('«{title}» исчезнет из вашего вишлиста.', { title: del?.title ?? '' })}</p>
      </ConfirmSheet>
    </div>
  );
}
