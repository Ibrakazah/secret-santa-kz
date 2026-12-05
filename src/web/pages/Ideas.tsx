import { useMemo, useState } from 'react';
import { useTitle } from '../lib/title';
import { Link, useSearchParams } from 'react-router-dom';
import { CATEGORIES, recommend, type GiftKind } from '../../shared/gifts';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { money, plural } from '../lib/format';
import { CategoryGlyph, GiftCard, WantButton } from '../components/GiftCard';
import { CatalogFeed } from '../components/CatalogCards';
import { InterestDetailsForm, answeredCount, interestsWithQuestions } from '../components/GiftQuestions';
import { useIdeaSuggestions } from '../components/GiftSuggest';
import type { CatalogItem } from '../../shared/api';
import type { InterestAnswers, InterestDetails } from '../../shared/quiz';
import { Icon } from '../components/Icon';
import { Illu } from '../components/Illustrations';

import { t } from '../i18n';
const BUDGETS_KZT = [5000, 10000, 20000, 50000, 0];

/** Сколько идей в витрине без фильтров (по 4 из каждой категории): цифра в заголовке считается и совпадает со счётчиком под фильтрами. */
const SHOWCASE_PER_CATEGORY = 4;
const TOTAL_IDEAS = recommend({ interests: [], budget: 0, currency: 'KZT', limit: 1000, perCategory: SHOWCASE_PER_CATEGORY }).length;

/**
 * «Что подарить?» — каталог идей с фильтрами по интересам, бюджету и типу подарка.
 * ?budget=&cur= — бюджет группы; ?for=coffee,books — интересы получателя; ?g=<id> — можно добавить идею в свой вишлист этой группы.
 */
export function IdeasPage() {
  useTitle(t('Что подарить'));
  const [sp] = useSearchParams();
  const currency = sp.get('cur') ?? 'KZT';
  const groupId = sp.get('g');
  const initialBudget = Number(sp.get('budget') ?? 0) || 0;
  const [budget, setBudget] = useState(initialBudget);
  const [picked, setPicked] = useState<string[]>(() => (sp.get('for') ?? '').split(',').filter((x) => CATEGORIES.some((c) => c.id === x)));
  const [kind, setKind] = useState<GiftKind | 'any'>('any');
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(12);
  // уточнения по интересам: чем больше ответов, тем конкретнее идеи («Виниловая пластинка Queen» вместо «подарок меломану»)
  const [details, setDetails] = useState<InterestDetails>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const refineIds = interestsWithQuestions(picked);
  const answeredTotal = refineIds.reduce((n, id) => n + answeredCount(details[id]), 0);
  const cleanDetails = useMemo(() => Object.fromEntries(picked.map((id) => [id, details[id] ?? {}])), [picked, details]);
  const specific = useIdeaSuggestions({ interests: picked, details: cleanDetails, budget, currency, kind, limit: 24, enabled: answeredTotal > 0 });
  const specificIdeas = answeredTotal > 0 ? specific.ideas.filter((i) => i.specific) : [];

  const list = useMemo(() => {
    const base = recommend({ interests: picked, budget, currency, kind, limit: 100, perCategory: picked.length ? 99 : SHOWCASE_PER_CATEGORY });
    return picked.length ? base.filter((r) => r.match) : base;
  }, [picked, budget, currency, kind]);

  const add = useAct(
    (r: { id: string; title: string; why: string; priceMax: number; cur?: string }) =>
      api(`/groups/${groupId}/wishlist/items`, { body: { title: r.title.slice(0, 120), comment: r.why, price: r.priceMax, currency: r.cur ?? currency } }).then(() => r.id),
    { invalidate: groupId ? [['wishlist', groupId]] : [], onSuccess: (id) => setAdded((s) => new Set(s).add(id)) },
  );

  // карточки из общего каталога добавляем в вишлист вместе со ссылкой, фото и ценой
  const addCat = useAct(
    (it: CatalogItem) =>
      api(`/groups/${groupId}/wishlist/items`, { body: { title: it.title.slice(0, 120), url: it.url, imageUrl: it.imageUrl, price: it.price, currency: it.currency } }).then(() => it.id),
    { invalidate: groupId ? [['wishlist', groupId]] : [], onSuccess: (id) => setAdded((s) => new Set(s).add(`cat:${id}`)) },
  );

  const toggle = (id: string) => {
    setShown(12);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };
  const budgets = currency === 'KZT' ? BUDGETS_KZT : initialBudget ? [initialBudget, 0] : [0];

  return (
    <div className="stack ideas-page">
      {groupId ? (
        <Link to={`/g/${groupId}`} className="back-link">
          <Icon name="back" size={18} /> {t('К группе')}
        </Link>
      ) : (
        <Link to="/" className="back-link">
          <Icon name="back" size={18} /> {t('Мои группы')}
        </Link>
      )}
      <section className="ideas-hero">
        <div className="ideas-hero-text">
          <p className="eyebrow">{t('Подборки')}</p>
          <h1>{t('Что подарить?')}</h1>
          <p className="lead">{t('{n} {unit} — и реальные товары ниже. Отметьте интересы и бюджет, подборка перестроится сразу.', { n: TOTAL_IDEAS, unit: plural(TOTAL_IDEAS, 'идея', 'идеи', 'идей') })}</p>
        </div>
        <span className="ideas-hero-art">
          <Illu name="santa-bag" size={96} />
        </span>
      </section>

      <section className="stack-sm">
        <h2 className="section-title">{t('Интересы')}</h2>
        <div className="cat-strip" role="group" aria-label={t('Интересы')}>
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`cat-tile ${picked.includes(c.id) ? 'on' : ''}`}
              style={{ ['--tint' as string]: c.tint }}
              aria-pressed={picked.includes(c.id)}
              onClick={() => toggle(c.id)}
            >
              <span className="cat-emoji" aria-hidden="true"><CategoryGlyph id={c.id} title={c.title} size={28} /></span>
              <span>{t(c.title)}</span>
              {picked.includes(c.id) && <span className="cat-check" aria-hidden="true"><Icon name="check" size={14} /></span>}
            </button>
          ))}
        </div>
      </section>

      {refineIds.length > 0 && (
        <section className="stack-sm" aria-labelledby="ideas-refine">
          <h2 className="section-title" id="ideas-refine">{t('Уточните — идеи станут конкретнее')}</h2>
          <p className="hint-dark cat-lead">{t('Пара ответов по выбранным интересам: любимая группа, жанр, платформа. Это необязательно.')}</p>
          <InterestDetailsForm
            interests={refineIds}
            details={details}
            openId={openId}
            onOpen={setOpenId}
            onChange={(id, next: InterestAnswers) => setDetails((d) => ({ ...d, [id]: next }))}
          />
        </section>
      )}

      {specificIdeas.length > 0 && (
        <section className="stack-sm" aria-labelledby="ideas-specific">
          <h2 className="section-title" id="ideas-specific">{t('По вашим ответам')}</h2>
          <div className="gc-grid">
            {specificIdeas.map((r) => (
              <GiftCard
                key={r.id}
                r={r}
                currency={currency}
                action={groupId ? <WantButton title={t(r.title)} added={added.has(r.id)} pending={add.isPending} onClick={() => add.mutate({ ...r, cur: 'KZT' })} /> : undefined}
              />
            ))}
          </div>
        </section>
      )}

      <section className="filters">
        <div className="seg seg-dark" role="group" aria-label={t('Бюджет')}>
          {budgets.map((b) => (
            <button key={b} type="button" className={budget === b ? 'sel' : ''} onClick={() => setBudget(b)}>
              {b ? t('до {sum}', { sum: money(b, currency) }) : t('любой')}
            </button>
          ))}
        </div>
        <div className="seg seg-dark" role="group" aria-label={t('Тип подарка')}>
          {([['any', t('Всё')], ['thing', t('Вещи')], ['experience', t('Впечатления')]] as const).map(([k, l]) => (
            <button key={k} type="button" className={kind === k ? 'sel' : ''} onClick={() => setKind(k)}>
              {l}
            </button>
          ))}
        </div>
      </section>

      <p className="hint-dark ideas-count" aria-live="polite">
        {list.length
          ? list.length > shown
            ? t('Показано {shown} из {total} {unit}', { shown, total: list.length, unit: plural(list.length, 'идеи', 'идей', 'идей') })
            : `${list.length} ${plural(list.length, 'идея', 'идеи', 'идей')}`
          : ''}
      </p>
      {!list.length && (
        <div className="ideas-empty" role="status">
          <Illu name="empty-sleigh" size={120} />
          <strong>{t('Под эти фильтры ничего не нашлось')}</strong>
          <p>{t('Попробуйте бюджет побольше или другие интересы.')}</p>
          <div className="ideas-empty-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setBudget(10000)}>{t('Бюджет до {sum}', { sum: money(10000, currency) })}</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setPicked([]); setShown(12); }}>{t('Сбросить интересы')}</button>
          </div>
        </div>
      )}
      <div className="gc-grid">
        {list.slice(0, shown).map((r) => (
          <GiftCard
            key={r.id}
            r={r}
            currency={currency}
            action={groupId ? <WantButton title={t(r.title)} added={added.has(r.id)} pending={add.isPending} onClick={() => add.mutate(r)} /> : undefined}
          />
        ))}
      </div>
      {list.length > shown && (
        <button type="button" className="btn btn-ghost show-more" onClick={() => setShown((n) => n + 12)}>
          {t('Показать ещё {n} из {left}', { n: Math.min(12, list.length - shown), left: list.length - shown })}
        </button>
      )}
      {list.length > 0 && <p className="hint-dark ideas-note">{t('Цены — ориентир по Казахстану. «Найти в Kaspi» ведёт на поиск: конкретный товар и продавца выбираете вы.')}</p>}
      {kind !== 'experience' && (
      <section className="stack-sm" aria-labelledby="from-catalog">
        <h2 className="section-title" id="from-catalog">{t('Из каталога')}</h2>
        <p className="hint-dark cat-lead">{picked.length ? t('Реальные товары с ценой и ссылкой — их проверили кураторы под выбранные интересы.') : t('Реальные товары с ценой и ссылкой — их проверили кураторы.')}</p>
        <CatalogFeed
          tags={picked}
          budget={budget}
          currency={currency}
          renderAction={
            groupId
              ? (it) => {
                  const done = added.has(`cat:${it.id}`);
                  return <WantButton title={it.title} added={done} pending={addCat.isPending} onClick={() => addCat.mutate(it)} />;
                }
              : undefined
          }
        />
      </section>
      )}
    </div>
  );
}
