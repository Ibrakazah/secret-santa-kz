import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeliveryState, GroupStatus } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';

// Анонимная доставка (ADR-38). Получатель указывает пункт выдачи или постамат — не домашний адрес.
// Его видит только Санта получателя; Санта оставляет место и код получения, получатель видит посылку без имени отправителя.

const key = (groupId: string) => ['delivery', groupId];
const useDelivery = (groupId: string, status: GroupStatus) =>
  useQuery({ queryKey: [...key(groupId), status], queryFn: () => api<DeliveryState>(`/groups/${groupId}/delivery`), refetchInterval: 60_000 });

const when = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

/** «Кому я дарю»: пункт выдачи получателя и форма «отправил посылку». */
export function GiveDelivery({ groupId, status }: { groupId: string; status: GroupStatus }) {
  const q = useDelivery(groupId, status);
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const d = q.data;
  const [place, setPlace] = useState('');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const send = useAct(() => api<DeliveryState>(`/groups/${groupId}/delivery/parcel`, { body: { place, code: code || null, note: note || null } }), {
    onSuccess: (r) => {
      qc.setQueriesData({ queryKey: key(groupId) }, r);
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      setEditing(false);
      toast('Получатель узнает, где забрать подарок, — но не от кого он');
    },
  });
  const cancel = useAct(() => api<DeliveryState>(`/groups/${groupId}/delivery/parcel`, { method: 'DELETE' }), {
    onSuccess: (r) => qc.setQueriesData({ queryKey: key(groupId) }, r),
  });
  if (!d) return null;
  const open = status === 'drawn';
  if (!d.recipient && !d.sent) return null; // получатель не просил доставку — дарите лично, блок не нужен
  const start = () => {
    setPlace(d.sent?.place ?? (d.recipient ? `${d.recipient.city}, ${d.recipient.point}` : ''));
    setCode(d.sent?.code ?? '');
    setNote(d.sent?.note ?? '');
    setEditing(true);
  };
  return (
    <section className="card stack-sm delivery" aria-labelledby="delivery-give-title">
      <h2 id="delivery-give-title">Отправить посылкой</h2>
      {d.recipient && (
        <div className="delivery-point">
          <small className="muted">Получатель просит доставку сюда — это пункт выдачи, не домашний адрес:</small>
          <p className="delivery-place">
            <strong>{d.recipient.city}</strong>, {d.recipient.point}
          </p>
          {d.recipient.note && <p className="small">«{d.recipient.note}»</p>}
        </div>
      )}
      {d.sent && !editing && (
        <div className="delivery-parcel">
          <p className="small">
            <Icon name="check" size={14} /> Вы отправили {when(d.sent.sentAt)}: {d.sent.place}
            {d.sent.code ? <> · код <strong>{d.sent.code}</strong></> : null}
          </p>
          {d.sent.receivedAt ? (
            <span className="chip chip-ok">Получатель забрал посылку {when(d.sent.receivedAt)}</span>
          ) : open ? (
            <div className="row-gap wrap">
              <button className="btn btn-ghost-paper btn-sm" onClick={start}>
                <Icon name="edit" size={16} /> Изменить
              </button>
              <button className="btn btn-link-danger btn-sm" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
                Отменить отправку
              </button>
            </div>
          ) : null}
        </div>
      )}
      {!d.sent && !editing && open && (
        <>
          <p className="muted small">
            Закажите подарок в этот пункт выдачи на своё имя и номер, а сюда впишите код получения. Получатель увидит место и код от «Тайного Санты» —
            ваше имя он не узнает.
          </p>
          <button className="btn btn-gold btn-block" onClick={start}>
            <Icon name="gift" size={18} /> Я отправил(а) подарок
          </button>
        </>
      )}
      {editing && (
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (place.trim().length >= 3) send.mutate();
          }}
        >
          <label className="field">
            <span>Где забрать</span>
            <input className="input" value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} placeholder="Постамат, пункт выдачи…" />
          </label>
          <label className="field">
            <span>Код получения (если есть)</span>
            <input className="input" value={code} maxLength={64} autoComplete="off" onChange={(e) => setCode(e.target.value)} placeholder="Например, 482913" />
          </label>
          <label className="field">
            <span>Записка (необязательно)</span>
            <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Не подписывайтесь — имена скрываются" />
          </label>
          <p className="muted small">В SMS от магазина может стоять имя заказчика — пересылайте только код.</p>
          <div className="row-gap">
            <button className="btn btn-primary" disabled={place.trim().length < 3 || send.isPending}>
              {d.sent ? 'Сохранить' : 'Сообщить получателю'}
            </button>
            <button type="button" className="btn btn-ghost-paper" onClick={() => setEditing(false)}>
              Отмена
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** «Мой Санта»: посылка для меня и мой пункт выдачи. */
export function SantaDelivery({ groupId, status }: { groupId: string; status: GroupStatus }) {
  const q = useDelivery(groupId, status);
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [city, setCity] = useState('');
  const [point, setPoint] = useState('');
  const [note, setNote] = useState('');
  const save = useAct(() => api<DeliveryState>(`/groups/${groupId}/delivery/me`, { method: 'PUT', body: { city, point, note: note || null } }), {
    onSuccess: (r) => {
      qc.setQueriesData({ queryKey: key(groupId) }, r);
      setEditing(false);
      toast('Пункт выдачи увидит только ваш Санта');
    },
  });
  const drop = useAct(() => api<DeliveryState>(`/groups/${groupId}/delivery/me`, { method: 'DELETE' }), {
    onSuccess: (r) => {
      qc.setQueriesData({ queryKey: key(groupId) }, r);
      toast('Пункт выдачи удалён');
    },
  });
  const got = useAct(() => api<DeliveryState>(`/groups/${groupId}/delivery/received`, { body: {} }), {
    onSuccess: (r) => {
      qc.setQueriesData({ queryKey: key(groupId) }, r);
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      toast('Санта узнает, что подарок у вас 🎉');
    },
  });
  const d = q.data;
  if (!d) return null;
  const canEdit = status !== 'revealed';
  if (!canEdit && !d.incoming) return null;
  const start = () => {
    setCity(d.mine?.city ?? '');
    setPoint(d.mine?.point ?? '');
    setNote(d.mine?.note ?? '');
    setEditing(true);
  };
  return (
    <section className="card stack-sm delivery" aria-labelledby="delivery-santa-title">
      <h2 id="delivery-santa-title">Доставка</h2>
      {d.incoming && (
        <div className="delivery-parcel delivery-incoming">
          <span className="chip chip-gold">
            <Icon name="gift" size={14} /> Санта отправил вам подарок
          </span>
          <p className="delivery-place">{d.incoming.place}</p>
          {d.incoming.code && (
            <p>
              Код получения: <strong className="delivery-code">{d.incoming.code}</strong>
            </p>
          )}
          {d.incoming.note && <p className="small">«{d.incoming.note}»</p>}
          {d.incoming.receivedAt ? (
            <span className="chip chip-ok">Вы забрали {when(d.incoming.receivedAt)}</span>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={() => got.mutate()} disabled={got.isPending}>
              <Icon name="check" size={16} /> Забрал(а)
            </button>
          )}
        </div>
      )}
      {canEdit && !editing && (
        d.mine ? (
          <div className="delivery-point">
            <small className="muted">Ваш пункт выдачи — его видит только ваш Санта:</small>
            <p className="delivery-place">
              <strong>{d.mine.city}</strong>, {d.mine.point}
            </p>
            <div className="row-gap wrap">
              <button className="btn btn-ghost-paper btn-sm" onClick={start}>
                <Icon name="edit" size={16} /> Изменить
              </button>
              <button className="btn btn-link-danger btn-sm" onClick={() => drop.mutate()} disabled={drop.isPending}>
                Убрать
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="muted small">
              Вы в другом городе? Укажите пункт выдачи или постамат — Санта отправит подарок туда, а вы получите код. Домашний адрес не нужен, и кто
              отправитель, вы не узнаете до раскрытия.
            </p>
            <button className="btn btn-ghost-paper btn-block" onClick={start}>
              Указать пункт выдачи
            </button>
          </>
        )
      )}
      {editing && (
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (city.trim() && point.trim().length >= 3) save.mutate();
          }}
        >
          <label className="field">
            <span>Город</span>
            <input className="input" value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} placeholder="Алматы" />
          </label>
          <label className="field">
            <span>Пункт выдачи или постамат</span>
            <input className="input" value={point} maxLength={200} onChange={(e) => setPoint(e.target.value)} placeholder="Постамат Kaspi, ТРЦ Mega, 1 этаж" />
          </label>
          <label className="field">
            <span>Пожелание (необязательно)</span>
            <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Например, забираю после 18:00" />
          </label>
          <p className="muted small">Не пишите домашний адрес и телефон. После раскрытия пар пункт удалится сам.</p>
          <div className="row-gap">
            <button className="btn btn-primary" disabled={!city.trim() || point.trim().length < 3 || save.isPending}>
              Сохранить
            </button>
            <button type="button" className="btn btn-ghost-paper" onClick={() => setEditing(false)}>
              Отмена
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
