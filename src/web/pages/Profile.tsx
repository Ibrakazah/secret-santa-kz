import { useEffect, useState } from 'react';
import { useTitle } from '../lib/title';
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
import { isMiniApp } from '../lib/telegram';

export function ProfilePage() {
  useTitle('Профиль');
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
  const [link, setLink] = useState<TelegramLink | null>(null);
  const tg = useAct(() => api<TelegramLink>('/me/telegram', { method: 'POST' }), {
    onSuccess: (r) => {
      setTgMissing(!r.configured || !r.url);
      // Ссылку показываем кнопкой, а не window.open: после await браузеры (Safari) блокируют всплывающее окно.
      setLink(r.configured && r.url ? r : null);
    },
  });
  const tgTest = useAct(() => api('/me/telegram/test', { method: 'POST' }), { onSuccess: () => toast('Отправили — проверьте чат с ботом') });

  // Пока ждём привязку — раз в 3 секунды спрашиваем статус, чтобы профиль сам показал «подключено».
  const wasLinked = me?.telegramLinked;
  useEffect(() => {
    if (!link) return;
    const t = setInterval(async () => {
      const m = await api<Me>('/me').catch(() => null);
      if (m?.telegramLinked && !wasLinked) {
        qc.setQueryData(['me'], m);
        setLink(null);
        toast('Telegram подключён');
      }
    }, 3000);
    const stop = setTimeout(() => clearInterval(t), 30 * 60_000);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
  }, [link, wasLinked]); // eslint-disable-line react-hooks/exhaustive-deps
  const logout = useAct(() => api('/auth/logout', { method: 'POST' }), {
    onSuccess: () => resetSession('/'),
    onError: () => resetSession('/'),
  });
  const remove = useAct(() => api('/me', { method: 'DELETE' }), { onSuccess: () => resetSession('/') });

  if (!me) return null;
  const inTg = isMiniApp() && me.telegramLinked;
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
        {inTg ? (
          <p className="notice notice-ok">Telegram подключён автоматически: уведомления придут в чат с ботом.</p>
        ) : me.telegramLinked ? (
          <p className="notice notice-ok">Telegram подключён: уведомления придут в бота.</p>
        ) : (
          <p className="muted">Подключите бота, чтобы получать «Жеребьёвка прошла» и новые сообщения от Тайного Санты прямо в Telegram.</p>
        )}
        {inTg ? null : link?.url ? (
          <div className="tg-link stack-sm">
            <a className="btn btn-primary btn-block" href={link.url} target="_blank" rel="noopener noreferrer">
              Открыть @{link.bot} и нажать «Start»
            </a>
            <p className="muted small">
              Если чат с ботом уже был открыт и ничего не произошло — скопируйте код и отправьте его боту обычным сообщением. Код действует 30 минут.
            </p>
            <div className="tg-code">
              <code>{link.code}</code>
              <button
                type="button"
                className="btn btn-sm btn-ghost-paper"
                onClick={() => navigator.clipboard?.writeText(link.code ?? '').then(() => toast('Код скопирован'), () => {})}
              >
                <Icon name="copy" size={16} /> Копировать
              </button>
            </div>
            <p className="hint-wait small" aria-live="polite">
              <span className="dot-pulse" aria-hidden="true" /> {me.telegramLinked ? 'Бот ответит «Готово», когда чат переподключится.' : 'Ждём ответа от бота…'}
            </p>
          </div>
        ) : (
          <button className="btn btn-ghost-paper btn-block" onClick={() => tg.mutate()} disabled={tg.isPending}>
            {tg.isPending ? 'Готовим ссылку…' : me.telegramLinked ? 'Подключить заново' : 'Подключить Telegram'}
          </button>
        )}
        {me.telegramLinked && !link && (
          <button className="btn btn-link" onClick={() => tgTest.mutate()} disabled={tgTest.isPending}>
            Прислать пробное сообщение
          </button>
        )}
        {tgMissing && <p className="notice notice-warn">Бот пока не настроен. Уведомления доступны в приложении — колокольчик в шапке.</p>}
      </section>

      <section className="card stack-sm">
        <h2>Аккаунт</h2>
        {!inTg && (
          <button className="btn btn-ghost-paper btn-block" onClick={() => logout.mutate()} disabled={logout.isPending}>
            Выйти
          </button>
        )}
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
