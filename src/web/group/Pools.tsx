import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GroupStatus, Pool, PoolList, WishItem } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { money } from '../lib/format';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { ConfirmSheet } from '../components/Sheet';

// Складчина (ADR-37): учёт и статусы без платежей. Санта ведёт сбор для своего получателя,
// остальные вписывают, сколько готовы дать. Получатель сбор не видит до раскрытия; имена скинувшихся видит только ведущий.

// статус группы в ключе: отмена, повторная жеребьёвка и раскрытие сразу дают свежий список у всех, а не через 30 с
const usePools = (groupId: string, status: GroupStatus) =>
  useQuery({ queryKey: ['pools', groupId, status], queryFn: () => api<PoolList>(`/groups/${groupId}/pools`), refetchInterval: 30_000 });

function Bar({ pool }: { pool: Pool }) {
  const pct = (n: number) => `${Math.min(100, (n / pool.target) * 100)}%`;
  return (
    <div className="pool-bar" role="progressbar" aria-valuemin={0} aria-valuemax={pool.target} aria-valuenow={pool.pledged} aria-label="Собрано из цели">
      <i className="pool-bar-pledged" style={{ width: pct(pool.pledged) }} />
      <i className="pool-bar-paid" style={{ width: pct(pool.paid) }} />
    </div>
  );
}

function Sums({ pool }: { pool: Pool }) {
  return (
    <p className="pool-sums small">
      <strong>{money(pool.pledged)}</strong> из {money(pool.target)} обещано · отдали {money(pool.paid)} ·{' '}
      скинулись: {pool.contributors}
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
      toast(r.pools.find((p) => p.id === pool.id)?.status === 'bought' ? 'Отметили: подарок куплен' : 'Сбор снова открыт');
    },
  });
  const [ask, setAsk] = useState(false);
  const close = useAct(() => api<PoolList>(`/groups/${groupId}/pools/${pool.id}`, { method: 'DELETE' }), {
    onSuccess: (r) => {
      setAsk(false);
      set(r);
      toast('Сбор закрыт');
    },
  });
  return (
    <article className="pool pool-mine stack-sm">
      <div className="pool-head">
        <span className="chip chip-gold">Вы ведёте сбор</span>
        {pool.status === 'bought' && <span className="chip chip-ok">куплено</span>}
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
                деньги у меня
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {pool.people && pool.people.length > 0 ? (
        <p className="muted small">
          Договоритесь со скинувшимися о передаче денег сами — в приложении денег нет. Они узнают, что сбор ведёте вы, поэтому попросите не говорить получателю.
        </p>
      ) : (
        <p className="muted small">Пока никто не вписался. Все участники, кроме получателя, получили уведомление о сборе. Кто ведёт сбор, они не знают.</p>
      )}
      {open && (
        <div className="row-gap wrap">
          {pool.status === 'collecting' ? (
            <button className="btn btn-primary btn-sm" onClick={() => status.mutate('bought')} disabled={status.isPending}>
              <Icon name="check" size={16} /> Подарок куплен
            </button>
          ) : (
            <button className="btn btn-ghost-paper btn-sm" onClick={() => status.mutate('collecting')} disabled={status.isPending}>
              Открыть сбор снова
            </button>
          )}
          <button className="btn btn-link-danger btn-sm" onClick={() => setAsk(true)} disabled={close.isPending}>
            Закрыть сбор
          </button>
        </div>
      )}
      <ConfirmSheet open={ask} onClose={() => setAsk(false)} title="Закрыть сбор?" confirmLabel="Закрыть сбор" danger busy={close.isPending} onConfirm={() => close.mutate()}>
        <p>Обещанные суммы удалятся у всех. Если деньги уже передали — верните их сами.</p>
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
      toast(mine ? `Вы скидываетесь: ${money(mine)}. Ведущий сбора сам свяжется с вами, чтобы договориться о передаче денег.`: 'Вы вышли из сбора');
    },
  });
  const n = Math.round(Number(amount));
  const canPledge = open && pool.status === 'collecting' && !forMe;
  return (
    <article className="pool stack-sm">
      <div className="pool-head">
        <Avatar id={pool.receiver.avatar} size={32} />
        <span>{forMe ? 'Для вас скинулись' : <>Для <strong>{pool.receiver.name}</strong></>}</span>
        {pool.status === 'bought' && <span className="chip chip-ok">куплено</span>}
      </div>
      <PoolTitle pool={pool} />
      <Bar pool={pool} />
      <Sums pool={pool} />
      {pool.myAmount > 0 && (
        <p className="small">
          Вы обещали <strong>{money(pool.myAmount)}</strong>
          {pool.myPaid ? ' — ведущий отметил, что деньги получены ✓' : ''}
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
          <input className="input pool-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="Сумма, ₸" aria-label={`Сколько скинуться на подарок для ${pool.receiver.name}`} />
          <button className="btn btn-gold btn-sm" disabled={!(n > 0) || n === pool.myAmount || pledge.isPending}>
            {pool.myAmount ? 'Изменить' : 'Скинусь'}
          </button>
          {pool.myAmount > 0 && (
            <button type="button" className="btn btn-link-danger btn-sm" onClick={() => pledge.mutate(0)} disabled={pledge.isPending}>
              Передумал(а)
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
      toast('Сбор открыт — участники получили уведомление. Кто ведёт, в приложении не видно');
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
          <small className="muted">Дороже бюджета в вишлисте:</small>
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
        <span>Что дарим</span>
        <input className="input" value={title} maxLength={120} onChange={(e) => { setTitle(e.target.value); setUrl(null); }} placeholder="Например, наушники Sony WH-1000XM5" />
      </label>
      <label className="field">
        <span>Сколько нужно собрать, ₸</span>
        <input className="input" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value.replace(/\D/g, ''))} placeholder="60000" />
      </label>
      <p className="muted small">
        Ваше имя в сборе не показывается. Но деньги вы будете собирать сами, и те, кто скинется, узнают, что Санта — вы. Получателю сбор не виден до раскрытия.
      </p>
      <div className="row-gap">
        <button className="btn btn-primary" disabled={!title.trim() || !(Number(target) > 0) || create.isPending}>
          Открыть сбор
        </button>
        <button type="button" className="btn btn-ghost-paper" onClick={onDone}>
          Отмена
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
        <h2 id="pools-title">Складчина</h2>
      </div>
      <p className="muted small">
        Скинуться вместе на подарок дороже бюджета. Деньги приложение не принимает — здесь только учёт: кто сколько обещал и отдал. Получатель о сборе не знает, а кто его ведёт, в приложении не видно никому.
      </p>
      {mine && <MyPool groupId={groupId} pool={mine} open={open} />}
      {!mine && open && canLead && (making ? (
        <NewPool groupId={groupId} wishlist={wishlist} budget={budget} onDone={() => setMaking(false)} />
      ) : (
        <button className="btn btn-ghost-paper btn-block" onClick={() => setMaking(true)}>
          <Icon name="users" size={18} /> Собрать складчину для своего получателя
        </button>
      ))}
      {others.map((p) => (
        <OtherPool key={p.id} groupId={groupId} pool={p} open={open} forMe={p.forMe} />
      ))}
    </section>
  );
}
