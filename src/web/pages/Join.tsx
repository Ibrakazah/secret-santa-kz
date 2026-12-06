import { useEffect, useRef } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAct, useInvite, useMe } from '../lib/hooks';
import { ErrorBox, Spinner } from '../components/Ui';
import { ApiError } from '../lib/api';
import { useTitle } from '../lib/title';
import { Illu } from '../components/Illustrations';
import { InviteEnvelope } from '../components/home/InviteEnvelope';
import { useMainButton } from '../components/TgBridge';
import { AUTO_JOIN_PARAM, resetSession, takeIntent } from '../lib/queryClient';

import { t } from '../i18n';
export function JoinPage() {
  const { code = '' } = useParams();
  const nav = useNavigate();
  const invite = useInvite(code);
  const { data: me, isPending: mePending } = useMe();
  const join = useAct(() => api<{ groupId: string }>(`/invites/${encodeURIComponent(code)}/join`, { method: 'POST' }), {
    invalidate: [['groups']],
    onSuccess: (r) => nav(`/g/${r.groupId}`),
    // already_drawn здесь значит именно «вступить нельзя» (общий текст — «обновите страницу»)
    errors: { already_drawn: t('Жеребьёвка уже прошла — вступить нельзя'), ...(me?.isDemo ? { forbidden: t('Демо-герои вступают только в демо-группы.') } : {}) },
  });
  // Демо-герой открыл приглашение настоящей группы: общий аккаунт туда не пускаем (чужие пары) — объясняем и даём войти под своим именем.
  const demoBlocked = !!me?.isDemo && join.error instanceof ApiError && join.error.code === 'forbidden';
  const relogin = useAct(() => api('/auth/logout', { method: 'POST' }), {
    silent: true,
    onSuccess: () => resetSession(`/auth?next=${encodeURIComponent(`/j/${code}`)}`),
    onError: () => resetSession(`/auth?next=${encodeURIComponent(`/j/${code}`)}`),
  });

  const canJoin = !!me && !!invite.data && invite.data.status === 'open' && !invite.data.isMember;
  // В Mini App «Вступить» — главная кнопка Telegram; обычную на экране тогда не рисуем.
  const tgMain = useMainButton({ text: t('Вступить в группу'), onClick: () => join.mutate(), busy: join.isPending, show: canJoin });

  // Пришли со входа по «Войти и вступить» — вступаем сами, один раз (демо-герою сервер откажет, покажем объяснение).
  const [sp] = useSearchParams();
  const autoJoin = sp.get(AUTO_JOIN_PARAM) === '1';
  const tried = useRef(false);
  useEffect(() => {
    if (autoJoin && canJoin && !tried.current) {
      tried.current = true;
      // параметр из чужой ссылки без метки нашего экрана входа не вступает сам: остаётся обычная кнопка
      if (takeIntent(`/j/${code}`)) join.mutate();
    }
  }, [autoJoin, canJoin, join]);

  useTitle(invite.data ? t('Приглашение в «{name}»', { name: invite.data.name }) : t('Приглашение'));

  if (invite.isPending || mePending) return <Spinner label={t('Открываем приглашение…')} />;
  // Сеть или сервер упали — это не «код неверный»: даём повторить, а не пугаем опечаткой.
  if (invite.isError && !(invite.error instanceof ApiError && invite.error.status === 404)) {
    return (
      <div className="stack">
        <ErrorBox error={invite.error} onRetry={() => invite.refetch()} />
      </div>
    );
  }
  if (invite.isError || !invite.data) {
    return (
      <div className="card center-text invite-card invite-missing">
        <Illu name="return-to-sender" size={140} />
        <h2>{t('Приглашение не найдено')}</h2>
        <p className="muted">{t('Проверьте код: возможно, в нём опечатка, или организатор удалил группу.')}</p>
        <Link to="/" className="btn btn-primary">
          {t('На главную')}
        </Link>
      </div>
    );
  }
  const g = invite.data;
  const closed = g.status !== 'open';
  return (
    <div className="stack">
      <InviteEnvelope invite={g}>
        {g.isMember ? (
          <>
            <p className="muted">{t('Вы уже в этой группе.')}</p>
            <Link to={`/g/${g.groupId}`} className="btn btn-primary btn-block">
              {t('Открыть группу')}
            </Link>
          </>
        ) : closed ? (
          <>
            <p className="notice notice-warn">{t('Жеребьёвка уже прошла — вступить нельзя.')}</p>
            {/* без выхода опоздавший упирался в тупик: даём начать свою игру */}
            <Link to={me ? '/groups/new' : '/'} className="btn btn-primary btn-block">
              {me ? t('Создать группу') : t('На главную')}
            </Link>
          </>
        ) : demoBlocked ? (
          <>
            <p className="notice notice-warn">
              {t('Вы вошли демо-героем. Демо-аккаунты общие, поэтому в группы настоящих людей они не вступают — иначе кто угодно увидел бы чужие пары. Войдите под своим именем: это одно поле.')}
            </p>
            <button className="btn btn-primary btn-block" onClick={() => relogin.mutate()} disabled={relogin.isPending}>
              {t('Войти под своим именем')}
            </button>
          </>
        ) : tgMain ? null : me ? (
          <button className="btn btn-primary btn-block" onClick={() => join.mutate()} disabled={join.isPending}>
            {join.isPending ? t('Вступаем…') : t('Вступить в группу')}
          </button>
        ) : (
          <>
            <Link to={`/auth?next=${encodeURIComponent(`/j/${code}`)}`} className="btn btn-primary btn-block">
              {t('Войти и вступить')}
            </Link>
            <p className="muted small">{t('Войдите или зарегистрируйтесь — и вернётесь сюда, останется нажать «Вступить».')}</p>
          </>
        )}
      </InviteEnvelope>
    </div>
  );
}
