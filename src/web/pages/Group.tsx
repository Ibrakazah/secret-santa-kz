import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useGroup, useNotifications } from '../lib/hooks';
import { api } from '../lib/api';
import { budgetText, dateRu, daysUntil, plural } from '../lib/format';
import { Illu, IlluEnvelope } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { StatusChip } from '../components/StatusChip';
import { PeopleTab } from '../group/PeopleTab';
import { WishlistTab } from '../group/WishlistTab';
import { ManageTab } from '../group/ManageTab';
import { GiveTab } from '../group/GiveTab';
import { SantaTab } from '../group/SantaTab';
import { useChatUnread } from '../group/ChatTab';
import { isUnwrapped } from '../lib/unwrap';
import { RevealTab } from '../group/RevealTab';
import { ApiError } from '../lib/api';
import { useTitle } from '../lib/title';

type TabId = 'people' | 'wishlist' | 'manage' | 'give' | 'santa' | 'reveal';

const TAB_ICON: Record<TabId, string> = {
  give: 'gift',
  santa: 'envelope',
  wishlist: 'heart',
  people: 'users',
  reveal: 'sparkle',
  manage: 'settings',
};

/** Тонкая гирлянда-разделитель под шапкой группы (18px, на всю ширину, без анимации). */
function GarlandRule() {
  const colors = ['#e04a66', '#f2c14e', '#4fb286', '#7fb4ff'];
  return (
    <svg className="garland-rule" width="100%" height="18" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="garland-rule-pat" width="96" height="18" patternUnits="userSpaceOnUse">
          <path d="M0 3Q12 9 24 3Q36 9 48 3Q60 9 72 3Q84 9 96 3" stroke="#2c4a42" strokeWidth="1.5" fill="none" />
          {colors.map((c, i) => (
            <g key={c} transform={`translate(${12 + i * 24} 0)`} style={{ color: c }}>
              <rect x="-2" y="6" width="4" height="3" rx="1" fill="#2c4a42" />
              <ellipse cx="0" cy="12" rx="4" ry="5.5" fill="currentColor" />
            </g>
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="18" fill="url(#garland-rule-pat)" />
    </svg>
  );
}

function GroupSkeleton() {
  return (
    <div className="stack" role="status" aria-label="Открываем группу…">
      <div className="gs-line" />
      <div className="gs-tabs">
        <span className="gs-pill" />
        <span className="gs-pill" />
        <span className="gs-pill" />
      </div>
      <div className="gs-card" />
    </div>
  );
}

/** На какую вкладку группы ведёт ссылка уведомления: null — на группу вообще, undefined — не на эту группу. */
function noteTab(link: string, groupId: string): string | null | undefined {
  const u = new URL(link, 'http://x');
  const m = u.pathname.match(/^\/g\/([^/]+)(?:\/([^/]+))?\/?$/);
  if (!m || m[1] !== groupId) return undefined;
  if (!m[2]) return null;
  if (m[2] === 'chat') return u.searchParams.get('side') === 'santa' ? 'santa' : 'give';
  return m[2];
}

export function GroupPage() {
  const { id = '', tab } = useParams();
  const nav = useNavigate();
  const q = useGroup(id);
  const status = q.data?.group.status;
  const drawn = status === 'drawn' || status === 'revealed';
  const [sp] = useSearchParams();
  const loc = useLocation();
  // Чат с получателем живёт во «Кому я дарю» (виден после распаковки коробки), с Сантой — в «Мой Санта».
  // Бейдж открытого на экране треда не показываем: он уже читается.
  const unread = useChatUnread(id, drawn, tab === 'santa' ? 'santa' : tab === 'give' && isUnwrapped(id) ? 'recipient' : null);
  const barRef = useRef<HTMLDivElement>(null);

  const isOrg = q.data?.me.isOrganizer ?? false;
  // Порядок вкладок фиксирован: недоступные скрываются, остальные не переставляются.
  const tabs: { id: TabId; label: string; badge?: number; fresh?: boolean }[] = [];
  if (drawn) {
    tabs.push({ id: 'give', label: 'Кому я дарю', badge: unread.recipient });
    tabs.push({ id: 'santa', label: 'Мой Санта', badge: unread.santa });
  }
  tabs.push({ id: 'wishlist', label: 'Вишлист' });
  tabs.push({ id: 'people', label: 'Участники' });
  if (drawn) tabs.push({ id: 'reveal', label: 'Раскрытие', fresh: status === 'revealed' });
  if (isOrg) tabs.push({ id: 'manage', label: 'Управление' });

  const def: TabId = status === 'revealed' ? 'reveal' : status === 'drawn' ? 'give' : 'people';
  const active: TabId = (tabs.find((t) => t.id === tab)?.id ?? def) as TabId;

  // Уведомления этой группы, которые ведут на открытый сейчас экран, считаем прочитанными:
  // человек и так видит то, о чём они сообщают, а счётчик на колокольчике не должен висеть.
  const qc = useQueryClient();
  const notes = useNotifications(!!q.data).data;
  useEffect(() => {
    if (!q.data || !notes) return;
    const ids = notes.items
      .filter((n) => !n.read && n.link && noteTab(n.link, id) !== undefined)
      .filter((n) => {
        const t = noteTab(n.link!, id);
        return t === null || t === active;
      })
      .map((n) => n.id);
    if (!ids.length) return;
    api('/notifications/read', { body: { ids } })
      .then(() => qc.invalidateQueries({ queryKey: ['notifications'] }))
      .catch(() => {});
  }, [notes, active, id, q.data !== undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeLabel = tabs.find((t) => t.id === active)?.label;
  useTitle(q.data ? `${activeLabel} · ${q.data.group.name}` : 'Группа');

  // Активная вкладка — в центр полосы (иначе на мобильном она уходит под правое затухание),
  // а затухание включаем, только когда справа действительно есть ещё вкладки.
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const el = bar.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && bar.scrollWidth > bar.clientWidth) {
      const left = el.offsetLeft - (bar.clientWidth - el.offsetWidth) / 2;
      bar.scrollTo({ left: Math.max(0, left), behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [active, status, q.data !== undefined]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const upd = () => {
      bar.toggleAttribute('data-more', bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 4);
      bar.toggleAttribute('data-less', bar.scrollLeft > 4);
    };
    upd();
    bar.addEventListener('scroll', upd, { passive: true });
    window.addEventListener('resize', upd);
    return () => {
      bar.removeEventListener('scroll', upd);
      window.removeEventListener('resize', upd);
    };
  }, [q.data !== undefined, tabs.length]);

  if (q.isPending) return <GroupSkeleton />;
  const gone = q.isError && q.error instanceof ApiError && (q.error.code === 'not_found' || q.error.code === 'forbidden');
  // Сбой фонового опроса при уже загруженной группе не сносит экран (черновик чата, формы):
  // экран остаётся, сверху — тонкая строка «нет связи». 403/404 — доступа действительно нет.
  if (q.isError && (gone || !q.data)) {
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
      <div className="card center-text group-error" role="alert">
        <Illu name="garland-broken" size={140} />
        <h2>Не достучались до Северного полюса</h2>
        <p className="muted">Проверьте интернет и попробуйте ещё раз.</p>
        <button className="btn btn-primary" onClick={() => q.refetch()}>
          Повторить
        </button>
      </div>
    );
  }
  const d = q.data;
  if (!d) return <GroupSkeleton />;
  const stale = q.isError;
  const g = d.group;
  // Старые ссылки на вкладку «Чаты» (уведомления, Telegram): /g/:id/chat?side=santa|recipient.
  // Сторону знает только адресат ссылки; без параметра — «Кому я дарю».
  if (tab === 'chat') {
    const to = drawn ? (sp.get('side') === 'santa' ? 'santa' : 'give') : '';
    return <Navigate to={`/g/${id}${to ? `/${to}#chat` : ''}`} replace />;
  }
  if (tab && !tabs.some((t) => t.id === tab)) return <Navigate to={`/g/${id}`} replace />;
  const jumpToChat = loc.hash === '#chat';
  const days = daysUntil(g.exchangeDate, g.tz);
  const showCount = status !== 'revealed' && days >= 0 && days < 100;

  return (
    <div className="stack">
      <Link to="/" className="back-link">
        <Icon name="back" size={18} /> Мои группы
      </Link>
      {stale && (
        <p className="stale-note" role="status">
          Нет связи — данные могут быть устаревшими. Обновим сами, когда сеть вернётся.
        </p>
      )}
      <section className="group-head">
        <div className="group-head-main">
          <div className="group-head-top">
            <h1>{g.name}</h1>
            <StatusChip status={g.status} />
          </div>
          <p className="group-meta">
            <span>{d.members.length} {plural(d.members.length, 'участник', 'участника', 'участников')}</span>
            <span>{budgetText(g.budget, g.currency)}</span>
            <span>Вручение {dateRu(g.exchangeDate, false)}</span>
          </p>
        </div>
        {showCount && (
          <div className="group-count" aria-label={days === 0 ? 'Вручение сегодня' : `До вручения ${days} ${plural(days, 'день', 'дня', 'дней')}`}>
            {days === 0 ? (
              <strong className="group-count-today">Сегодня!</strong>
            ) : (
              <>
                <strong>{days}</strong>
                <small>{plural(days, 'день', 'дня', 'дней')} до вручения</small>
              </>
            )}
          </div>
        )}
        <GarlandRule />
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
            <Icon name={TAB_ICON[t.id]} size={18} />
            {t.label}
            {((!!t.badge && t.badge > 0) || (t.fresh && active !== t.id)) && (
              <span className="tab-new" role="img" aria-label={t.badge ? `Непрочитанных: ${t.badge}` : 'Есть новое'} />
            )}
          </button>
        ))}
      </nav>

      <div role="tabpanel" id="group-panel" aria-labelledby={`tab-${active}`}>
        {active === 'people' && <PeopleTab detail={d} />}
        {active === 'wishlist' && <WishlistTab groupId={id} budget={g.budget} currency={g.currency} />}
        {active === 'manage' && <ManageTab detail={d} />}
        {active === 'give' && <GiveTab detail={d} jumpToChat={jumpToChat} />}
        {active === 'santa' && <SantaTab detail={d} jumpToChat={jumpToChat} />}
        {active === 'reveal' && <RevealTab detail={d} />}
      </div>
    </div>
  );
}
