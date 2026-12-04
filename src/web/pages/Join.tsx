import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAct, useInvite, useMe } from '../lib/hooks';
import { budgetText, dateRu, plural } from '../lib/format';
import { ErrorBox, Spinner } from '../components/Ui';
import { ApiError } from '../lib/api';
import { useTitle } from '../lib/title';
import { IlluEnvelope } from '../components/Illustrations';
import { useMainButton } from '../components/TgBridge';

export function JoinPage() {
  const { code = '' } = useParams();
  const nav = useNavigate();
  const invite = useInvite(code);
  const { data: me, isPending: mePending } = useMe();
  const join = useAct(() => api<{ groupId: string }>(`/invites/${encodeURIComponent(code)}/join`, { method: 'POST' }), {
    invalidate: [['groups']],
    onSuccess: (r) => nav(`/g/${r.groupId}`),
  });

  const canJoin = !!me && !!invite.data && invite.data.status === 'open' && !invite.data.isMember;
  // В Mini App «Вступить» — главная кнопка Telegram; обычную на экране тогда не рисуем.
  const tgMain = useMainButton({ text: 'Вступить в группу', onClick: () => join.mutate(), busy: join.isPending, show: canJoin });

  useTitle(invite.data ? `Приглашение в «${invite.data.name}»` : 'Приглашение');

  if (invite.isPending || mePending) return <Spinner label="Открываем приглашение…" />;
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
      <div className="card center-text">
        <IlluEnvelope />
        <h2>Приглашение не найдено</h2>
        <p className="muted">Проверьте код: возможно, в нём опечатка, или организатор удалил группу.</p>
        <Link to="/" className="btn btn-primary">
          На главную
        </Link>
      </div>
    );
  }
  const g = invite.data;
  const closed = g.status !== 'open';
  return (
    <div className="stack">
      <section className="card postcard invite-card">
        <IlluEnvelope />
        <p className="eyebrow">Вас приглашает {g.organizerName}</p>
        <h1>{g.name}</h1>
        <ul className="facts">
          <li>
            <span>Бюджет</span>
            <strong>{budgetText(g.budget, g.currency)}</strong>
          </li>
          <li>
            <span>Вручение</span>
            <strong>{dateRu(g.exchangeDate)}</strong>
          </li>
          <li>
            <span>В группе</span>
            <strong>
              {g.memberCount} {plural(g.memberCount, 'участник', 'участника', 'участников')}
            </strong>
          </li>
        </ul>

        {g.isMember ? (
          <>
            <p className="muted">Вы уже в этой группе.</p>
            <Link to={`/g/${g.groupId}`} className="btn btn-primary btn-block">
              Открыть группу
            </Link>
          </>
        ) : closed ? (
          <p className="notice notice-warn">Жеребьёвка уже прошла — вступить нельзя.</p>
        ) : tgMain ? null : me ? (
          <button className="btn btn-primary btn-block" onClick={() => join.mutate()} disabled={join.isPending}>
            {join.isPending ? 'Вступаем…' : 'Вступить в группу'}
          </button>
        ) : (
          <>
            <Link to={`/auth?next=${encodeURIComponent(`/j/${code}`)}`} className="btn btn-primary btn-block">
              Войти и вступить
            </Link>
            <p className="muted small">Войдите демо-пользователем или зарегистрируйтесь — и вернётесь сюда, останется нажать «Вступить».</p>
          </>
        )}
      </section>
    </div>
  );
}
