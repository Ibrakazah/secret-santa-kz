import { useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useGroup } from '../lib/hooks';
import { noteTab, useMarkNotesRead } from '../lib/notes';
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
import { TrialChecklist, isTrialGroup } from '../group/TrialChecklist';
import { ApiError } from '../lib/api';
import { useTitle } from '../lib/title';
import { onTablistKeyDown } from '../lib/tabs';

import { t } from '../i18n';
type TabId = 'people' | 'wishlist' | 'manage' | 'give' | 'santa' | 'reveal';

const TAB_ICON: Record<TabId, string> = {
  give: 'gift',
  santa: 'envelope',
  wishlist: 'heart',
  people: 'users',
  reveal: 'sparkle',
  manage: 'settings',
};

/** Вкладка по умолчанию, если в адресе её нет или она сейчас недоступна. */
function defaultTab(status: string | undefined): TabId {
  if (status === 'revealed') return 'reveal';
  if (status === 'drawn') return 'give';
  return 'people';
}

/** Тонкая гирлянда-разделитель под шапкой группы (18px, на всю ширину): лампочки горят и мерцают каждая в своём ритме. */
const RULE_COLORS = ['#e04a66', '#f2c14e', '#4fb286', '#7fb4ff'];
const RULE_N = 44; // 44 × 24 px — шире любой страницы, лишнее обрезается
function GarlandRule() {
  let wire = 'M0 3';
  for (let k = 0; k < RULE_N; k++) wire += ` Q${k * 24 + 12} 9 ${(k + 1) * 24} 3`;
  return (
    <svg className="garland-rule" width="100%" height="18" viewBox={`0 0 ${RULE_N * 24} 18`} preserveAspectRatio="xMinYMid slice" aria-hidden="true" focusable="false">
      <defs>
        {RULE_COLORS.map((c, i) => (
          <radialGradient key={c} id={`rule-halo-${i}`}>
            <stop offset="0" stopColor={c} stopOpacity=".95" />
            <stop offset=".45" stopColor={c} stopOpacity=".38" />
            <stop offset="1" stopColor={c} stopOpacity="0" />
          </radialGradient>
        ))}
      </defs>
      <path d={wire} stroke="#2c4a42" strokeWidth="1" fill="none" />
      {Array.from({ length: RULE_N }, (_, k) => {
        const x = k * 24 + 12;
        return (
          <g key={k} className={`bulb-lamp bulb-fx-${k % 3}`} style={{ ['--i' as string]: k, ['--d' as string]: `${(1.3 + ((k * 7) % 5) * 0.35).toFixed(2)}s`, color: RULE_COLORS[k % 4] }}>
            <circle className="bulb-halo" cx={x} cy="12" r="10" fill={`url(#rule-halo-${k % 4})`} />
            <rect x={x - 2} y="6" width="4" height="3" rx="1" fill="#2c4a42" />
            <ellipse className="bulb-glass" cx={x} cy="12" rx="3.6" ry="5" fill="currentColor" />
            <ellipse className="bulb-core" cx={x - 0.9} cy="10.6" rx="1.2" ry="2" fill="#fff" />
          </g>
        );
      })}
    </svg>
  );
}

function GroupSkeleton() {
  return (
    <div className="stack" role="status" aria-label={t('Открываем группу…')}>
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
  const isOrg = q.data?.me.isOrganizer ?? false;
  const allowed = (t?: string): t is TabId =>
    !!t && (['wishlist', 'people'].includes(t) || (drawn && ['give', 'santa', 'reveal'].includes(t)) || (isOrg && t === 'manage'));
  const shown: TabId = allowed(tab) ? tab : defaultTab(status);
  const unreadThread = shown === 'santa' ? 'santa' : shown === 'give' && isUnwrapped(id) ? 'recipient' : null;
  const unread = useChatUnread(id, drawn, unreadThread);
  const barRef = useRef<HTMLDivElement>(null);

  // Порядок вкладок фиксирован: недоступные скрываются, остальные не переставляются.
  const tabs: { id: TabId; label: string; badge?: number; fresh?: boolean }[] = [];
  if (drawn) {
    tabs.push({ id: 'give', label: t('Кому я дарю'), badge: unread.recipient });
    tabs.push({ id: 'santa', label: t('Мой Санта'), badge: unread.santa });
  }
  tabs.push({ id: 'wishlist', label: t('Вишлист') });
  tabs.push({ id: 'people', label: t('Участники') });
  if (drawn) tabs.push({ id: 'reveal', label: t('Раскрытие'), fresh: status === 'revealed' });
  if (isOrg) tabs.push({ id: 'manage', label: t('Управление') });

  const active: TabId = shown;

  // Уведомления этой группы, которые ведут на открытый сейчас экран, считаем прочитанными:
  // человек и так видит то, о чём они сообщают, а счётчик на колокольчике не должен висеть.
  // Сообщения чата — нет: чат может быть ещё скрыт (коробка не распакована), их гасит сам блок чата.
  useMarkNotesRead(!!q.data, (n) => {
    if (n.kind === 'message') return false;
    const t = noteTab(n.link!, id);
    return t === null || (t !== undefined && t === active);
  }, [active, id]);

  const activeLabel = tabs.find((t) => t.id === active)?.label;
  useTitle(q.data ? `${activeLabel} · ${q.data.group.name}` : t('Группа'));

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
        <h2>{t('Группа не найдена')}</h2>
        <p className="muted">{t('Возможно, вы не в этой группе. Если у вас есть код приглашения — введите его на главной.')}</p>
        <Link to="/" className="btn btn-primary">
          {t('На главную')}
        </Link>
      </div>
    ) : (
      <div className="card center-text group-error" role="alert">
        <Illu name="garland-broken" size={140} />
        <h2>{t('Не достучались до Северного полюса')}</h2>
        <p className="muted">{t('Проверьте интернет и попробуйте ещё раз.')}</p>
        <button className="btn btn-primary" onClick={() => q.refetch()}>
          {t('Повторить')}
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
        <Icon name="back" size={18} /> {t('Мои группы')}
      </Link>
      {stale && (
        <p className="stale-note" role="status">
          {t('Нет связи — данные могут быть устаревшими. Обновим сами, когда сеть вернётся.')}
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
            <span>{t('Вручение {date}', { date: dateRu(g.exchangeDate, false) })}</span>
          </p>
        </div>
        {showCount && (
          <div className="group-count" aria-label={days === 0 ? t('Вручение сегодня') : t('До вручения {n} {unit}', { n: days, unit: plural(days, 'день', 'дня', 'дней') })}>
            {days === 0 ? (
              <strong className="group-count-today">{t('Сегодня!')}</strong>
            ) : (
              <>
                <strong>{days}</strong>
                <small>{t('{unit} до вручения', { unit: plural(days, 'день', 'дня', 'дней') })}</small>
              </>
            )}
          </div>
        )}
        <GarlandRule />
      </section>

      {isTrialGroup(d) && <TrialChecklist detail={d} />}

      <nav
        className="tabs"
        role="tablist"
        aria-label={t('Разделы группы')}
        ref={barRef}
        onKeyDown={onTablistKeyDown}
      >
        {tabs.map((tb) => (
          <button
            key={tb.id}
            id={`tab-${tb.id}`}
            role="tab"
            aria-controls="group-panel"
            tabIndex={active === tb.id ? 0 : -1}
            aria-selected={active === tb.id}
            className={`tab ${active === tb.id ? 'on' : ''}`}
            onClick={() => nav(`/g/${id}/${tb.id}`, { replace: true })}
          >
            <Icon name={TAB_ICON[tb.id]} size={18} />
            {tb.label}
            {((!!tb.badge && tb.badge > 0) || (tb.fresh && active !== tb.id)) && (
              <span className="tab-new" role="img" aria-label={tb.badge ? t('Непрочитанных: {badge}', { badge: tb.badge }) : t('Есть новое')} />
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
