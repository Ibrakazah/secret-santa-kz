import { useMemo, useState } from 'react';
import { useTitle } from '../lib/title';
import { Link, useSearchParams } from 'react-router-dom';
import { CATEGORIES, recommend, type GiftKind } from '../../shared/gifts';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { money, plural } from '../lib/format';
import { GiftCard } from '../components/GiftCard';
import { CatalogFeed } from '../components/CatalogCards';
import type { CatalogItem } from '../../shared/api';
import { Icon } from '../components/Icon';

const BUDGETS_KZT = [5000, 10000, 20000, 50000, 0];

/**
 * «Что подарить?» — каталог идей с фильтрами по интересам, бюджету и типу подарка.
 * ?budget=&cur= — бюджет группы; ?for=coffee,books — интересы получателя; ?g=<id> — можно добавить идею в свой вишлист этой группы.
 */
export function IdeasPage() {
  useTitle('Что подарить');
  const [sp] = useSearchParams();
  const currency = sp.get('cur') ?? 'KZT';
  const groupId = sp.get('g');
  const initialBudget = Number(sp.get('budget') ?? 0) || 0;
  const [budget, setBudget] = useState(initialBudget);
  const [picked, setPicked] = useState<string[]>(() => (sp.get('for') ?? '').split(',').filter((x) => CATEGORIES.some((c) => c.id === x)));
  const [kind, setKind] = useState<GiftKind | 'any'>('any');
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(12);

  const list = useMemo(() => {
    const base = recommend({ interests: picked, budget, currency, kind, limit: 100, perCategory: picked.length ? 99 : 4 });
    return picked.length ? base.filter((r) => r.match) : base;
  }, [picked, budget, currency, kind]);

  const add = useAct(
    (r: (typeof list)[number]) =>
      api(`/groups/${groupId}/wishlist/items`, { body: { title: r.title, comment: r.why, price: r.priceMax, currency } }).then(() => r.id),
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
    <div className="stack">
      {groupId ? (
        <Link to={`/g/${groupId}`} className="back-link">
          <Icon name="back" size={18} /> К группе
        </Link>
      ) : (
        <Link to="/" className="back-link">
          <Icon name="back" size={18} /> Мои группы
        </Link>
      )}
      <section className="ideas-hero">
        <p className="eyebrow">Подборки</p>
        <h1>Что подарить?</h1>
        <p className="lead">Около 70 идей, собранных вручную. Отметьте интересы и бюджет — подборка перестроится сразу.</p>
      </section>

      <section className="stack-sm">
        <h2 className="section-title">Интересы</h2>
        <div className="cat-strip" role="group" aria-label="Интересы">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`cat-tile ${picked.includes(c.id) ? 'on' : ''}`}
              style={{ ['--tint' as string]: c.tint }}
              aria-pressed={picked.includes(c.id)}
              onClick={() => toggle(c.id)}
            >
              <span className="cat-emoji" aria-hidden="true">{c.emoji}</span>
              <span>{c.title}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="filters">
        <div className="seg seg-dark" role="group" aria-label="Бюджет">
          {budgets.map((b) => (
            <button key={b} type="button" className={budget === b ? 'sel' : ''} onClick={() => setBudget(b)}>
              {b ? `до ${money(b, currency)}` : 'любой'}
            </button>
          ))}
        </div>
        <div className="seg seg-dark" role="group" aria-label="Тип подарка">
          {([['any', 'Всё'], ['thing', 'Вещи'], ['experience', 'Впечатления']] as const).map(([k, l]) => (
            <button key={k} type="button" className={kind === k ? 'sel' : ''} onClick={() => setKind(k)}>
              {l}
            </button>
          ))}
        </div>
      </section>

      <p className="hint-dark" aria-live="polite">
        {list.length ? `${list.length} ${plural(list.length, 'идея', 'идеи', 'идей')}` : 'Под эти фильтры ничего не нашлось — попробуйте бюджет побольше или другие интересы.'}
      </p>
      <div className="gift-grid">
        {list.slice(0, shown).map((r) => (
          <GiftCard
            key={r.id}
            r={r}
            currency={currency}
            action={
              groupId ? (
                <button
                  type="button"
                  className="btn btn-sm btn-primary gift-add"
                  disabled={added.has(r.id) || add.isPending}
                  onClick={() => add.mutate(r)}
                >
                  {added.has(r.id) ? <><Icon name="check" size={16} /> В вишлисте</> : <><Icon name="plus" size={16} /> Хочу</>}
                </button>
              ) : undefined
            }
          />
        ))}
      </div>
      {list.length > shown && (
        <button type="button" className="btn btn-ghost show-more" onClick={() => setShown((n) => n + 12)}>
          Показать ещё {Math.min(12, list.length - shown)} из {list.length - shown}
        </button>
      )}
      <section className="stack-sm" aria-labelledby="from-catalog">
        <h2 className="section-title" id="from-catalog">Из каталога</h2>
        <p className="hint-dark cat-lead">Реальные товары с ценой и ссылкой — их проверили кураторы{picked.length ? ' под выбранные интересы' : ''}.</p>
        <CatalogFeed
          tags={picked}
          budget={budget}
          currency={currency}
          renderAction={
            groupId
              ? (it) => {
                  const done = added.has(`cat:${it.id}`);
                  return (
                    <button type="button" className="btn btn-sm btn-primary" disabled={done || addCat.isPending} onClick={() => addCat.mutate(it)} aria-label={done ? `В вишлисте: ${it.title}` : `Добавить в вишлист: ${it.title}`}>
                      {done ? <><Icon name="check" size={16} /> В вишлисте</> : <><Icon name="plus" size={16} /> В вишлист</>}
                    </button>
                  );
                }
              : undefined
          }
        />
      </section>
      <p className="hint-dark">Цены — ориентир по Казахстану. Ссылка ведёт на поиск в Kaspi: конкретный товар и продавца выбираете вы.</p>
    </div>
  );
}
