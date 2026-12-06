import { useEffect, useState } from 'react';
import type { GroupDetail, IdeasResult } from '../../shared/api';
import { api, ApiError } from '../lib/api';
import { useAct, useRecipient } from '../lib/hooks';
import { money } from '../lib/format';
import { Avatar, MysteryAvatar } from '../components/Avatar';
import { Empty, ErrorBox, Spinner, Switch } from '../components/Ui';
import { IlluGiftBox } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { WishlistView } from '../components/WishlistView';
import { GiftCard } from '../components/GiftCard';
import { CatalogFeed } from '../components/CatalogCards';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { matchCategories, recommend, type Recommended } from '../../shared/gifts';
import type { SuggestedIdea } from '../../shared/ideaTemplates';
import type { SuggestResult, Wishlist } from '../../shared/api';
import { RecipientTags } from '../components/GiftQuestions';
import { SnowGlobe } from '../components/SnowGlobe';
import { ChatSection } from './ChatTab';
import { PoolsSection } from './Pools';
import { GiveDelivery } from './Delivery';
import { ElfScout } from './Elf';
import { giftBought } from '../lib/sfx';

import { t } from '../i18n';
/** Подборка под интересы получателя: ответы его опросника, угаданные по тексту категории и реальные товары из каталога. Без ИИ, имя получателя никуда не уходит. */
function CatalogPicks({ groupId, wishlist, budget, currency }: { groupId: string; wishlist: Wishlist; budget: number; currency: string }) {
  const text = wishlist.items.map((i) => `${i.title} ${i.comment ?? ''}`).join(' ');
  const details = wishlist.interestDetails ?? {};
  const cats = [...new Set([...Object.keys(details), ...matchCategories(text)])];
  const sugg = useQuery({
    queryKey: ['suggestions', groupId],
    queryFn: () => api<SuggestResult>(`/groups/${groupId}/recipient/suggestions`),
    retry: 0,
    staleTime: 30_000,
  });
  const fromServer = sugg.data?.ideas ?? [];
  const picks = fromServer.length ? fromServer.slice(0, 6) : recommend({ interests: cats, budget, currency, dontGift: wishlist.dontGift, limit: 3, details });
  const hasDetails = fromServer.some((i) => i.specific);
  return (
    <>
      {picks.length > 0 && <HandPicks cats={cats} picks={picks} budget={budget} currency={currency} specific={hasDetails} />}
      <section className="card stack-sm" aria-labelledby="give-catalog">
        <div className="card-head">
          <h2 id="give-catalog">{t('Из каталога')}</h2>
        </div>
        <p className="muted small">
          {cats.length
            ? budget
              ? t('Реальные товары по интересам получателя в рамках бюджета, с учётом «что не дарить». Имя получателя в каталог не передаётся.')
              : t('Реальные товары по интересам получателя, с учётом «что не дарить». Имя получателя в каталог не передаётся.')
            : budget
              ? t('Интересы получателя пока не видны по вишлисту — показываем свежие карточки в рамках бюджета, с учётом «что не дарить». Имя получателя в каталог не передаётся.')
              : t('Интересы получателя пока не видны по вишлисту — показываем свежие карточки, с учётом «что не дарить». Имя получателя в каталог не передаётся.')}
        </p>
        <CatalogFeed tags={cats} budget={budget} currency={currency} dontGift={wishlist.dontGift} limit={6} hideWhenEmpty={false} emptyHint={t('Под интересы получателя карточек пока нет — загляните в «Идеи подарка» выше.')} />
      </section>
    </>
  );
}

function HandPicks({ cats, picks, budget, currency, specific }: { cats: string[]; picks: (Recommended | SuggestedIdea)[]; budget: number; currency: string; specific: boolean }) {
  const gridOf = (list: (Recommended | SuggestedIdea)[]) => (
    <div className="gift-grid gift-grid-give">
      {list.map((r) => (
        <GiftCard key={r.id} r={r} currency={currency} />
      ))}
    </div>
  );
  const grid = gridOf(picks);
  // первые идеи видны сразу — иначе блок выглядел пустым (заголовок и свёрнутая ссылка)
  const SHOWN = 3;
  const head = picks.slice(0, SHOWN);
  const rest = picks.slice(SHOWN);
  return (
    <section className="card stack-sm">
      <div className="card-head">
        <h2>{specific ? t('Идеи по ответам получателя') : cats.length ? t('Подойдёт по интересам') : budget > 0 ? t('Идеи под бюджет') : t('Популярные идеи')}</h2>
        <Link className="btn-link" to={`/ideas?budget=${budget}&cur=${currency}&for=${cats.join(',')}`}>
          {t('Все подборки →')}
        </Link>
      </div>
      <p className="muted small">
        {specific ? t('Получатель рассказал о вкусах в опроснике — идеи построены по его ответам и учитывают «что не дарить».') : cats.length ? t('Угадали по вишлисту получателя и учли «что не дарить».') : budget > 0 ? t('Подборка по бюджету группы.') : t('Подборка популярных идей — в группе нет лимита бюджета.')}
      </p>
      {specific ? (
        grid
      ) : (
        <>
          {gridOf(head)}
          {rest.length > 0 && (
            <details className="more-ideas">
              <summary>{t('Ещё идеи ({n})', { n: rest.length })}</summary>
              {gridOf(rest)}
            </details>
          )}
        </>
      )}
    </section>
  );
}

function IdeasSheet({ groupId, currency, open, onClose }: { groupId: string; currency: string; open: boolean; onClose: () => void }) {
  const [result, setResult] = useState<IdeasResult | null>(null);
  // kk/en: сервер отдаёт русскую подборку сразу, перевод — отдельным запросом (ADR-40); не перевелось — остаётся русская
  const [translating, setTranslating] = useState(false);
  const ask = useAct(() => api<IdeasResult>(`/groups/${groupId}/recipient/ideas`, { method: 'POST' }), {
    onSuccess: (r) => {
      setResult(r);
      if (!r.translate) return;
      setTranslating(true);
      api<IdeasResult>(`/groups/${groupId}/recipient/ideas/translate`, { method: 'POST' })
        .then((tr) => setResult((cur) => (cur === r ? tr : cur)))
        .catch(() => {})
        .finally(() => setTranslating(false));
    },
    silent: true,
  });
  useEffect(() => {
    if (open && !result && !ask.isPending) ask.mutate();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- запрос идей один раз на открытие
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Идеи подарка')}
      footer={
        result || ask.isError ? (
          <button className="btn btn-ghost-paper btn-block" disabled={ask.isPending} onClick={() => ask.mutate()}>
            {t('Ещё варианты')}
          </button>
        ) : undefined
      }
    >
      {ask.isPending && <Spinner label={t('Придумываем идеи…')} />}
      {ask.isError && <ErrorBox error={ask.error} onRetry={() => ask.mutate()} />}
      {result && !ask.isPending && (
        <div className="stack-sm">
          {/* запасная подборка вишлист не читает — не обещаем того, чего нет */}
          {result.source === 'fallback' ? (
            <p className="muted small">{t('подборка без ИИ')}</p>
          ) : (
            <p className="muted small">{t('Идеи учитывают вишлист, бюджет и «что не дарить». Имена в помощника не отправляются.')}</p>
          )}
          {translating && <p className="muted small" role="status">{t('Переводим идеи…')}</p>}
          {result.ideas.length === 0 && <p>{t('Под такие «не дарить» и бюджет готовых идей не нашлось — загляните в «Что подарить?» на главной.')}</p>}
          <ul className="ideas">
            {result.ideas.map((i, n) => (
              <li key={n} className="idea">
                <strong>{t(i.title)}</strong>
                <p>{t(i.why)}</p>
                <div className="item-meta">
                  <span className="chip chip-gold">
                    {i.priceMin === i.priceMax ? money(i.priceMin, currency) : `${money(i.priceMin, currency).replace(/\s\S+$/, '')}–${money(i.priceMax, currency)}`}
                  </span>
                  <a href={`https://www.google.com/search?q=${encodeURIComponent(i.searchQuery)}`} target="_blank" rel="noopener noreferrer">
                    {t('Найти')} <span aria-hidden="true">↗</span>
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

export function GiveTab({ detail, jumpToChat = false }: { detail: GroupDetail; jumpToChat?: boolean }) {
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
          title={t('Получателя пока нет')}
          action={
            <Link to={`/g/${detail.group.id}/wishlist`} className="btn btn-ghost-paper btn-sm">
              {t('Заполнить мой вишлист')}
            </Link>
          }
        >
          {t('Жеребьёвка ещё не прошла или для вас не нашлось пары. Загляните сюда после жеребьёвки.')}
        </Empty>
      </div>
    );
  }
  const r = q.data;
  const body = (
    <div className="stack">
      <section className="card postcard recipient-card">
        <p className="eyebrow">{t('Вы дарите подарок')}</p>
        <div className="recipient-who">
          {r.hidden ? <MysteryAvatar size={72} /> : <Avatar id={r.avatar} size={72} label />}
          <div>
            <h2>{r.gone ? t('Участник вышел из группы') : r.hidden ? t('Ваш получатель — тайна до раскрытия') : r.name}</h2>
            {r.hidden && !r.gone && <p className="muted small">{t('Имя узнаете при раскрытии. Вишлист, вкусы и тайный чат — уже здесь.')}</p>}
            <p className="muted">{group.status === 'revealed' ? t('Пары раскрыты — тайны больше нет.') : t('Никому не говорите — это тайна!')}</p>
          </div>
        </div>
        {r.gone ? (
          <p className="notice notice-warn" role="status">
            <strong>{t('Получатель вышел из группы.')}</strong> {t('Попросите организатора перезапустить жеребьёвку — тогда у вас появится новая пара.')}
          </p>
        ) : (
          <>
            <Switch
              checked={me.bought}
              onChange={(v) => (v && giftBought(), bought.mutate(v))}
              disabled={bought.isPending}
              label={t('Подарок куплен')}
              hint={me.bought ? t('Получатель увидит, что Санта уже всё купил') : t('Отметьте, когда купите — организатор увидит общий прогресс')}
            />
            <button className="btn btn-gold btn-block" onClick={() => setIdeas(true)}>
              <Icon name="sparkle" size={18} /> {t('Идеи подарка')}
            </button>
          </>
        )}
      </section>

      {!r.gone && <ElfScout groupId={group.id} status={group.status} />}
      <PoolsSection groupId={group.id} status={group.status} budget={group.budget} wishlist={r.gone ? [] : r.wishlist.items} canLead={!r.gone} />
      {!r.gone && <GiveDelivery groupId={group.id} status={group.status} />}

      {!r.gone && (
        <>
      <ChatSection groupId={group.id} side="recipient" jump={jumpToChat} />
      <section className="card">
        <h2>{t('Вишлист получателя')}</h2>
        <WishlistView wishlist={r.wishlist} groupCurrency={group.currency} />
      </section>
      {Object.keys(r.wishlist.interestDetails ?? {}).length > 0 && (
        <section className="card stack-sm" aria-labelledby="give-tastes">
          <div className="card-head">
            <h2 id="give-tastes">{t('Что ещё известно о вкусах')}</h2>
          </div>
          <p className="muted small">{t('Получатель сам ответил на вопросы опросника — это помогает не промахнуться.')}</p>
          <RecipientTags details={r.wishlist.interestDetails} />
        </section>
      )}
          <CatalogPicks groupId={group.id} wishlist={r.wishlist} budget={group.budget} currency={group.currency} />
          <IdeasSheet groupId={group.id} currency={group.currency} open={ideas} onClose={() => setIdeas(false)} />
        </>
      )}
    </div>
  );
  // первое открытие после жеребьёвки — снежный шар; ушедшему получателю распаковывать нечего
  if (r.gone) return body;
  return (
    <SnowGlobe key={group.id} groupId={group.id} avatar={r.avatar} name={r.name} hidden={r.hidden}>
      {body}
    </SnowGlobe>
  );
}
