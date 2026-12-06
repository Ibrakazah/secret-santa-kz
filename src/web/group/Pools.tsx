import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GroupStatus, Pool, PoolList, WishItem } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { giftBought } from '../lib/sfx';
import { amountInput, money } from '../lib/format';
import { Avatar, MysteryAvatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { ConfirmSheet } from '../components/Sheet';

import { t } from '../i18n';
import { tr } from '../i18n/rich';
// Складчина (ADR-37): учёт и статусы без платежей. Санта ведёт сбор для своего получателя,
// остальные вписывают, сколько готовы дать. Получатель сбор не видит до раскрытия; имена скинувшихся видит только ведущий.

// статус группы в ключе: отмена, повторная жеребьёвка и раскрытие сразу дают свежий список у всех, а не через 30 с
const usePools = (groupId: string, status: GroupStatus) =>
  useQuery({ queryKey: ['pools', groupId, status], queryFn: () => api<PoolList>(`/groups/${groupId}/pools`), refetchInterval: 30_000 });

function Bar({ pool }: { pool: Pool }) {
  const pct = (n: number) => `${Math.min(100, (n / pool.target) * 100)}%`;
  return (
    <div className="pool-bar" role="progressbar" aria-valuemin={0} aria-valuemax={pool.target} aria-valuenow={pool.pledged} aria-label={t('Собрано из цели')}>
      <i className="pool-bar-pledged" style={{ width: pct(pool.pledged) }} />
      <i className="pool-bar-paid" style={{ width: pct(pool.paid) }} />
    </div>
  );
}

function Sums({ pool }: { pool: Pool }) {
  return (
    <p className="pool-sums small">
      {tr('{pledged} из {target} обещано · отдали {paid} · скинулись: {n}', { pledged: <strong>{money(pool.pledged)}</strong>, target: money(pool.target), paid: money(pool.paid), n: pool.contributors })}
    </p>
  );
}

function PoolTitle({ pool }: { pool: Pool }) {
  return pool.url ? (
    <a className="pool-title" href={pool.url} target="_blank" rel="noopener noreferrer nofollow">
      {pool.title} <span aria-hidden="true">↗</span>
    </a>
  ) : (
    <span className="pool-title">{pool.title}</span>
  );
}

/** Сбор, который веду я (Санта получателя): кто сколько обещал, отметки «деньги получены», «куплено». */
function MyPool({ groupId, pool, open }: { groupId: string; pool: Pool; open: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const set = (r: PoolList) => qc.setQueriesData({ queryKey: ['pools', groupId] }, r);
  const paid = useAct((v: { userId: string; paid: boolean }) => api<PoolList>(`/groups/${groupId}/pools/${pool.id}/paid`, { body: v }), { onSuccess: set, silent: true });
  const status = useAct((s: Pool['status']) => api<PoolList>(`/groups/${groupId}/pools/${pool.id}/status`, { body: { status: s } }), {
    onSuccess: (r) => {
      set(r);
      toast(r.pools.find((p) => p.id === pool.id)?.status === 'bought' ? t('Отметили: подарок куплен') : t('Сбор снова открыт'));
    },
  });
  const [ask, setAsk] = useState(false);
  const close = useAct(() => api<PoolList>(`/groups/${groupId}/pools/${pool.id}`, { method: 'DELETE' }), {
    onSuccess: (r) => {
      setAsk(false);
      set(r);
      toast(t('Сбор закрыт'));
    },
  });
  return (
    <article className="pool pool-mine stack-sm">
      <div className="pool-head">
        <span className="chip chip-gold">{t('Вы ведёте сбор')}</span>
        {pool.status === 'bought' && <span className="chip chip-ok">{t('куплено')}</span>}
      </div>
      <PoolTitle pool={pool} />
      <Bar pool={pool} />
      <Sums pool={pool} />
      {pool.people && pool.people.length > 0 ? (
        <ul className="pool-people">
          {pool.people.map((p) => (
            <li key={p.userId}>
              <span>
                {p.name} — <strong>{money(p.amount)}</strong>
              </span>
              <label className="pool-paid">
                <input type="checkbox" checked={p.paid} disabled={!open || paid.isPending} onChange={(e) => paid.mutate({ userId: p.userId, paid: e.target.checked })} />
                {t('деньги у меня')}
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {pool.people && pool.people.length > 0 ? (
        <p className="muted small">
          {t('Договоритесь со скинувшимися о передаче денег сами — в приложении денег нет. Они узнают, что сбор ведёте вы, поэтому попросите не говорить получателю.')}
        </p>
      ) : (
        <p className="muted small">{t('Пока никто не вписался. Все участники, кроме получателя, получили уведомление о сборе. Кто ведёт сбор, они не знают.')}</p>
      )}
      {open && (
        <div className="row-gap wrap">
          {pool.status === 'collecting' ? (
            <button className="btn btn-primary btn-sm" onClick={() => (giftBought(), status.mutate('bought'))} disabled={status.isPending}>
              <Icon name="check" size={16} /> {t('Подарок куплен')}
            </button>
          ) : (
            <button className="btn btn-ghost-paper btn-sm" onClick={() => status.mutate('collecting')} disabled={status.isPending}>
              {t('Открыть сбор снова')}
            </button>
          )}
          <button className="btn btn-link-danger btn-sm" onClick={() => setAsk(true)} disabled={close.isPending}>
            {t('Закрыть сбор')}
          </button>
        </div>
      )}
      <ConfirmSheet open={ask} onClose={() => setAsk(false)} title={t('Закрыть сбор?')} confirmLabel={t('Закрыть сбор')} danger busy={close.isPending} onConfirm={() => close.mutate()}>
        <p>{t('Обещанные суммы удалятся у всех. Если деньги уже передали — верните их сами.')}</p>
      </ConfirmSheet>
    </article>
  );
}

/** Чужой сбор: вписать сумму, изменить, передумать. */
function OtherPool({ groupId, pool, open, forMe }: { groupId: string; pool: Pool; open: boolean; forMe: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [amount, setAmount] = useState(pool.myAmount ? String(pool.myAmount) : '');
  const pledge = useAct((n: number) => api<PoolList>(`/groups/${groupId}/pools/${pool.id}/pledge`, { body: { amount: n } }), {
    onSuccess: (r) => {
      qc.setQueriesData({ queryKey: ['pools', groupId] }, r);
      const mine = r.pools.find((p) => p.id === pool.id)?.myAmount ?? 0;
      setAmount(mine ? String(mine) : '');
      toast(mine ? t('Вы скидываетесь: {sum}. Ведущий сбора сам свяжется с вами, чтобы договориться о передаче денег.', { sum: money(mine) }): t('Вы вышли из сбора'));
    },
  });
  const n = Math.round(Number(amount));
  const canPledge = open && pool.status === 'collecting' && !forMe;
  return (
    <article className="pool stack-sm">
      <div className="pool-head">
        {pool.receiver.hidden ? <MysteryAvatar size={32} /> : <Avatar id={pool.receiver.avatar} size={32} />}
        <span>{forMe ? t('Для вас скинулись') : pool.receiver.hidden ? <strong>{t('Для вашего получателя')}</strong> : tr('Для {name}', { name: <strong>{pool.receiver.name}</strong> })}</span>
        {pool.status === 'bought' && <span className="chip chip-ok">{t('куплено')}</span>}
      </div>
      <PoolTitle pool={pool} />
      <Bar pool={pool} />
      <Sums pool={pool} />
      {pool.myAmount > 0 && (
        <p className="small">
          {tr('Вы обещали {sum}', { sum: <strong>{money(pool.myAmount)}</strong> })}
          {pool.myPaid ? ` ${t('— ведущий отметил, что деньги получены ✓')}` : ''}
        </p>
      )}
      {canPledge && (
        <form
          className="row-gap"
          onSubmit={(e) => {
            e.preventDefault();
            if (n > 0) pledge.mutate(n);
          }}
        >
          <input className="input pool-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(amountInput(e.target.value, amount))} placeholder={t('Сумма, ₸')} aria-label={pool.receiver.hidden ? t('Сколько скинуться на подарок вашему получателю') : t('Сколько скинуться на подарок для {name}', { name: pool.receiver.name })} />
          <button className="btn btn-gold btn-sm" disabled={!(n > 0) || n === pool.myAmount || pledge.isPending}>
            {pool.myAmount ? t('Изменить') : t('Скинусь')}
          </button>
          {/* деньги уже у ведущего — молча выйти нельзя (сервер ответит 409), договариваются с ним */}
          {pool.myAmount > 0 && !pool.myPaid && (
            <button type="button" className="btn btn-link-danger btn-sm" onClick={() => pledge.mutate(0)} disabled={pledge.isPending}>
              {t('Передумал(а)')}
            </button>
          )}
        </form>
      )}
    </article>
  );
}

function NewPool({ groupId, wishlist, budget, onDone }: { groupId: string; wishlist: WishItem[]; budget: number; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const big = wishlist.filter((w) => w.price != null && budget > 0 && w.price > budget).slice(0, 3);
  const create = useAct(() => api<PoolList>(`/groups/${groupId}/pools`, { body: { title: title.trim(), url, target: Math.round(Number(target)) } }), {
    onSuccess: (r) => {
      qc.setQueriesData({ queryKey: ['pools', groupId] }, r);
      toast(t('Сбор открыт — участники получили уведомление. Кто ведёт, в приложении не видно'));
      onDone();
    },
  });
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim() && Number(target) > 0) create.mutate();
      }}
    >
      {big.length > 0 && (
        <div className="pool-suggest">
          <small className="muted">{t('Дороже бюджета в вишлисте:')}</small>
          <div className="row-gap wrap">
            {big.map((w) => (
              <button
                key={w.id}
                type="button"
                className="chat-pick"
                onClick={() => {
                  setTitle(w.title.slice(0, 120));
                  setUrl(w.url && /^https?:\/\//i.test(w.url) ? w.url : null);
                  setTarget(String(w.price));
                }}
              >
                {w.title.length > 40 ? `${w.title.slice(0, 40)}…` : w.title} · {money(w.price!)}
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="field">
        <span>{t('Что дарим')}</span>
        <input className="input" value={title} maxLength={120} onChange={(e) => { setTitle(e.target.value); setUrl(null); }} placeholder={t('Например, наушники Sony WH-1000XM5')} />
      </label>
      <label className="field">
        <span>{t('Сколько нужно собрать, ₸')}</span>
        <input className="input" inputMode="numeric" value={target} onChange={(e) => setTarget(amountInput(e.target.value, target))} placeholder="60000" />
      </label>
      <p className="muted small">
        {t('Ваше имя в сборе не показывается. Но деньги вы будете собирать сами, и те, кто скинется, узнают, что Санта — вы. Получателю сбор не виден до раскрытия.')}
      </p>
      <div className="row-gap">
        <button className="btn btn-primary" disabled={!title.trim() || !(Number(target) > 0) || create.isPending}>
          {t('Открыть сбор')}
        </button>
        <button type="button" className="btn btn-ghost-paper" onClick={onDone}>
          {t('Отмена')}
        </button>
      </div>
    </form>
  );
}

/**
 * Блок «Складчина» во «Кому я дарю». canLead — у меня есть живой получатель, могу вести сбор для него.
 */
export function PoolsSection({ groupId, status, budget, wishlist, canLead }: { groupId: string; status: GroupStatus; budget: number; wishlist: WishItem[]; canLead: boolean }) {
  const q = usePools(groupId, status);
  const [making, setMaking] = useState(false);
  if (!q.data) return null;
  const open = status === 'drawn';
  const mine = q.data.pools.find((p) => p.mine);
  const others = q.data.pools.filter((p) => !p.mine);
  if (!open && !q.data.pools.length) return null;
  return (
    <section className="card stack-sm pools" aria-labelledby="pools-title">
      <div className="card-head">
        <h2 id="pools-title">{t('Складчина')}</h2>
      </div>
      <p className="muted small">
        {t('Скинуться вместе на подарок дороже бюджета. Деньги приложение не принимает — здесь только учёт: кто сколько обещал и отдал. Получатель о сборе не знает, а кто его ведёт, в приложении не видно никому.')}
      </p>
      {mine && <MyPool groupId={groupId} pool={mine} open={open} />}
      {!mine && open && canLead && (making ? (
        <NewPool groupId={groupId} wishlist={wishlist} budget={budget} onDone={() => setMaking(false)} />
      ) : (
        <button className="btn btn-ghost-paper btn-block" onClick={() => setMaking(true)}>
          <Icon name="users" size={18} /> {t('Собрать складчину для своего получателя')}
        </button>
      ))}
      {others.map((p) => (
        <OtherPool key={p.id} groupId={groupId} pool={p} open={open} forMe={p.forMe} />
      ))}
    </section>
  );
}
