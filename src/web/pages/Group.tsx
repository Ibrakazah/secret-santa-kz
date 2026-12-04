import { useEffect, useRef } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ChatSide } from '../../shared/api';
import { useGroup } from '../lib/hooks';
import { budgetText, dateRu, daysUntil, plural } from '../lib/format';
import { ErrorBox, Spinner } from '../components/Ui';
import { IlluEnvelope } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { StatusChip } from '../components/StatusChip';
import { PeopleTab } from '../group/PeopleTab';
import { WishlistTab } from '../group/WishlistTab';
import { ManageTab } from '../group/ManageTab';
import { GiveTab } from '../group/GiveTab';
import { SantaTab } from '../group/SantaTab';
import { ChatTab, useChatUnread } from '../group/ChatTab';
import { RevealTab } from '../group/RevealTab';
import { ApiError } from '../lib/api';
import { useTitle } from '../lib/title';

type TabId = 'people' | 'wishlist' | 'manage' | 'give' | 'santa' | 'chat' | 'reveal';

export function GroupPage() {
  const { id = '', tab } = useParams();
  const nav = useNavigate();
  const q = useGroup(id);
  const status = q.data?.group.status;
  const drawn = status === 'drawn' || status === 'revealed';
  const [sp, setSp] = useSearchParams();
  const side: ChatSide = sp.get('side') === 'santa' ? 'santa' : 'recipient';
  const unread = useChatUnread(id, drawn, tab === 'chat' ? side : null);
  const barRef = useRef<HTMLDivElement>(null);

  const isOrg = q.data?.me.isOrganizer ?? false;
  const tabs: { id: TabId; label: string; badge?: number }[] = [];
  if (status === 'revealed') tabs.push({ id: 'reveal', label: 'Раскрытие' });
  if (drawn) {
    tabs.push({ id: 'give', label: 'Кому я дарю' });
    tabs.push({ id: 'santa', label: 'Мой Санта' });
    tabs.push({ id: 'chat', label: 'Чаты', badge: unread.total });
  }
  tabs.push({ id: 'people', label: 'Участники' });
  tabs.push({ id: 'wishlist', label: 'Мой вишлист' });
  if (status === 'drawn') tabs.push({ id: 'reveal', label: 'Раскрытие' });
  if (isOrg) tabs.push({ id: 'manage', label: 'Управление' });

  const def: TabId = status === 'revealed' ? 'reveal' : status === 'drawn' ? 'give' : 'people';
  const active: TabId = (tabs.find((t) => t.id === tab)?.id ?? def) as TabId;

  const activeLabel = tabs.find((t) => t.id === active)?.label;
  useTitle(q.data ? `${activeLabel} · ${q.data.group.name}` : 'Группа');

  useEffect(() => {
    barRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [active, status]);

  if (q.isPending) return <Spinner label="Открываем группу…" />;
  if (q.isError) {
    const gone = q.error instanceof ApiError && (q.error.code === 'not_found' || q.error.code === 'forbidden');
    return gone ? (
      <div className="card center-text">
        <IlluEnvelope />
        <h2>Группа не найдена</h2>
        <p className="muted">Возможно, вы не в этой группе. Если у вас есть код приглашения — введите его на главной.</p>
        <Link to="/" className="btn btn-primary">
          На главную
        </Link>
      </div>
    ) : (
      <ErrorBox error={q.error} onRetry={() => q.refetch()} />
    );
  }
  const d = q.data;
  const g = d.group;
  if (tab && !tabs.some((t) => t.id === tab)) return <Navigate to={`/g/${id}`} replace />;
  const days = daysUntil(g.exchangeDate, g.tz);

  return (
    <div className="stack">
      <Link to="/" className="back-link">
        <Icon name="back" size={18} /> Мои группы
      </Link>
      <section className="group-head">
        <div className="group-head-top">
          <h1>{g.name}</h1>
          <StatusChip status={g.status} />
        </div>
        <div className="meta-row on-dark">
          <span>{d.members.length} {plural(d.members.length, 'участник', 'участника', 'участников')}</span>
          <span>{budgetText(g.budget, g.currency)}</span>
          <span>Вручение {dateRu(g.exchangeDate, false)}</span>
          {days > 0 && days < 60 && status !== 'revealed' && <span className="chip chip-gold">через {days} {plural(days, 'день', 'дня', 'дней')}</span>}
          {days === 0 && status !== 'revealed' && <span className="chip chip-gold">сегодня!</span>}
        </div>
      </section>

      <nav
        className="tabs"
        role="tablist"
        aria-label="Разделы группы"
        ref={barRef}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!step && e.key !== 'Home' && e.key !== 'End') return;
          e.preventDefault();
          const i = tabs.findIndex((t) => t.id === active);
          const n = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + step + tabs.length) % tabs.length;
          nav(`/g/${id}/${tabs[n].id}`, { replace: true });
          requestAnimationFrame(() => barRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[n]?.focus());
        }}
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            aria-controls="group-panel"
            tabIndex={active === t.id ? 0 : -1}
            aria-selected={active === t.id}
            className={`tab ${active === t.id ? 'on' : ''}`}
            onClick={() => nav(`/g/${id}/${t.id}`, { replace: true })}
          >
            {t.label}
            {!!t.badge && t.badge > 0 && <span className="tab-badge" aria-label={`Непрочитанных: ${t.badge}`}>{t.badge > 9 ? '9+' : t.badge}</span>}
          </button>
        ))}
      </nav>

      <div role="tabpanel" id="group-panel" aria-labelledby={`tab-${active}`}>
        {active === 'people' && <PeopleTab detail={d} />}
        {active === 'wishlist' && <WishlistTab groupId={id} budget={g.budget} currency={g.currency} />}
        {active === 'manage' && <ManageTab detail={d} />}
        {active === 'give' && <GiveTab detail={d} />}
        {active === 'santa' && <SantaTab detail={d} />}
        {active === 'chat' && <ChatTab groupId={id} unread={unread} side={side} setSide={(x) => setSp({ side: x }, { replace: true })} />}
        {active === 'reveal' && <RevealTab detail={d} />}
      </div>
    </div>
  );
}
