import { useEffect, useState } from 'react';
import { useTitle } from '../lib/title';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { Avatar as AvatarId, Me, TelegramLink } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useGroups, useMe } from '../lib/hooks';
import { resetSession } from '../lib/queryClient';
import { AvatarPicker } from '../components/AvatarPicker';
import { Avatar } from '../components/Avatar';
import { AVATAR_LABELS } from '../lib/avatars';
import { plural } from '../lib/format';
import { ConfirmSheet, Sheet } from '../components/Sheet';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { isMiniApp } from '../lib/telegram';
import { Switch } from '../components/Ui';
import { useSoundOn } from '../components/Header';
import { clearUnwrapped } from '../lib/unwrap';

export function ProfilePage() {
  useTitle('Профиль');
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>('santa');
  const [tgMissing, setTgMissing] = useState(false);
  const [del, setDel] = useState(false);
  const [pick, setPick] = useState(false);
  const groups = useGroups();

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
  const list = groups.data;
  const stats = list
    ? [
        { label: plural(list.length, 'группа', 'группы', 'групп'), value: list.length },
        { label: 'вы организатор', value: list.filter((g) => g.isOrganizer).length },
        { label: 'раскрыто', value: list.filter((g) => g.status === 'revealed').length },
      ]
    : null;

  return (
    <div className="stack">
      <Link to="/" className="back-link">
        <Icon name="back" size={18} /> Мои группы
      </Link>
      <h1>Профиль</h1>

      <form
        className="card pf-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && name.trim()) save.mutate();
        }}
      >
        <div className="pf-head">
          <button type="button" className="pf-ava" onClick={() => setPick(true)} aria-label={`Сменить аватар. Сейчас: ${AVATAR_LABELS[avatar]}`}>
            <Avatar id={avatar} size={96} />
            <span className="pf-ava-edit" aria-hidden="true">
              <Icon name="edit" size={16} />
            </span>
          </button>
          <div className="pf-who">
            <strong className="pf-name">{name.trim() || me.name}</strong>
            <button type="button" className="btn-link pf-change" onClick={() => setPick(true)}>
              Сменить аватар
            </button>
          </div>
        </div>

        {stats && (
          <dl className="pf-stats">
            {stats.map((st) => (
              <div key={st.label}>
                <dt>{st.label}</dt>
                <dd>{st.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <label className="field">
          <span>Имя</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoComplete="off" />
        </label>
        {dirty && (
          <button className="btn btn-primary btn-block" disabled={!name.trim() || save.isPending}>
            {save.isPending ? 'Сохраняем…' : 'Сохранить'}
          </button>
        )}
      </form>

      <Sheet open={pick} onClose={() => setPick(false)} title="Выберите аватар">
        <div className="pf-pick">
          <AvatarPicker
            value={avatar}
            onChange={(a) => {
              setAvatar(a);
              setPick(false);
            }}
          />
        </div>
      </Sheet>

      <section className="card stack-sm pf-tg">
        <div className="pf-tg-head">
          <span className="pf-tg-ico" aria-hidden="true">
            <Icon name="telegram" size={24} />
          </span>
          <h2>Telegram</h2>
        </div>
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
        {!me.telegramLinked && !link && (
          <figure className="pf-sample">
            <figcaption>Пример уведомления</figcaption>
            <div className="pf-sample-msg">
              <strong>Тайный Санта</strong>
              <span>Жеребьёвка прошла. Откройте «Кому я дарю» и узнайте, кому готовить подарок.</span>
            </div>
          </figure>
        )}
        {tgMissing && <p className="notice notice-warn">Бот пока не настроен. Уведомления доступны в приложении — колокольчик в шапке.</p>}
      </section>

      <FestiveBlock />

      <section className="card stack-sm pf-account">
        <h2>Аккаунт</h2>
        {!inTg && (
          <button className="btn btn-ghost-paper btn-block" onClick={() => logout.mutate()} disabled={logout.isPending}>
            Выйти
          </button>
        )}
        {me.hasPassword && <ChangePassword />}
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

/** Праздничные эффекты: звук колокольчиков и повтор распаковки получателя (удобно на демо). */
function FestiveBlock() {
  const [sound, setSound] = useSoundOn();
  const toast = useToast();
  return (
    <section className="card stack-sm pf-festive" aria-labelledby="pf-festive">
      <h2 id="pf-festive">Праздничные эффекты</h2>
      <Switch
        checked={sound}
        onChange={setSound}
        label="Звук колокольчиков"
        hint="Перезвон при раскрытии пар, распаковке подарка и жеребьёвке. По умолчанию выключен."
      />
      <button
        type="button"
        className="btn btn-ghost-paper btn-block"
        onClick={() => {
          const n = clearUnwrapped();
          toast(n ? 'Коробка снова закрыта — загляните в «Кому я дарю»' : 'Коробка снова закрыта', 'info');
        }}
      >
        <Icon name="gift" size={18} /> Показать распаковку снова
      </button>
    </section>
  );
}

/** Смена пароля (ADR-39): с текущим паролем; остальные входы в аккаунт после смены закрываются. */
function ChangePassword() {
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const save = useAct(() => api<Me>('/me/password', { body: { current, password } }), {
    onSuccess: (me) => {
      qc.setQueryData(['me'], me);
      setOpen(false);
      setCurrent('');
      setPassword('');
      toast('Пароль изменён. На других устройствах войдите заново');
    },
  });
  if (!open) {
    return (
      <button className="btn btn-ghost-paper btn-block" onClick={() => setOpen(true)}>
        Сменить пароль
      </button>
    );
  }
  return (
    <form
      className="stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (current && password.length >= 8) save.mutate();
      }}
    >
      <label className="field">
        <span>Текущий пароль</span>
        <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
      </label>
      <label className="field">
        <span>Новый пароль</span>
        <input className="input" type="password" value={password} minLength={8} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
        <small className="muted">Минимум 8 символов. Забыли текущий — выйдите и нажмите «Забыли пароль?» на странице входа.</small>
      </label>
      <div className="row-gap">
        <button className="btn btn-primary" disabled={!current || password.length < 8 || save.isPending}>
          Сохранить
        </button>
        <button type="button" className="btn btn-ghost-paper" onClick={() => setOpen(false)}>
          Отмена
        </button>
      </div>
    </form>
  );
}
