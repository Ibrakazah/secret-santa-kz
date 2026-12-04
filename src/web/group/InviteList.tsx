import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { InviteList as InviteListDTO, PersonalInvite } from '../../shared/api';
import { INVITES_MAX } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { copyText } from '../lib/format';
import { useToast } from '../components/Toast';
import { Icon } from '../components/Icon';

// Корпоративный режим (ADR-36): организатор вставляет список сотрудников — у каждого своя ссылка,
// и видно, кто уже вступил. Писем приложение не рассылает: ссылки уходят через рабочую почту или мессенджер.

const linkOf = (code: string) => `${location.origin}/j/${code}`;
const SHOW = 15;

function csv(items: PersonalInvite[]) {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows = items.map((i) => [i.name, i.contact ?? '', linkOf(i.code), i.joined ? `вступил(а)${i.joinedName ? ` как ${i.joinedName}` : ''}` : 'ждём'].map(q).join(';'));
  // BOM — чтобы Excel открыл кириллицу без «кракозябр»
  return '﻿' + ['Имя;Контакт;Ссылка;Статус', ...rows].join('\r\n');
}

export function InviteList({ groupId, groupName, open }: { groupId: string; groupName: string; open: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['invites', groupId], queryFn: () => api<InviteListDTO>(`/groups/${groupId}/invites`) });
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState('');
  const [all, setAll] = useState(false);

  const imp = useAct(() => api<InviteListDTO>(`/groups/${groupId}/invites/import`, { body: { text } }), {
    onSuccess: (r) => {
      qc.setQueryData(['invites', groupId], r);
      setText('');
      setAdding(false);
      toast(r.skipped ? `Список обновлён, пропущено строк: ${r.skipped} (заголовок, пустые или повторы)` : 'Список обновлён — у каждого своя ссылка');
    },
  });
  const del = useAct((id: string) => api<InviteListDTO>(`/groups/${groupId}/invites/${id}`, { method: 'DELETE' }), {
    onSuccess: (r) => qc.setQueryData(['invites', groupId], r),
  });

  const items = q.data?.items ?? [];
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = f ? items.filter((i) => `${i.name} ${i.contact ?? ''} ${i.joinedName ?? ''}`.toLowerCase().includes(f)) : items;
    // сначала те, кого ждём: их надо дозвать
    return [...list].sort((a, b) => Number(a.joined) - Number(b.joined) || a.name.localeCompare(b.name, 'ru', { numeric: true }));
  }, [items, filter]);

  if (q.isLoading) return null;
  if (!open && !items.length) return null; // после жеребьёвки список нужен только как отчёт

  const copyOne = async (i: PersonalInvite) => {
    const ok = await copyText(`${i.name}, вас приглашают в «Тайного Санту» группы «${groupName}»: ${linkOf(i.code)}`);
    toast(ok ? `Ссылка для «${i.name}» скопирована` : 'Не получилось скопировать', ok ? undefined : 'error');
  };
  const copyAll = async () => {
    const wait = items.filter((i) => !i.joined);
    const ok = await copyText(wait.map((i) => `${i.name}${i.contact ? ` (${i.contact})` : ''}: ${linkOf(i.code)}`).join('\n'));
    toast(ok ? `Скопированы ссылки тех, кто ещё не вступил: ${wait.length}` : 'Не получилось скопировать', ok ? undefined : 'error');
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([csv(items)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `santa-${groupName.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40) || 'group'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const form = (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) imp.mutate();
      }}
    >
      <label className="field">
        <span>Список: по человеку в строке</span>
        <small className="muted">«Имя; почта или телефон» — можно вставить столбцы прямо из Excel или Google Таблиц. Контакт необязателен.</small>
        <textarea
          className="input mono"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'Айгерим Сапарова; aigerim@company.kz\nБекзат Нурланов; +7 701 000 00 00\nДана Ким'}
          aria-label="Список участников"
        />
      </label>
      <div className="row-gap">
        <button className="btn btn-primary" disabled={!text.trim() || imp.isPending}>
          {imp.isPending ? 'Создаём ссылки…' : 'Создать ссылки'}
        </button>
        {items.length > 0 && (
          <button type="button" className="btn btn-ghost-paper" onClick={() => setAdding(false)}>
            Отмена
          </button>
        )}
      </div>
    </form>
  );

  return (
    <section className="card stack-sm invite-list" aria-labelledby="invite-list-title">
      <div className="card-head">
        <h2 id="invite-list-title">Список участников</h2>
        {items.length > 0 && <span className="chip">{q.data!.joined} из {items.length} вступили</span>}
      </div>
      {!items.length ? (
        <>
          <p className="muted">Для офиса и больших групп (до {INVITES_MAX} человек): вставьте список — у каждого будет своя ссылка, а здесь видно, кто уже вступил и кого дозвать.</p>
          {form}
        </>
      ) : (
        <>
          <div className="invite-list-bar" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={q.data!.joined} aria-label="Вступили из списка">
            <i style={{ width: `${(q.data!.joined / items.length) * 100}%` }} />
          </div>
          <div className="row-gap wrap">
            {open && items.some((i) => !i.joined) && (
              <button className="btn btn-gold btn-sm" onClick={copyAll}>
                <Icon name="copy" size={16} /> Ссылки тех, кто не вступил
              </button>
            )}
            <button className="btn btn-ghost-paper btn-sm" onClick={download}>
              Скачать таблицу (CSV)
            </button>
            {open && !adding && (
              <button className="btn btn-ghost-paper btn-sm" onClick={() => setAdding(true)}>
                <Icon name="plus" size={16} /> Добавить людей
              </button>
            )}
          </div>
          {adding && form}
          {items.length > 8 && (
            <input className="input" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Найти по имени или контакту" aria-label="Поиск по списку" />
          )}
          <ul className="invite-rows">
            {(all || filter ? shown : shown.slice(0, SHOW)).map((i) => (
              <li key={i.id} className={i.joined ? 'is-joined' : ''}>
                <div className="invite-who">
                  <strong>{i.name}</strong>
                  <small className="muted">
                    {i.joined ? `вступил(а)${i.joinedName && i.joinedName !== i.name ? ` как ${i.joinedName}` : ''}` : i.contact ?? 'ждём'}
                  </small>
                </div>
                {i.joined ? (
                  <span className="chip chip-ok" aria-label="Вступил(а)">
                    <Icon name="check" size={14} />
                  </span>
                ) : (
                  open && (
                    <>
                      <button className="icon-btn dark" onClick={() => copyOne(i)} aria-label={`Скопировать ссылку для ${i.name}`}>
                        <Icon name="copy" size={18} />
                      </button>
                      <button className="icon-btn dark" onClick={() => del.mutate(i.id)} disabled={del.isPending} aria-label={`Убрать ${i.name} из списка`}>
                        <Icon name="x" size={18} />
                      </button>
                    </>
                  )
                )}
              </li>
            ))}
          </ul>
          {!filter && !all && shown.length > SHOW && (
            <button className="btn btn-ghost-paper btn-sm" onClick={() => setAll(true)}>
              Показать всех · {shown.length}
            </button>
          )}
          {filter && !shown.length && <p className="muted">Никого не нашли.</p>}
        </>
      )}
    </section>
  );
}
