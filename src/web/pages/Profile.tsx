import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { Avatar as AvatarId, Me, TelegramLink } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useMe } from '../lib/hooks';
import { resetSession } from '../lib/queryClient';
import { AvatarPicker } from '../components/AvatarPicker';
import { ConfirmSheet } from '../components/Sheet';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';

export function ProfilePage() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>('santa');
  const [tgMissing, setTgMissing] = useState(false);
  const [del, setDel] = useState(false);

  useEffect(() => {
    if (me) {
      setName(me.name);
      setAvatar(me.avatar);
    }
  }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useAct(() => api<Me>('/me', { method: 'PATCH', body: { name: name.trim(), avatar } }), {
    onSuccess: (m) => {
      qc.setQueryData(['me'], m);
      toast('Профиль сохранён');
    },
  });
  const tg = useAct(() => api<TelegramLink>('/me/telegram', { method: 'POST' }), {
    onSuccess: (r) => {
      if (!r.configured || !r.url) setTgMissing(true);
      else {
        setTgMissing(false);
        window.open(r.url, '_blank', 'noopener');
      }
    },
  });
  const logout = useAct(() => api('/auth/logout', { method: 'POST' }), {
    onSuccess: () => resetSession('/'),
    onError: () => resetSession('/'),
  });
  const remove = useAct(() => api('/me', { method: 'DELETE' }), { onSuccess: () => resetSession('/') });

  if (!me) return null;
  const dirty = name.trim() !== me.name || avatar !== me.avatar;

  return (
    <div className="stack">
      <Link to="/" className="back-link">
        <Icon name="back" size={18} /> Мои группы
      </Link>
      <h1>Профиль</h1>

      <form
        className="card stack-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && name.trim()) save.mutate();
        }}
      >
        <label className="field">
          <span>Имя</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
        </label>
        <div className="field">
          <span>Аватар</span>
          <AvatarPicker value={avatar} onChange={setAvatar} />
        </div>
        <button className="btn btn-primary btn-block" disabled={!dirty || !name.trim() || save.isPending}>
          {save.isPending ? 'Сохраняем…' : 'Сохранить'}
        </button>
      </form>

      <section className="card stack-sm">
        <h2>Telegram</h2>
        {me.telegramLinked ? (
          <p className="notice notice-ok">Telegram подключён: уведомления придут в бота.</p>
        ) : (
          <p className="muted">Подключите бота, чтобы получать «Жеребьёвка прошла» и новые сообщения от Тайного Санты прямо в Telegram.</p>
        )}
        <button className="btn btn-ghost-paper btn-block" onClick={() => tg.mutate()} disabled={tg.isPending}>
          {me.telegramLinked ? 'Подключить заново' : 'Подключить Telegram'}
        </button>
        {tgMissing && <p className="notice notice-warn">Бот пока не настроен. Уведомления доступны в приложении — колокольчик в шапке.</p>}
      </section>

      <section className="card stack-sm">
        <h2>Аккаунт</h2>
        <button className="btn btn-ghost-paper btn-block" onClick={() => logout.mutate()} disabled={logout.isPending}>
          Выйти
        </button>
        <button className="btn btn-link-danger" onClick={() => setDel(true)}>
          Удалить аккаунт
        </button>
      </section>

      <ConfirmSheet
        open={del}
        onClose={() => setDel(false)}
        title="Удалить аккаунт?"
        confirmLabel="Удалить навсегда"
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
      >
        <p>Что произойдёт:</p>
        <ul className="bullets">
          <li>ваше имя, аватар и связь с Telegram будут стёрты;</li>
          <li>вишлисты и сообщения в чатах удалятся;</li>
          <li>если жеребьёвка уже прошла, вы останетесь в группе безымянным участником, а пары не изменятся — иначе кто-то мог бы вычислить Санту;</li>
          <li>вернуть аккаунт будет нельзя.</li>
        </ul>
      </ConfirmSheet>
    </div>
  );
}
