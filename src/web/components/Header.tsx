import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useMe, useNotifications, useAct } from '../lib/hooks';
import { api } from '../lib/api';
import { relTime } from '../lib/format';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

function Bell() {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data } = useNotifications(true);
  const read = useAct((ids?: string[]) => api('/notifications/read', { body: ids ? { ids } : {} }), {
    invalidate: [['notifications']],
    silent: true,
  });
  const unread = data?.unread ?? 0;
  return (
    <>
      <button
        className="icon-btn bell"
        aria-label={unread ? `Уведомления, непрочитанных: ${unread}` : 'Уведомления'}
        onClick={() => {
          setOpen(true);
          qc.invalidateQueries({ queryKey: ['notifications'] });
        }}
      >
        <Icon name="bell" size={22} />
        {unread > 0 && <span className="dot-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Уведомления"
        footer={
          unread > 0 ? (
            <button className="btn btn-ghost-paper btn-block" onClick={() => read.mutate(undefined)}>
              <Icon name="check" size={18} /> Прочитать все
            </button>
          ) : undefined
        }
      >
        {!data?.items.length ? (
          <p className="muted center-text">Пока тишина. Здесь появятся новости о жеребьёвке, сообщениях и подарках.</p>
        ) : (
          <ul className="notif-list">
            {data.items.map((n) => (
              <li key={n.id}>
                <button
                  className={`notif ${n.read ? '' : 'unread'}`}
                  onClick={() => {
                    if (!n.read) read.mutate([n.id]);
                    setOpen(false);
                    if (n.link) nav(n.link);
                  }}
                >
                  <strong>{n.title}</strong>
                  <span>{n.body}</span>
                  <small>{relTime(n.at)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </>
  );
}

export function Header() {
  const { data: me } = useMe();
  return (
    <header className="topbar">
      <div className="topbar-in">
        <Link to="/" className="brand" aria-label="Тайный Санта — на главную">
          <img src="/favicon.svg" width="34" height="34" alt="" />
          <span>Тайный Санта</span>
        </Link>
        <div className="topbar-right">
          {me && (
            <>
              {me.isCurator && (
                <Link to="/curate" className="icon-btn" aria-label="Каталог подарков: очередь куратора" title="Очередь куратора">
                  <Icon name="gift" size={22} />
                </Link>
              )}
              <Bell />
              <Link to="/profile" className="me-chip" aria-label={`Профиль: ${me.name}`}>
                <Avatar id={me.avatar} size={38} />
                <span className="me-text">
                  <span className="me-name">{me.name}</span>
                  {me.isDemo && <span className="demo-pill">Демо-вход</span>}
                </span>
              </Link>
            </>
          )}
        </div>
      </div>
      <div className="garland" aria-hidden="true" />
    </header>
  );
}
