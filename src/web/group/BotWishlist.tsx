import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Member, Wishlist, WishItem } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { amountInput } from '../lib/format';
import { Sheet } from '../components/Sheet';
import { Spinner, ErrorBox } from '../components/Ui';
import { Icon } from '../components/Icon';
import { ItemBody, Thumb } from '../components/WishlistView';
import { addWishes, botQs, loadPool, pickWishes } from './botFill';

import { t } from '../i18n';
const key = (groupId: string, botId: string) => ['botwish', groupId, botId] as const;

/** Редактор вишлиста бота: те же маршруты вишлиста, но с ?asBot. Видит только организатор. */
export function BotWishlistSheet({ groupId, bot, budget, onClose }: { groupId: string; bot: Member | null; budget: number; onClose: () => void }) {
  // Sheet возвращает фокус на диалог при смене onClose — держим колбэк стабильным, иначе ввод теряет фокус.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const close = useCallback(() => onCloseRef.current(), []);
  return (
    <Sheet open={!!bot} onClose={close} title={bot ? t('Вишлист: {name}', { name: bot.name }) : t('Вишлист бота')}>
      {bot && <Body groupId={groupId} bot={bot} budget={budget} />}
    </Sheet>
  );
}

function Body({ groupId, bot, budget }: { groupId: string; bot: Member; budget: number }) {
  const qc = useQueryClient();
  const k = key(groupId, bot.userId);
  const q = useQuery({ queryKey: k, queryFn: () => api<Wishlist>(`/groups/${groupId}/wishlist?${botQs(bot.userId)}`) });
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [dontGift, setDontGift] = useState('');
  const [sizes, setSizes] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (q.data && !loaded) {
      setDontGift(q.data.dontGift);
      setSizes(q.data.sizes);
      setLoaded(true);
    }
  }, [q.data, loaded]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: k });
  };
  const add = useAct(
    () => api<WishItem>(`/groups/${groupId}/wishlist/items?${botQs(bot.userId)}`, { body: { title: title.trim(), price: price ? Number(price) : null, currency: price ? 'KZT' : null } }),
    { onSuccess: () => { setTitle(''); setPrice(''); refresh(); } },
  );
  const remove = useAct((id: string) => api(`/groups/${groupId}/wishlist/items/${id}?${botQs(bot.userId)}`, { method: 'DELETE' }), { onSuccess: refresh });
  const random = useAct(
    async () => {
      const pool = await loadPool(budget);
      const taken = new Set((q.data?.items ?? []).flatMap((i) => [i.url ?? '', i.title]));
      await addWishes(groupId, bot.userId, pickWishes(pool, budget, 3, taken));
    },
    { onSuccess: refresh },
  );
  const saveMeta = useAct(() => api<Wishlist>(`/groups/${groupId}/wishlist/meta?${botQs(bot.userId)}`, { method: 'PUT', body: { dontGift, sizes } }), {
    onSuccess: (r) => qc.setQueryData(k, r),
  });

  if (q.isPending) return <Spinner />;
  // фоновый перезапрос упал, а данные есть — экран (и открытая форма с набранным текстом) остаётся
  if (q.isError && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const items = q.data.items;
  return (
    <div className="stack-sm bot-wish">
      <p className="muted small">{t('Это тестовый участник: вы заполняете его желания, чтобы показать, как работает вишлист. Его пару вы не узнаете.')}</p>
      {items.length ? (
        <ul className="items">
          {items.map((it) => (
            <li key={it.id} className="item">
              <Thumb url={it.imageUrl} title={it.title} />
              <ItemBody item={it} groupCurrency="KZT" />
              <div className="item-actions">
                <button className="icon-btn dark" aria-label={t('Удалить «{title}»', { title: it.title })} disabled={remove.isPending} onClick={() => remove.mutate(it.id)}>
                  <Icon name="trash" size={18} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="notice notice-info">{t('Пока пусто — добавьте желание или заполните случайно.')}</p>
      )}
      <button type="button" className="btn btn-gold btn-sm" disabled={random.isPending || items.length >= 30} onClick={() => random.mutate()}>
        <Icon name="sparkle" size={18} /> {random.isPending ? t('Подбираем…') : t('Добавить 3 случайных из каталога')}
      </button>
      <form
        className="bot-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) add.mutate();
        }}
      >
        <label className="field">
          <span>{t('Своё желание')}</span>
          <input className="input" value={title} maxLength={120} placeholder={t('Например, тёплый плед')} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Цена, ₸')}</span>
          <input className="input" inputMode="numeric" value={price} placeholder={t('Необязательно')} onChange={(e) => setPrice(amountInput(e.target.value, price))} />
        </label>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim() || add.isPending}>
          <Icon name="plus" size={18} /> {t('Добавить')}
        </button>
      </form>
      <label className="field">
        <span>{t('Что не дарить')}</span>
        <input className="input" value={dontGift} maxLength={1000} placeholder={t('Парфюм, свечи…')} onChange={(e) => setDontGift(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('Размеры')}</span>
        <input className="input" value={sizes} maxLength={300} placeholder={t('Одежда M, обувь 39…')} onChange={(e) => setSizes(e.target.value)} />
      </label>
      <button type="button" className="btn btn-ghost-paper btn-sm" disabled={saveMeta.isPending} onClick={() => saveMeta.mutate()}>
        {saveMeta.isPending ? t('Сохраняем…') : saveMeta.isSuccess ? t('✓ Сохранено') : t('Сохранить ответы')}
      </button>
    </div>
  );
}
