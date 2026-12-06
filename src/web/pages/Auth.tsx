import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { AuthConfig, Avatar as AvatarId, Me, MockUser } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useInvite, useMe } from '../lib/hooks';
import { useTitle } from '../lib/title';
import { resetSession, safeNext, afterAuth, TRY_PATH, markIntent, isResettingSession } from '../lib/queryClient';
import { Avatar } from '../components/Avatar';
import { AvatarPicker } from '../components/AvatarPicker';
import { ErrorBox, Spinner } from '../components/Ui';
import { Illu } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { InviteEnvelope } from '../components/home/InviteEnvelope';
import { AVATAR_IDS } from '../lib/avatars';
import { useTgAuthError } from '../components/TgBridge';
import { onTablistKeyDown } from '../lib/tabs';

import { lang, t } from '../i18n';
export function AuthPage() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const inviteCode = /^\/j\/([^/?#]+)/.exec(next)?.[1];
  const invitePreview = useInvite(inviteCode ? decodeURIComponent(inviteCode) : '', !!inviteCode);
  useTitle(t('Вход'));
  const tgError = useTgAuthError();
  const { data: me, isPending } = useMe();
  const config = useQuery({ queryKey: ['auth-config'], queryFn: () => api<AuthConfig>('/auth/config'), retry: false });
  const mockOn = config.isError ? true : !!config.data?.mock;
  const users = useQuery({ queryKey: ['mock-users'], queryFn: () => api<MockUser[]>('/auth/mock-users'), retry: false, enabled: mockOn });
  const [tabSel, setTabSel] = useState<'demo' | 'email' | null>(null);
  const tab: 'demo' | 'email' = !mockOn ? 'email' : (tabSel ?? 'demo');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [resetting, setResetting] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [regAvatar, setRegAvatar] = useState<AvatarId>(AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)]);
  const emailAuth = useAct(
    () =>
      mode === 'login'
        ? api<Me>('/auth/login', { body: { email: email.trim(), password } })
        : api<Me>('/auth/register', { body: { email: email.trim(), password, name: regName.trim(), avatar: regAvatar } }),
    {
      onSuccess: () => resetSession(afterAuth(next)),
      errors: { unauthorized: t('Неверная почта или пароль'), conflict: t('Эта почта уже занята — попробуйте войти') },
    },
  );
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>(AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const login = useAct((userId: string) => api<Me>('/auth/mock-login', { body: { userId } }), {
    onSuccess: () => resetSession(afterAuth(next)),
    onError: () => setBusyId(null),
  });
  const register = useAct(() => api<Me>('/auth/mock-register', { body: { name: name.trim(), avatar, lang: lang() } }), {
    onSuccess: () => resetSession(afterAuth(next)),
  });

  // Проба в одно касание: гостевой аккаунт и сразу пробная группа с ботами (её собирает главная).
  const tryNow = useAct(() => api<Me>('/auth/mock-register', { body: { name: t('Гость'), avatar, lang: lang() } }), {
    onSuccess: () => (markIntent(TRY_PATH), resetSession(TRY_PATH)),
  });

  // Уже вошли — сразу дальше.
  // (если только что вошли здесь же — ждём перезагрузки из resetSession, а не уводим сами)
  if (!isPending && me && !isResettingSession()) return <Navigate to={next} replace />;

  const invite = next.startsWith('/j/');
  const showInvite = !!invitePreview.data;

  return (
    <div className="auth-grid entry-wide">
      <section className="auth-intro">
        {showInvite ? (
          <InviteEnvelope invite={invitePreview.data!} as="h2" compact />
        ) : (
          <>
            <Illu name="pair" size={{ width: 280, height: 160 }} />
            <h1>{t('Кто-то уже думает, что вам подарить')}</h1>
            <p className="lead">
              {invite
                ? t('Вас пригласили в группу обмена подарками. Войдите, чтобы вступить.')
                : t('Анонимный обмен подарками: жеребьёвка, чат с неизвестным и раскрытие в день вручения.')}
            </p>
          </>
        )}
        {showInvite && <h1 className="sr-only">{t('Вход в Тайного Санту')}</h1>}
        {!showInvite && (
          <ol className="auth-steps">
            <li>
              <span className="auth-step-ico">
                <Icon name="dice" size={22} />
              </span>
              {t('Жеребьёвка')}
            </li>
            <li>
              <span className="auth-step-ico">
                <Icon name="chat" size={22} />
              </span>
              {t('Тайный чат')}
            </li>
            <li>
              <span className="auth-step-ico">
                <Icon name="gift" size={22} />
              </span>
              {t('Раскрытие')}
            </li>
          </ol>
        )}
        <p className="auth-note">{t('Бюджет в ₸, товары из Kaspi, Flip и Sulpak')}</p>
        {mockOn && !invite && (
          <button type="button" className="btn btn-gold btn-block auth-try" onClick={() => tryNow.mutate()} disabled={tryNow.isPending}>
            <Icon name="dice" size={20} /> {tryNow.isPending ? t('Собираем группу…') : t('Попробовать за минуту')}
          </button>
        )}
      </section>

      <div className="auth-panel stack">
        {tgError && (
          <p className="notice notice-warn" role="alert">
            {tgError}
          </p>
        )}

        {mockOn && (
          <div className="seg seg-wide" role="tablist" aria-label={t('Способ входа')} onKeyDown={onTablistKeyDown}>
            <button role="tab" tabIndex={tab === 'demo' ? 0 : -1} aria-selected={tab === 'demo'} className={tab === 'demo' ? 'sel' : ''} onClick={() => setTabSel('demo')}>
              {invite ? t('По имени') : t('Выбрать героя')}
            </button>
            <button role="tab" tabIndex={tab === 'email' ? 0 : -1} aria-selected={tab === 'email'} className={tab === 'email' ? 'sel' : ''} onClick={() => setTabSel('email')}>
              {t('По почте')}
            </button>
          </div>
        )}
        {tab === 'demo' && (
          <section className="card postcard">
            <h2>{t('Войти как…')}</h2>
            <p className="muted">
              {invite
                ? t('По приглашению войдите под своим именем — форма ниже. Демо-герои вступают только в демо-группы.')
                : t('Демо-вход: выберите героя, пароль не нужен. Для своей группы — войдите под своим именем.')}
            </p>
            <details className="auth-own" open={invite || undefined}>
              <summary>{t('Войти под своим именем')}</summary>
              <form
                className="stack-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (name.trim()) register.mutate();
                }}
              >
                <label className="field">
                  <span>{t('Как вас зовут')}</span>
                  <input
                    className="input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={40}
                    placeholder={t('Например, Айгерим')}
                    autoComplete="given-name"
                    required
                  />
                </label>
                <div className="field">
                  <span>{t('Аватар')}</span>
                  <AvatarPicker value={avatar} onChange={setAvatar} limit={6} />
                </div>
                <button className="btn btn-primary btn-block" disabled={!name.trim() || register.isPending}>
                  {register.isPending ? t('Входим…') : t('Войти')}
                </button>
                {!name.trim() && <small className="muted">{t('Осталось: имя')}</small>}
              </form>
            </details>
            {users.isPending && <Spinner />}
            {users.isError && <ErrorBox error={users.error} onRetry={() => users.refetch()} />}
            {users.data && !invite && (
              <div className="user-grid">
                {users.data.map((u) => (
                  <button
                    key={u.id}
                    className="user-tile"
                    disabled={login.isPending}
                    onClick={() => {
                      setBusyId(u.id);
                      login.mutate(u.id);
                    }}
                  >
                    <Avatar id={u.avatar} size={64} />
                    <span>{busyId === u.id ? t('Входим…') : u.name}</span>
                  </button>
                ))}
              </div>
            )}
            {users.data && invite && (
              <details className="auth-own auth-heroes">
                <summary>{t('Войти демо-героем')}</summary>
                <div className="user-grid">
                  {users.data.map((u) => (
                    <button
                      key={u.id}
                      className="user-tile"
                      disabled={login.isPending}
                      onClick={() => {
                        setBusyId(u.id);
                        login.mutate(u.id);
                      }}
                    >
                      <Avatar id={u.avatar} size={64} />
                      <span>{busyId === u.id ? t('Входим…') : u.name}</span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </section>
        )}
        {tab === 'email' && resetting && <ResetPassword initialEmail={email} next={next} onBack={() => setResetting(false)} />}
        {tab === 'email' && !resetting && (
          <form
            className="card postcard stack-sm"
            onSubmit={(e) => {
              e.preventDefault();
              emailAuth.mutate();
            }}
          >
            <div className="seg" role="radiogroup" aria-label={t('Вход или регистрация')}>
              <button type="button" role="radio" aria-checked={mode === 'login'} className={mode === 'login' ? 'sel' : ''} onClick={() => setMode('login')}>
                {t('Вход')}
              </button>
              <button type="button" role="radio" aria-checked={mode === 'register'} className={mode === 'register' ? 'sel' : ''} onClick={() => setMode('register')}>
                {t('Регистрация')}
              </button>
            </div>
            {mode === 'register' && (
              <>
                <label className="field">
                  <span>{t('Как вас зовут')}</span>
                  <input className="input" value={regName} onChange={(e) => setRegName(e.target.value)} maxLength={40} autoComplete="given-name" required />
                </label>
                <div className="field">
                  <span>{t('Аватар')}</span>
                  <AvatarPicker value={regAvatar} onChange={setRegAvatar} limit={6} />
                </div>
              </>
            )}
            <label className="field">
              <span>{t('Почта')}</span>
              <input className="input" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </label>
            <label className="field">
              <span>{t('Пароль')}</span>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={mode === 'register' ? 8 : 1}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
              />
              {mode === 'register' && <small className="muted">{t('Минимум 8 символов')}</small>}
            </label>
            <button className="btn btn-primary btn-block" disabled={emailAuth.isPending || !email.trim() || !password || (mode === 'register' && !regName.trim())}>
              {emailAuth.isPending ? t('Секунду…') : mode === 'login' ? t('Войти') : t('Зарегистрироваться')}
            </button>
            {mode === 'login' && (
              <button type="button" className="btn btn-link btn-sm" onClick={() => setResetting(true)}>
                {t('Забыли пароль?')}
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

/** Сброс пароля кодом из Telegram-бота (ADR-39). Почты у нас нет, поэтому работает только с привязанным Telegram — так и пишем. */
function ResetPassword({ initialEmail, next, onBack }: { initialEmail: string; next: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const request = useAct(() => api('/auth/reset/request', { body: { email: email.trim() } }), { onSuccess: () => setSent(true) });
  const confirm = useAct(() => api<Me>('/auth/reset/confirm', { body: { email: email.trim(), code: code.trim(), password } }), {
    onSuccess: () => resetSession(afterAuth(next)),
  });
  return (
    <form
      className="card postcard stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (!sent) request.mutate();
        else confirm.mutate();
      }}
    >
      <h2>{t('Новый пароль')}</h2>
      <p className="muted small">
        {t('Код пришлёт наш Telegram-бот — если вы подключили его в профиле. Без Telegram сбросить пароль нельзя: почтовых писем приложение не отправляет.')}
      </p>
      <label className="field">
        <span>{t('Почта')}</span>
        <input className="input" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required disabled={sent} />
      </label>
      {sent && (
        <>
          <p className="notice small" role="status">
            {t('Если такая почта зарегистрирована и Telegram подключён, бот уже прислал код. Он действует 15 минут.')}
          </p>
          <label className="field">
            <span>{t('Код из Telegram')}</span>
            <input className="input" inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />
          </label>
          <label className="field">
            <span>{t('Новый пароль')}</span>
            <input className="input" type="password" value={password} minLength={8} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
            <small className="muted">{t('Минимум 8 символов')}</small>
          </label>
        </>
      )}
      <button
        className="btn btn-primary btn-block"
        disabled={!sent ? request.isPending || !email.trim() : confirm.isPending || code.length !== 6 || password.length < 8}
      >
        {!sent ? (request.isPending ? t('Секунду…') : t('Прислать код')) : confirm.isPending ? t('Секунду…') : t('Сохранить и войти')}
      </button>
      <div className="row-gap wrap">
        <button type="button" className="btn btn-link btn-sm" onClick={onBack}>
          {t('Назад ко входу')}
        </button>
        {sent && (
          <button type="button" className="btn btn-link btn-sm" onClick={() => { setSent(false); setCode(''); }}>
            {t('Прислать код ещё раз')}
          </button>
        )}
      </div>
    </form>
  );
}
