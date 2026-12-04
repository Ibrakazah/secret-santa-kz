import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BOTS_MAX, type GroupDetail, type Member } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { ConfirmSheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { BotWishlistSheet } from './BotWishlist';
import { fillBot, loadPool } from './botFill';

/** «Тестовые участники»: боты организатора для показа функций. Пары не показываются нигде. */
export function BotsBlock({ detail }: { detail: GroupDetail }) {
  const { group, members } = detail;
  const toast = useToast();
  const qc = useQueryClient();
  const bots = members.filter((m) => m.isBot);
  const left = BOTS_MAX - bots.length;
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const inv = [['group', group.id], ['groups']];

  const add = useAct(() => api<Member>(`/groups/${group.id}/bots`, { body: name.trim() ? { name: name.trim() } : {} }), {
    invalidate: inv,
    onSuccess: () => setName(''),
    errors: { conflict: `Ботов уже ${BOTS_MAX} — больше нельзя` },
  });
  const remove = useAct((id: string) => api(`/groups/${group.id}/bots/${id}`, { method: 'DELETE' }), {
    invalidate: inv,
    onSuccess: () => setRemoving(null),
  });

  const demo = async () => {
    if (demoBusy) return;
    setDemoBusy(true);
    try {
      const pool = await loadPool(group.budget);
      const ids: string[] = [];
      const toAdd = Math.min(5, left);
      for (let i = 0; i < toAdd; i++) ids.push((await api<Member>(`/groups/${group.id}/bots`, { body: {} })).userId);
      // вишлисты заполняем только что добавленным ботам, остальных не трогаем
      for (const id of ids) await fillBot(group.id, id, group.budget, pool);
      toast(toAdd ? `Добавили ботов: ${toAdd}, у каждого уже есть желания` : 'Свободных мест для ботов нет');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Не получилось добавить ботов', 'error');
    } finally {
      setDemoBusy(false);
    }
    // обновляем список после любого исхода: часть ботов могла успеть создаться
    inv.forEach((k) => qc.invalidateQueries({ queryKey: k }));
  };

  return (
    <section className="card bots-block" aria-labelledby="bots-h">
      <div className="card-head">
        <h2 id="bots-h">Тестовые участники</h2>
        <span className="chip" aria-label={`Ботов ${bots.length} из ${BOTS_MAX}`}>{bots.length} из {BOTS_MAX}</span>
      </div>
      <p className="muted small">Боты нужны, чтобы показать все функции. Организатор видит только их вишлисты — пары не раскрываются.</p>
      {bots.length > 0 && (
        <ul className="people bots-list">
          {bots.map((b) => (
            <li key={b.userId}>
              <Avatar id={b.avatar} size={40} />
              <div className="people-name">
                <strong>{b.name}</strong>
                <small>бот</small>
              </div>
              <button className="btn btn-ghost-paper btn-xs" onClick={() => setEditing(b)}>
                Заполнить вишлист
              </button>
              <button className="btn btn-link remove-member" aria-label={`Убрать бота ${b.name}`} onClick={() => setRemoving(b)}>
                Убрать
              </button>
            </li>
          ))}
        </ul>
      )}
      {left > 0 ? (
        <>
          <form
            className="bot-create"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate();
            }}
          >
            <input className="input" value={name} maxLength={40} aria-label="Имя бота (необязательно)" placeholder="Имя бота — или оставьте пустым" onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn btn-primary btn-sm" disabled={add.isPending || demoBusy}>
              <Icon name="plus" size={18} /> Добавить бота
            </button>
          </form>
          <button className="btn btn-gold btn-block" disabled={demoBusy || add.isPending} onClick={demo}>
            <Icon name="sparkle" size={18} /> {demoBusy ? 'Добавляем и заполняем…' : (Math.min(5, left) === 1 ? 'Добавить 1 бота и заполнить ему вишлист' : `Добавить ${Math.min(5, left)} ${Math.min(5, left) < 5 ? 'бота' : 'ботов'} и заполнить им вишлисты`)}
          </button>
        </>
      ) : (
        <p className="notice notice-info">Достигнут максимум — {BOTS_MAX} ботов.</p>
      )}
      <BotWishlistSheet groupId={group.id} bot={editing} budget={group.budget} onClose={() => setEditing(null)} />
      <ConfirmSheet
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Убрать бота?"
        confirmLabel="Убрать"
        danger
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.userId)}
      >
        <p>{removing?.name} исчезнет из группы вместе с вишлистом.</p>
      </ConfirmSheet>
    </section>
  );
}
