import { useEffect, useState } from 'react';
import type { GroupDetail, IdeasResult } from '../../shared/api';
import { api, ApiError } from '../lib/api';
import { useAct, useRecipient } from '../lib/hooks';
import { money } from '../lib/format';
import { Avatar } from '../components/Avatar';
import { Empty, ErrorBox, Spinner, Switch } from '../components/Ui';
import { IlluGiftBox } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { WishlistView } from '../components/WishlistView';
import { GiftCard } from '../components/GiftCard';
import { CatalogFeed } from '../components/CatalogCards';
import { Link } from 'react-router-dom';
import { matchCategories, recommend } from '../../shared/gifts';
import type { Wishlist } from '../../shared/api';

/** Подборка из каталога под интересы получателя: категории угадываются по тексту его вишлиста. Без ИИ и без запросов. */
function CatalogPicks({ wishlist, budget, currency }: { wishlist: Wishlist; budget: number; currency: string }) {
  const text = wishlist.items.map((i) => `${i.title} ${i.comment ?? ''}`).join(' ');
  const cats = matchCategories(text);
  const picks = recommend({ interests: cats, budget, currency, dontGift: wishlist.dontGift, limit: 3 });
  return (
    <>
      {picks.length > 0 && <HandPicks cats={cats} picks={picks} budget={budget} currency={currency} />}
      <section className="card stack-sm" aria-labelledby="give-catalog">
        <div className="card-head">
          <h2 id="give-catalog">Из каталога</h2>
        </div>
        <p className="muted small">
          {cats.length ? 'Реальные товары по интересам получателя' : 'Интересы получателя пока не видны по вишлисту — показываем свежие карточки'}
          {budget ? ' в рамках бюджета' : ''}, с учётом «что не дарить». Имя получателя в каталог не передаётся.
        </p>
        <CatalogFeed tags={cats} budget={budget} currency={currency} dontGift={wishlist.dontGift} limit={6} compact hideWhenEmpty={false} emptyHint="Под интересы получателя карточек пока нет — загляните в «Идеи подарка» выше." />
      </section>
    </>
  );
}

function HandPicks({ cats, picks, budget, currency }: { cats: string[]; picks: ReturnType<typeof recommend>; budget: number; currency: string }) {
  return (
    <section className="card stack-sm">
      <div className="card-head">
        <h2>{cats.length ? 'Подойдёт по интересам' : 'Идеи под бюджет'}</h2>
        <Link className="btn-link" to={`/ideas?budget=${budget}&cur=${currency}&for=${cats.join(',')}`}>
          Все подборки →
        </Link>
      </div>
      {cats.length > 0 && <p className="muted small">Угадали по вишлисту получателя и учли «что не дарить».</p>}
      <div className="stack-sm">
        {picks.map((r) => (
          <GiftCard key={r.id} r={r} currency={currency} />
        ))}
      </div>
    </section>
  );
}

function IdeasSheet({ groupId, currency, open, onClose }: { groupId: string; currency: string; open: boolean; onClose: () => void }) {
  const [result, setResult] = useState<IdeasResult | null>(null);
  const ask = useAct(() => api<IdeasResult>(`/groups/${groupId}/recipient/ideas`, { method: 'POST' }), {
    onSuccess: setResult,
    silent: true,
  });
  useEffect(() => {
    if (open && !result && !ask.isPending) ask.mutate();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Идеи подарка"
      footer={
        result || ask.isError ? (
          <button className="btn btn-ghost-paper btn-block" disabled={ask.isPending} onClick={() => ask.mutate()}>
            Ещё варианты
          </button>
        ) : undefined
      }
    >
      {ask.isPending && <Spinner label="Придумываем идеи…" />}
      {ask.isError && <ErrorBox error={ask.error} onRetry={() => ask.mutate()} />}
      {result && !ask.isPending && (
        <div className="stack-sm">
          <p className="muted small">Идеи учитывают вишлист, бюджет и «что не дарить». Имена в помощника не отправляются.</p>
          {result.source === 'fallback' && <p className="muted small">подборка без ИИ</p>}
          <ul className="ideas">
            {result.ideas.map((i, n) => (
              <li key={n} className="idea">
                <strong>{i.title}</strong>
                <p>{i.why}</p>
                <div className="item-meta">
                  <span className="chip chip-gold">
                    {i.priceMin === i.priceMax ? money(i.priceMin, currency) : `${money(i.priceMin, currency).replace(/\s\S+$/, '')}–${money(i.priceMax, currency)}`}
                  </span>
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(i.searchQuery)}`} target="_blank" rel="noopener noreferrer">
                    Найти ↗
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}

export function GiveTab({ detail }: { detail: GroupDetail }) {
  const { group, me } = detail;
  const q = useRecipient(group.id, true);
  const [ideas, setIdeas] = useState(false);
  const bought = useAct((value: boolean) => api(`/groups/${group.id}/bought`, { body: { value } }), {
    invalidate: [['group', group.id]],
  });

  if (q.isPending) return <Spinner />;
  // «пары нет» (404) — это нормальное состояние до жеребьёвки; сеть и прочие ошибки показываем с кнопкой «Повторить»
  if (q.isError && !(q.error instanceof ApiError && q.error.status === 404)) {
    return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  }
  if (q.isError) {
    return (
      <div className="card">
        <Empty
          art={<IlluGiftBox />}
          title="Получателя пока нет"
          action={
            <Link to={`/g/${detail.group.id}/wishlist`} className="btn btn-ghost-paper btn-sm">
              Заполнить мой вишлист
            </Link>
          }
        >
          Жеребьёвка ещё не прошла или для вас не нашлось пары. Загляните сюда после жеребьёвки.
        </Empty>
      </div>
    );
  }
  const r = q.data;
  return (
    <div className="stack">
      <section className="card postcard recipient-card">
        <p className="eyebrow">Вы дарите подарок</p>
        <div className="recipient-who">
          <Avatar id={r.avatar} size={72} label />
          <div>
            <h2>{r.gone ? 'Участник вышел из группы' : r.name}</h2>
            <p className="muted">Никому не говорите — это тайна!</p>
          </div>
        </div>
        <Switch
          checked={me.bought}
          onChange={(v) => bought.mutate(v)}
          disabled={bought.isPending}
          label="Подарок куплен"
          hint={me.bought ? 'Получатель увидит, что Санта уже всё купил' : 'Отметьте, когда купите — организатор увидит общий прогресс'}
        />
        <button className="btn btn-gold btn-block" onClick={() => setIdeas(true)}>
          <Icon name="sparkle" size={18} /> Идеи подарка
        </button>
      </section>

      <section className="card">
        <h2>Вишлист получателя</h2>
        <WishlistView wishlist={r.wishlist} groupCurrency={group.currency} />
      </section>
      <CatalogPicks wishlist={r.wishlist} budget={group.budget} currency={group.currency} />
      <IdeasSheet groupId={group.id} currency={group.currency} open={ideas} onClose={() => setIdeas(false)} />
    </div>
  );
}
