import { useState } from 'react';
import { useTitle } from '../lib/title';
import { Link, useNavigate } from 'react-router-dom';
import { useGroups, useMe } from '../lib/hooks';
import { budgetText, dateRu, plural } from '../lib/format';
import { Empty, ErrorBox } from '../components/Ui';
import { IlluHouse } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { StatusChip } from '../components/StatusChip';

function extractCode(raw: string) {
  const m = raw.match(/\/j\/([A-Za-z0-9]+)/);
  return (m ? m[1] : raw).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function HomePage() {
  useTitle('Мои группы');
  const { data: me } = useMe();
  const groups = useGroups();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const hasGroups = !!groups.data?.length;

  return (
    <div className="stack">
      <section className="greet">
        <h1>С праздником, {me?.name}!</h1>
        <p className="lead">Ваши группы тайного обмена подарками.</p>
      </section>

      {hasGroups ? (
        <>
          <div className="section-head">
            <h2 className="section-title">Мои группы</h2>
            <Link to="/groups/new" className="btn btn-gold btn-sm">
              <Icon name="plus" size={18} /> Создать
            </Link>
          </div>
          {groups.isPending && (
        <div className="stack-sm" aria-busy="true" aria-label="Загружаем группы">
          {[0, 1].map((i) => (
            <div key={i} className="card group-card skeleton-card">
              <span className="shimmer-line" />
              <span className="shimmer-line short" />
            </div>
          ))}
        </div>
      )}
          {groups.isError && <ErrorBox error={groups.error} onRetry={() => groups.refetch()} />}
          {groups.data && groups.data.length === 0 && (
            <div className="card">
              <Empty
                art={<IlluHouse />}
                title="Пока вы ни в одной группе"
                action={
                  <Link to="/groups/new" className="btn btn-primary btn-sm">
                    <Icon name="plus" size={18} /> Создать группу
                  </Link>
                }
              >
                Создайте свою группу и пригласите друзей или коллег — или введите код, который вам прислали.
              </Empty>
            </div>
          )}
          <div className="stack-sm">
            {groups.data?.map((g) => (
              <Link key={g.id} to={`/g/${g.id}`} className="card group-card">
                <div className="group-card-top">
                  <h3>{g.name}</h3>
                  <StatusChip status={g.status} />
                </div>
                <div className="meta-row">
                  <span>
                    {g.memberCount} {plural(g.memberCount, 'участник', 'участника', 'участников')}
                  </span>
                  <span>{budgetText(g.budget, g.currency)}</span>
                  <span>Вручение: {dateRu(g.exchangeDate, false)}</span>
                  {g.isOrganizer && <span className="chip chip-gold">Организатор</span>}
                </div>
              </Link>
            ))}
          </div>
          <form
            className="card code-card"
            onSubmit={(e) => {
              e.preventDefault();
              const c = extractCode(code);
              if (c) nav(`/j/${c}`);
            }}
          >
            <label className="field">
              <span>Есть код приглашения?</span>
              <div className="inline-field">
                <input
                  className="input code-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Код или ссылка"
                  autoCapitalize="characters"
                  autoComplete="off"
                  aria-label="Код приглашения"
                />
                <button className="btn btn-primary" disabled={!extractCode(code)}>
                  Вступить
                </button>
              </div>
            </label>
          </form>
          <Link to="/ideas" className="ideas-banner">
            <span className="ideas-banner-emoji" aria-hidden="true">🎁</span>
            <span className="ideas-banner-text">
              <strong>Что подарить?</strong>
              <small>Подборки идей по интересам и бюджету</small>
            </span>
            <span className="ideas-banner-arrow" aria-hidden="true">→</span>
          </Link>
        </>
      ) : (
        <>
          <div className="row-btns">
            <Link to="/groups/new" className="btn btn-gold btn-block">
              <Icon name="plus" size={20} /> Создать группу
            </Link>
          </div>
          <form
            className="card code-card"
            onSubmit={(e) => {
              e.preventDefault();
              const c = extractCode(code);
              if (c) nav(`/j/${c}`);
            }}
          >
            <label className="field">
              <span>Есть код приглашения?</span>
              <div className="inline-field">
                <input
                  className="input code-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Код или ссылка"
                  autoCapitalize="characters"
                  autoComplete="off"
                  aria-label="Код приглашения"
                />
                <button className="btn btn-primary" disabled={!extractCode(code)}>
                  Вступить
                </button>
              </div>
            </label>
          </form>
          <Link to="/ideas" className="ideas-banner">
            <span className="ideas-banner-emoji" aria-hidden="true">🎁</span>
            <span className="ideas-banner-text">
              <strong>Что подарить?</strong>
              <small>Подборки идей по интересам и бюджету</small>
            </span>
            <span className="ideas-banner-arrow" aria-hidden="true">→</span>
          </Link>
          <h2 className="section-title">Мои группы</h2>
          {groups.isPending && (
        <div className="stack-sm" aria-busy="true" aria-label="Загружаем группы">
          {[0, 1].map((i) => (
            <div key={i} className="card group-card skeleton-card">
              <span className="shimmer-line" />
              <span className="shimmer-line short" />
            </div>
          ))}
        </div>
      )}
          {groups.isError && <ErrorBox error={groups.error} onRetry={() => groups.refetch()} />}
          {groups.data && groups.data.length === 0 && (
            <div className="card">
              <Empty
                art={<IlluHouse />}
                title="Пока вы ни в одной группе"
                action={
                  <Link to="/groups/new" className="btn btn-primary btn-sm">
                    <Icon name="plus" size={18} /> Создать группу
                  </Link>
                }
              >
                Создайте свою группу и пригласите друзей или коллег — или введите код, который вам прислали.
              </Empty>
            </div>
          )}
          <div className="stack-sm">
            {groups.data?.map((g) => (
              <Link key={g.id} to={`/g/${g.id}`} className="card group-card">
                <div className="group-card-top">
                  <h3>{g.name}</h3>
                  <StatusChip status={g.status} />
                </div>
                <div className="meta-row">
                  <span>
                    {g.memberCount} {plural(g.memberCount, 'участник', 'участника', 'участников')}
                  </span>
                  <span>{budgetText(g.budget, g.currency)}</span>
                  <span>Вручение: {dateRu(g.exchangeDate, false)}</span>
                  {g.isOrganizer && <span className="chip chip-gold">Организатор</span>}
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
