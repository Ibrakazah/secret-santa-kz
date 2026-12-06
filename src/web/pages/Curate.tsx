import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { CatalogBatchRecheckResult, CatalogImportResult, CatalogRecheckResult, CuratorItem } from '../../shared/api';
import { CATALOG_MAX_IMPORT } from '../../shared/limits';
import { BUDGET_BANDS, budgetBand, INTEREST_TAGS, OCCASION_TAGS, RECIPIENT_TAGS, tagsReadyToPublish, tagTitle, type TagInfo } from '../../shared/catalog';
import { storeOf } from '../../shared/stores';
import { api, errMsg } from '../lib/api';
import { itemsOf, mapQueue, QUEUE_KEY, queueKey, useCuratorQueue, type QueueData, type QueueView } from '../lib/catalog';
import { useMe } from '../lib/hooks';
import { plural } from '../lib/format';
import { useTitle } from '../lib/title';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { ErrorBox, Spinner } from '../components/Ui';
import { StoreBadge, Thumb, host } from '../components/WishlistView';
import { Illu } from '../components/Illustrations';
import { onTablistKeyDown } from '../lib/tabs';

import { locale, t } from '../i18n';
const GROUPS: { title: string; tags: TagInfo[] }[] = [
  { title: t('Интерес'), tags: INTEREST_TAGS },
  { title: t('Кому'), tags: RECIPIENT_TAGS },
  { title: t('Повод'), tags: OCCASION_TAGS },
];
const CURRENCIES = ['KZT', 'RUB', 'USD', 'EUR'] as const;

type Draft = { title?: string; price?: number | null; currency?: string; tags?: string[] };
type Decision = 'approved' | 'rejected';

// ---------- «принято сегодня»: сервер такого счётчика не отдаёт, считаем у себя по дням ----------
const todayKey = () => `santa.curate.approved.${new Date().toLocaleDateString('en-CA')}`;
const readToday = () => {
  try {
    return Number(localStorage.getItem(todayKey()) ?? 0) || 0;
  } catch {
    return 0;
  }
};
const writeToday = (n: number) => {
  try {
    localStorage.setItem(todayKey(), String(Math.max(0, n)));
  } catch {
    /* приватный режим — просто не запоминаем */
  }
};

/** Столбик ссылок → список: по строкам и пробелам, без пустых и повторов. */
function parseLinks(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const u = raw.trim();
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

const effective = (it: CuratorItem, d: Draft | undefined) => ({
  title: d?.title ?? it.title,
  price: d && 'price' in d ? (d.price ?? null) : it.price,
  currency: d?.currency ?? it.currency ?? storeOf(it.url)?.currency ?? 'KZT',
  tags: d?.tags ?? it.tags,
});

/** Карточка без данных (парсер не достал цену и фото, название — из адреса) и цену куратор не ввёл: принимать её надо осознанно. */
const needsData = (it: CuratorItem, e: { price: number | null }) => it.needsRecheck && e.price == null;

// ---------- загрузка ссылок ----------
type ImportReport = { created: number; duplicate: number; invalid: number; later: number; invalidRows: { url: string; reason?: string }[]; laterIds: string[]; error?: string };
const emptyReport = (): ImportReport => ({ created: 0, duplicate: 0, invalid: 0, later: 0, invalidRows: [], laterIds: [] });

function ImportCard({ onChanged, onRechecked }: { onChanged: () => void; onRechecked: (items: CuratorItem[]) => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const stop = useRef(false);
  const links = useMemo(() => parseLinks(text), [text]);

  const run = async () => {
    if (!links.length || busy) return;
    stop.current = false;
    setBusy(true);
    const rep = emptyReport();
    setReport(rep);
    let left = links;
    setProgress({ done: 0, total: links.length });
    try {
      while (left.length && !stop.current) {
        const chunk = left.slice(0, CATALOG_MAX_IMPORT);
        let res: CatalogImportResult;
        try {
          res = await api<CatalogImportResult>('/catalog/import', { body: { urls: chunk } });
        } catch (e) {
          rep.error = errMsg(e);
          break;
        }
        rep.created += res.counts.created;
        rep.later += res.counts.later;
        rep.duplicate += res.counts.duplicate;
        rep.invalid += res.counts.invalid;
        for (const r of res.rows) {
          if (r.result === 'invalid') rep.invalidRows.push({ url: r.url, reason: r.reason });
          if (r.result === 'later' && r.item) rep.laterIds.push(r.item.id);
        }
        left = left.slice(chunk.length);
        setText(left.join('\n'));
        setProgress({ done: links.length - left.length, total: links.length });
        setReport({ ...rep, invalidRows: [...rep.invalidRows], laterIds: [...rep.laterIds] });
        onChanged();
      }
    } finally {
      setReport({ ...rep, invalidRows: [...rep.invalidRows], laterIds: [...rep.laterIds] });
      setBusy(false);
      setProgress(null);
      onChanged();
    }
  };

  /** Добираем карточки «разобрать позже» пачками по 50; что не успел сервер за раз — повторяем, пока что-то прибавляется. */
  const recheck = async () => {
    if (!report || rechecking) return;
    setRechecking(true);
    let ids = report.laterIds;
    let refreshedTotal = 0;
    try {
      for (let round = 0; round < 4 && ids.length; round++) {
        const next: string[] = [];
        let gained = 0;
        for (let i = 0; i < ids.length; i += CATALOG_MAX_IMPORT) {
          const res = await api<CatalogBatchRecheckResult>('/catalog/recheck', { body: { ids: ids.slice(i, i + CATALOG_MAX_IMPORT) } });
          gained += res.refreshed;
          refreshedTotal += res.refreshed;
          onRechecked(res.items);
          next.push(...res.items.filter((x) => x.needsRecheck).map((x) => x.id));
        }
        ids = next;
        if (!gained) break;
      }
      setReport({ ...report, later: ids.length, laterIds: ids });
      toast(refreshedTotal ? t('Добрали данные: {refreshedTotal}', { refreshedTotal }) : t('Новых данных не нашлось — Kaspi и Ozon отдаются только из кеша ретранслятора'), refreshedTotal ? 'ok' : 'info');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setRechecking(false);
    }
  };

  const pct = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0;
  return (
    <section className="card stack-sm cur-import" aria-labelledby="cur-import-h">
      <h2 id="cur-import-h">{t('Загрузить ссылки')}</h2>
      <label className="field">
        <span>{t('Вставьте ссылки, по одной в строке')}</span>
        <textarea
          className="input cur-textarea"
          rows={6}
          value={text}
          disabled={busy}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          placeholder={'https://kaspi.kz/shop/p/…\nhttps://www.technodom.kz/…\nhttps://www.wildberries.ru/catalog/…'}
        />
      </label>
      <div className="cur-import-bar">
        <span className="muted small" aria-live="polite">
          {links.length ? `${links.length} ${plural(links.length, 'ссылка', 'ссылки', 'ссылок')}${links.length > CATALOG_MAX_IMPORT ? ` — ${t('отправим по {n}, одну пачку за другой', { n: CATALOG_MAX_IMPORT })}` : ''}` : t('До 50 ссылок за один запрос, больше — загрузим пачками')}
        </span>
        {busy ? (
          <button type="button" className="btn btn-ghost-paper btn-sm" onClick={() => (stop.current = true)}>{t('Остановить')}</button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={!links.length} onClick={run}>
            <Icon name="send" size={18} /> {t('Загрузить')}{links.length ? ` (${links.length})` : ''}
          </button>
        )}
      </div>
      {progress && (
        <div className="cur-progress" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label={t('Загрузка ссылок')}>
          <div className="cur-progress-fill" style={{ width: `${pct}%` }} />
          <span>{t('{done} из {total}', { done: progress.done, total: progress.total })}</span>
        </div>
      )}
      {report && (
        <div className="stack-sm cur-report" aria-live="polite">
          <p className="cur-report-line">
            <span className="chip chip-open">{t('создано: {n}', { n: report.created })}</span>
            {report.later > 0 && <span className="chip chip-gold">{t('разобрать позже: {n}', { n: report.later })}</span>}
            {report.duplicate > 0 && <span className="chip">{t('уже были: {n}', { n: report.duplicate })}</span>}
            {report.invalid > 0 && <span className="chip chip-drawn">{t('не ссылки: {n}', { n: report.invalid })}</span>}
          </p>
          {report.error && (
            <p className="notice notice-no" role="alert">
              {t('{error}. Оставшиеся ссылки ({n}) остались в поле — нажмите «Загрузить» ещё раз.', { error: report.error, n: links.length })}
            </p>
          )}
          {!busy && !report.error && links.length > 0 && <p className="notice notice-warn">{t('Загрузку остановили: {n} {unit} в поле.', { n: links.length, unit: plural(links.length, 'ссылка осталась', 'ссылки остались', 'ссылок осталось') })}</p>}
          {report.laterIds.length > 0 && !busy && (
            <button type="button" className="btn btn-gold btn-sm" disabled={rechecking} onClick={recheck}>
              {rechecking ? t('Добираем…') : t('Добрать данные у {n} {unit}', { n: report.laterIds.length, unit: plural(report.laterIds.length, 'карточки', 'карточек', 'карточек') })}
            </button>
          )}
          {report.invalidRows.length > 0 && (
            <details className="cur-invalid">
              <summary>{t('Что не загрузилось ({n})', { n: report.invalidRows.length })}</summary>
              <ul>
                {report.invalidRows.map((r, i) => (
                  <li key={i}>
                    <code>{r.url.slice(0, 90)}</code>
                    <small>{r.reason ?? t('не удалось разобрать')}</small>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn-link" onClick={() => setText((t) => [...report.invalidRows.map((r) => r.url), ...(t ? [t] : [])].join('\n'))}>
                {t('Вернуть эти ссылки в поле, чтобы поправить')}
              </button>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

// ---------- строка очереди ----------
type RowProps = {
  item: CuratorItem;
  draft: Draft | undefined;
  active: boolean;
  selected: boolean;
  busy: boolean;
  setRef: (id: string, el: HTMLLIElement | null) => void;
  onActivate: (id: string) => void;
  onDraft: (id: string, d: Draft) => void;
  onToggleSel: (id: string) => void;
  onDecide: (id: string, kind: Decision) => void;
  onRecheck: (id: string) => void;
};

const Row = memo(function Row({ item, draft, active, selected, busy, setRef, onActivate, onDraft, onToggleSel, onDecide, onRecheck }: RowProps) {
  const e = effective(item, draft);
  const store = storeOf(item.url);
  const band = budgetBand(e.price, e.currency);
  const ready = tagsReadyToPublish(e.tags);
  const rowRef = useRef<HTMLLIElement | null>(null);
  const toggleTag = (id: string, ev: React.MouseEvent) => {
    onDraft(item.id, { tags: e.tags.includes(id) ? e.tags.filter((t) => t !== id) : [...e.tags, id] });
    if (ev.detail > 0) rowRef.current?.focus({ preventScroll: true }); // мышью выбрали тег — Enter сразу принимает карточку
  };
  return (
    <li
      ref={(el) => {
        rowRef.current = el;
        setRef(item.id, el);
      }}
      className={`cur-row ${active ? 'active' : ''} ${selected ? 'selected' : ''}`}
      tabIndex={active ? 0 : -1}
      data-id={item.id}
      aria-current={active ? 'true' : undefined}
      aria-label={t('Карточка: {title}', { title: e.title })}
      onFocusCapture={() => !active && onActivate(item.id)}
    >
      <label className="cur-check">
        <input type="checkbox" checked={selected} onChange={() => onToggleSel(item.id)} aria-label={t('Выбрать «{title}» для массового принятия', { title: e.title })} />
      </label>
      <div className="cur-thumb">
        <Thumb url={item.imageUrl} />
      </div>
      <div className="cur-main">
        <input
          className="input cur-title"
          value={e.title}
          maxLength={120}
          aria-label={t('Название карточки')}
          data-title={item.id}
          onChange={(ev) => onDraft(item.id, { title: ev.target.value })}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              onDecide(item.id, 'approved');
            } else if (ev.key === 'Escape') rowRef.current?.focus();
          }}
        />
        <div className="cur-meta">
          {store ? <StoreBadge store={store} href={item.url} /> : <a className="chip" href={item.url} target="_blank" rel="noopener noreferrer nofollow">{item.store || host(item.url)} ↗</a>}
          <span className="cur-price">
            <input
              className="input cur-price-in"
              inputMode="numeric"
              placeholder={t('цена')}
              aria-label={t('Цена')}
              value={e.price ?? ''}
              onChange={(ev) => {
                const digits = ev.target.value.replace(/\D/g, '').slice(0, 9);
                onDraft(item.id, { price: digits ? Number(digits) : null, currency: e.currency });
              }}
            />
            <select className="input cur-cur" aria-label={t('Валюта')} value={e.currency} onChange={(ev) => onDraft(item.id, { currency: ev.target.value, price: e.price })}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c === 'KZT' ? '₸' : c === 'RUB' ? '₽' : c === 'USD' ? '$' : '€'}</option>)}
            </select>
          </span>
          <span className={`chip ${band ? 'chip-gold' : ''}`} title={t('Корзина бюджета считается по цене автоматически')}>
            {band ? t(BUDGET_BANDS.find((b) => b.id === band)?.title ?? band) : t('цены нет')}
          </span>
          {item.needsRecheck && (
            <button type="button" className="chip cur-recheck" onClick={() => onRecheck(item.id)} aria-label={t('Добрать данные для «{title}»', { title: e.title })} disabled={busy}>
              {t('↻ данные не загрузились')}
            </button>
          )}
        </div>
      </div>
      <div className={`cur-tags ${active && !ready ? 'need' : ''}`} role="group" aria-label={t('Теги')}>
        {active ? (
          GROUPS.map((g) => (
            <div key={g.title} className="cur-tag-group">
              <small>{g.title}</small>
              <div className="cur-chips">
                {g.tags.map((tg) => {
                  const on = e.tags.includes(tg.id);
                  return (
                    <button key={tg.id} type="button" className={`cur-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={(ev) => toggleTag(tg.id, ev)}>
                      {t(tg.title)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        ) : e.tags.length ? (
          <div className="cur-chips">
            {e.tags.map((tg) => (
              <span key={tg} className="cur-chip on static">{t(tagTitle(tg))}</span>
            ))}
          </div>
        ) : (
          <span className="chip chip-drawn">{t('нет тегов')}</span>
        )}
      </div>
      <div className="cur-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onDecide(item.id, 'approved')} aria-label={t('Принять «{title}»', { title: e.title })} title={ready ? 'Enter' : t('Нужен хотя бы один тег: интерес или «кому»')}>
          <Icon name="check" size={18} /> {t('Принять')}
        </button>
        <button type="button" className="btn btn-ghost-paper btn-sm" onClick={() => onDecide(item.id, 'rejected')} aria-label={t('Отклонить «{title}»', { title: e.title })} title="Delete">
          <Icon name="x" size={18} /> {t('Отклонить')}
        </button>
        {!ready && <small className="cur-warn">{t('нужен интерес или «кому»')}</small>}
        {ready && needsData(item, e) && <small className="cur-warn">{t('данных нет: Enter ещё раз — принять без цены')}</small>}
      </div>
    </li>
  );
});

// ---------- страница ----------
export function CuratePage() {
  useTitle(t('Каталог: очередь'));
  const { data: me } = useMe();
  if (!me) return <Spinner />;
  if (!me.isCurator) {
    return (
      <div className="card center-text stack-sm curate-denied" role="alert">
        <Illu name="elf-curator" size={96} />
        <h2>{t('Нет доступа')}</h2>
        <p className="muted">{t('Эта страница — для кураторов каталога подарков. Если вам нужен доступ, попросите организатора добавить вас в список кураторов.')}</p>
        <Link className="btn btn-primary" to="/">{t('На главную')}</Link>
      </div>
    );
  }
  return <CurateQueue />;
}

/** Принятые и отклонённые карточки: просмотр и возврат в очередь (случайное решение не должно быть необратимым). */
function ArchiveList({ view, onChanged }: { view: 'approved' | 'rejected'; onChanged: () => void }) {
  const toast = useToast();
  const q = useCuratorQueue(true, view);
  const [moved, setMoved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const items = itemsOf(q.data as QueueData | undefined).filter((i) => !moved.has(i.id));
  const back = async (it: CuratorItem) => {
    setBusy((b) => new Set(b).add(it.id));
    try {
      await api(`/catalog/${it.id}`, { method: 'PATCH', body: { status: 'pending' } });
      setMoved((m) => new Set(m).add(it.id));
      toast(t('«{title}» вернули в очередь', { title: it.title.slice(0, 40) }), 'ok');
      onChanged();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        n.delete(it.id);
        return n;
      });
    }
  };
  if (q.isPending) return <Spinner label={t('Открываем список…')} />;
  if (q.isError && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  if (!items.length && !q.hasNextPage) return <div className="cat-empty"><strong>{view === 'rejected' ? t('Отклонённых нет') : t('Принятых пока нет')}</strong></div>;
  return (
    <>
      <ul className="cur-list" aria-label={view === 'rejected' ? t('Отклонённые карточки') : t('Принятые карточки')}>
        {items.map((it) => (
          <li key={it.id} className="cur-row cur-arch">
            <div className="cur-thumb"><Thumb url={it.imageUrl} /></div>
            <div className="cur-main">
              <strong>{it.title || t('(без названия)')}</strong>
              <div className="cur-meta">
                <a className="chip" href={it.url} target="_blank" rel="noopener noreferrer nofollow">{it.store || host(it.url)} ↗</a>
                {it.price != null && <span className="chip chip-gold">{it.price.toLocaleString(locale())} {it.currency ?? ''}</span>}
                {it.tags.map((tg) => <span key={tg} className="cur-chip on static">{t(tagTitle(tg))}</span>)}
              </div>
            </div>
            <div className="cur-actions">
              <button type="button" className="btn btn-gold btn-sm" disabled={busy.has(it.id)} onClick={() => back(it)}>{t('↩ Вернуть в очередь')}</button>
            </div>
          </li>
        ))}
      </ul>
      {q.hasNextPage && (
        <button type="button" className="btn btn-ghost show-more" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
          {q.isFetchingNextPage ? t('Загружаем…') : t('Показать ещё')}
        </button>
      )}
    </>
  );
}

function CurateQueue() {
  const qc = useQueryClient();
  const toast = useToast();
  const [view, setView] = useState<QueueView>('pending');
  const q = useCuratorQueue(true, 'pending');
  const confirmId = useRef<string | null>(null); // карточка без данных, которую уже предупредили; второй Enter принимает
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [decided, setDecided] = useState<Set<string>>(new Set()); // карточки, по которым решение уже ушло (скрываем сразу, не ждём ответа)
  const [pendingOps, setPendingOps] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [today, setToday] = useState(readToday);
  const [last, setLast] = useState<{ item: CuratorItem; kind: Decision } | null>(null);
  const [rowBusy, setRowBusy] = useState<Set<string>>(new Set());
  const rows = useRef(new Map<string, HTMLLIElement>());
  const wantFocus = useRef<string | null>(null);

  const all = itemsOf(q.data as QueueData | undefined);
  // карточки без данных идут после нормальных: Enter-марафон не должен начинаться с мусора (порядок внутри групп сохраняется)
  const items = useMemo(() => {
    const live = all.filter((i) => !decided.has(i.id));
    return [...live.filter((i) => !i.needsRecheck), ...live.filter((i) => i.needsRecheck)];
  }, [all, decided]);
  const counts = (q.data as QueueData | undefined)?.pages[0]?.counts;
  const pending = Math.max(0, (counts?.pending ?? 0) - pendingOps);
  const cur = items.find((i) => i.id === activeId) ?? items[0] ?? null;

  const setRef = useCallback((id: string, el: HTMLLIElement | null) => {
    if (el) rows.current.set(id, el);
    else rows.current.delete(id);
  }, []);

  // фокус на нужной карточке после перерисовки
  useEffect(() => {
    const id = wantFocus.current;
    if (!id) return;
    const el = rows.current.get(id);
    if (el) {
      wantFocus.current = null;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });

  // очередь подгружается заранее: осталось меньше 15 карточек — берём следующую страницу
  useEffect(() => {
    if (items.length < 15 && q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage();
  }, [items.length, q.hasNextPage, q.isFetchingNextPage]); // eslint-disable-line react-hooks/exhaustive-deps -- q целиком нестабилен

  const adjust = useCallback(
    (d: Partial<Record<'pending' | 'approved' | 'rejected', number>>) =>
      qc.setQueryData<QueueData>(queueKey('pending'), (data) =>
        mapQueue(data, (p) => ({
          ...p,
          counts: { pending: p.counts.pending + (d.pending ?? 0), approved: p.counts.approved + (d.approved ?? 0), rejected: p.counts.rejected + (d.rejected ?? 0) },
        })),
      ),
    [qc],
  );
  const refetch = useCallback(() => qc.invalidateQueries({ queryKey: QUEUE_KEY }), [qc]);
  const replaceItems = useCallback(
    (fresh: CuratorItem[]) => {
      const by = new Map(fresh.map((i) => [i.id, i]));
      qc.setQueryData<QueueData>(queueKey('pending'), (data) => mapQueue(data, (p) => ({ ...p, items: p.items.map((i) => by.get(i.id) ?? i) })));
      // свежие данные парсера важнее наших черновиков названия/цены
      setDrafts((d) => {
        const n = { ...d };
        for (const i of fresh) if (!i.needsRecheck) delete n[i.id];
        return n;
      });
    },
    [qc],
  );

  const onDraft = useCallback((id: string, d: Draft) => setDrafts((all) => ({ ...all, [id]: { ...all[id], ...d } })), []);
  const onActivate = useCallback((id: string) => setActiveId(id), []);
  const onToggleSel = useCallback(
    (id: string) =>
      setSelected((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    [],
  );

  /** Что отправить на сервер: только изменённое куратором плюс статус. */
  const buildPatch = (it: CuratorItem, d: Draft | undefined, kind: Decision) => {
    const body: Record<string, unknown> = { status: kind };
    if (kind === 'approved' && d) {
      const e = effective(it, d);
      if (e.title.trim() !== it.title) body.title = e.title.trim();
      if (e.price !== it.price || e.currency !== (it.currency ?? e.currency)) {
        body.price = e.price;
        if (e.price != null) body.currency = e.currency;
      }
      if (d.tags) body.tags = d.tags;
    }
    return body;
  };

  const check = (it: CuratorItem): string | null => {
    const e = effective(it, drafts[it.id]);
    if (!e.title.trim()) return t('Введите название');
    if (!tagsReadyToPublish(e.tags)) return t('Нужен хотя бы один тег: интерес или «кому»');
    return null;
  };

  const send = async (it: CuratorItem, kind: Decision): Promise<boolean> => {
    setPendingOps((n) => n + 1);
    try {
      await api(`/catalog/${it.id}`, { method: 'PATCH', body: buildPatch(it, drafts[it.id], kind) });
      adjust({ pending: -1, [kind === 'approved' ? 'approved' : 'rejected']: 1 });
      return true;
    } catch (e) {
      setDecided((s) => {
        const n = new Set(s);
        n.delete(it.id);
        return n;
      });
      toast(`«${it.title.slice(0, 40)}»: ${errMsg(e)}`, 'error');
      return false;
    } finally {
      setPendingOps((n) => n - 1);
    }
  };

  const decide = useCallback(
    (id: string, kind: Decision) => {
      const it = items.find((i) => i.id === id);
      if (!it) return;
      if (kind === 'approved') {
        const err = check(it);
        if (err) {
          toast(err, 'error');
          return;
        }
        if (needsData(it, effective(it, drafts[it.id])) && confirmId.current !== id) {
          confirmId.current = id;
          toast(t('Данных нет: ни цены, ни фото, название — из адреса. Введите цену или нажмите Enter ещё раз, чтобы принять так'), 'info');
          return;
        }
      }
      confirmId.current = null;
      const idx = items.indexOf(it);
      const next = items[idx + 1] ?? items[idx - 1];
      wantFocus.current = next?.id ?? null;
      setActiveId(next?.id ?? null);
      setDecided((s) => new Set(s).add(id));
      setSelected((s) => {
        if (!s.has(id)) return s;
        const n = new Set(s);
        n.delete(id);
        return n;
      });
      send(it, kind).then((ok) => {
        if (!ok) return;
        setLast({ item: it, kind });
        if (kind === 'approved') {
          const n = readToday() + 1;
          writeToday(n);
          setToday(n);
        }
      });
    },
    [items, drafts], // eslint-disable-line react-hooks/exhaustive-deps -- остальное (send и сеттеры) читается по месту
  );

  const undo = async () => {
    if (!last) return;
    const { item, kind } = last;
    setLast(null);
    try {
      await api(`/catalog/${item.id}`, { method: 'PATCH', body: { status: 'pending' } });
      adjust({ pending: 1, [kind === 'approved' ? 'approved' : 'rejected']: -1 });
      if (kind === 'approved') {
        const n = Math.max(0, readToday() - 1);
        writeToday(n);
        setToday(n);
      }
      setDecided((s) => {
        const n = new Set(s);
        n.delete(item.id);
        return n;
      });
      wantFocus.current = item.id;
      setActiveId(item.id);
      refetch();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  const recheckOne = useCallback(
    async (id: string) => {
      setRowBusy((s) => new Set(s).add(id));
      try {
        const r = await api<CatalogRecheckResult>(`/catalog/${id}/recheck`, { method: 'POST' });
        replaceItems([r.item]);
        if (!r.refreshed) toast(t('Данных пока нет: для Kaspi и Ozon нужен включённый ретранслятор. Можно ввести название и цену вручную.'), 'info');
      } catch (e) {
        toast(errMsg(e), 'error');
      } finally {
        setRowBusy((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
      }
    },
    [replaceItems, toast],
  );

  const recheckVisible = async () => {
    const ids = items.filter((i) => i.needsRecheck).slice(0, CATALOG_MAX_IMPORT).map((i) => i.id);
    if (!ids.length) return;
    try {
      const r = await api<CatalogBatchRecheckResult>('/catalog/recheck', { body: { ids } });
      replaceItems(r.items);
      toast(r.refreshed ? (r.left ? t('Добрали данные: {n}, не успели: {left}', { n: r.refreshed, left: r.left }) : t('Добрали данные: {n}', { n: r.refreshed })) : t('Новых данных не нашлось'), r.refreshed ? 'ok' : 'info');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  // «Принять все с автотегами» — для отмеченных галочкой; без тегов пропускаем и говорим об этом
  const approveSelected = async () => {
    const chosen = items.filter((i) => selected.has(i.id));
    const noData = chosen.filter((i) => !check(i) && needsData(i, effective(i, drafts[i.id])));
    const ok = chosen.filter((i) => !check(i) && !needsData(i, effective(i, drafts[i.id])));
    const skipped = chosen.length - ok.length - noData.length;
    if (!ok.length) {
      toast(noData.length ? t('У выбранных нет данных (цены и фото): введите цену или примите по одной через Enter') : t('У выбранных нет подходящих тегов — поставьте интерес или «кому»'), 'error');
      return;
    }
    const ids = new Set(ok.map((i) => i.id));
    wantFocus.current = items.find((i) => !ids.has(i.id))?.id ?? null;
    setActiveId(wantFocus.current);
    setDecided((s) => new Set([...s, ...ids]));
    setSelected(new Set(chosen.filter((i) => !ids.has(i.id)).map((i) => i.id)));
    let done = 0;
    let idx = 0;
    const worker = async () => {
      while (idx < ok.length) {
        const it = ok[idx++];
        if (await send(it, 'approved')) done++;
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    const n = readToday() + done;
    writeToday(n);
    setToday(n);
    setLast(null);
    toast(
      [
        t('Принято: {n}', { n: done }),
        skipped ? t('Пропущено без тегов: {n}', { n: skipped }) : '',
        noData.length ? t('Пропущено без данных: {n}', { n: noData.length }) : '',
        done < ok.length ? t('Не удалось: {n}', { n: ok.length - done }) : '',
      ]
        .filter(Boolean)
        .join('. '),
      done === ok.length ? 'ok' : 'error',
    );
  };

  // ---------- горячие клавиши ----------
  const move = (delta: number) => {
    if (!items.length) return;
    const idx = Math.max(0, items.findIndex((i) => i.id === cur?.id));
    const next = items[Math.min(items.length - 1, Math.max(0, idx + delta))];
    wantFocus.current = next.id;
    setActiveId(next.id);
    // если фокус уже там — эффект не сработает от смены состояния, делаем вручную
    const el = rows.current.get(next.id);
    if (el) {
      wantFocus.current = null;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  };
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || view !== 'pending') return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const onControl = !!t?.closest('button, a, summary');
    switch (e.code) {
      case 'KeyJ':
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        break;
      case 'KeyK':
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        break;
      case 'Enter':
      case 'NumpadEnter':
        if (onControl || !cur) return;
        e.preventDefault();
        decide(cur.id, 'approved');
        break;
      case 'Delete': // Backspace не отклоняет: слишком легко задеть, а вернуть можно только через вкладку «Отклонённые»
        if (!cur || t?.closest('summary')) return;
        e.preventDefault();
        decide(cur.id, 'rejected');
        break;
      case 'KeyE':
      case 'F2':
        if (!cur) return;
        e.preventDefault();
        (document.querySelector(`[data-title="${cur.id}"]`) as HTMLInputElement | null)?.focus();
        break;
      case 'KeyZ':
        if (last) {
          e.preventDefault();
          undo();
        }
        break;
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const needRecheck = items.filter((i) => i.needsRecheck).length;
  const selCount = items.filter((i) => selected.has(i.id)).length;
  const allSelected = items.length > 0 && selCount === items.length;
  const hiddenLeft = (counts?.pending ?? 0) - all.length; // сколько в очереди ещё не подгружено

  return (
    <div className="stack curate">
      <Link to="/" className="back-link">
        <Icon name="back" size={18} /> {t('Мои группы')}
      </Link>
      <section className="ideas-hero">
        <p className="eyebrow">{t('Для кураторов')}</p>
        <h1>{t('Каталог подарков')}</h1>
        <p className="lead">{t('Вставьте ссылки — название, цену и фото достанем сами, теги предложим. Вам остаётся принять или поправить.')}</p>
      </section>

      <div className="cur-stats" role="group" aria-label={t('Счётчики')}>
        <div className="cur-stat">
          <strong>{q.isPending ? '…' : pending}</strong>
          <span>{t('в очереди')}</span>
        </div>
        <div className="cur-stat">
          <strong>{today}</strong>
          <span>{t('принято сегодня')}</span>
        </div>
        <div className="cur-stat">
          <strong>{counts?.approved ?? '…'}</strong>
          <span>{t('всего в каталоге')}</span>
        </div>
      </div>

      <ImportCard onChanged={refetch} onRechecked={replaceItems} />

      <section className="stack-sm" aria-labelledby="cur-queue-h">
        <h2 className="section-title" id="cur-queue-h">{view === 'pending' ? t('Очередь на проверку') : view === 'rejected' ? t('Отклонённые') : t('Принятые')}</h2>
        <div className="cur-tabs" role="tablist" aria-label={t('Какие карточки показывать')} onKeyDown={onTablistKeyDown}>
          {([['pending', t('Очередь'), counts?.pending], ['rejected', t('Отклонённые'), counts?.rejected], ['approved', t('Принятые'), counts?.approved]] as const).map(([v, title, n]) => (
            <button key={v} type="button" role="tab" tabIndex={view === v ? 0 : -1} aria-selected={view === v} className={`cur-tab ${view === v ? 'on' : ''}`} onClick={() => setView(v)}>
              {title}{n != null ? ` (${n})` : ''}
            </button>
          ))}
        </div>
        {view !== 'pending' && <ArchiveList view={view} onChanged={refetch} />}
        {view === 'pending' && q.isPending && <Spinner label={t('Открываем очередь…')} />}
        {view === 'pending' && q.isError && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
        {view === 'pending' && q.data && (
          <>
            <div className="cur-toolbar">
              <label className="cur-selall">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={!items.length}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((i) => i.id)))}
                />
                <span>{t('Выбрать все')}{items.length ? ` (${items.length})` : ''}</span>
              </label>
              <button type="button" className="btn btn-primary btn-sm" disabled={!selCount} onClick={approveSelected}>
                <Icon name="sparkle" size={16} /> {t('Принять все с автотегами')}{selCount ? ` (${selCount})` : ''}
              </button>
              {needRecheck > 0 && (
                <button type="button" className="btn btn-gold btn-sm" onClick={recheckVisible}>
                  {t('↻ Добрать данные ({n})', { n: needRecheck })}
                </button>
              )}
            </div>
            <p className="hint-dark cur-keys">
              <kbd>Enter</kbd> {t('принять')} · <kbd>Del</kbd> {t('отклонить')} · <kbd>J</kbd>/<kbd>K</kbd> {t('или')} <kbd>↑</kbd>/<kbd>↓</kbd> {t('двигаться')} · <kbd>E</kbd> {t('править название')} · <kbd>Z</kbd> {t('вернуть')}
            </p>
            {items.length === 0 ? (
              <div className="cat-empty">
                <strong>{pending > 0 ? t('Загружаем следующие карточки…') : t('Очередь пуста')}</strong>
                <p>{pending > 0 ? t('Подождите секунду.') : t('Вставьте новые ссылки выше — они появятся здесь с готовыми тегами.')}</p>
              </div>
            ) : (
              <ul className="cur-list" aria-label={t('Карточки на проверку')}>
                {items.map((it) => (
                  <Row
                    key={it.id}
                    item={it}
                    draft={drafts[it.id]}
                    active={cur?.id === it.id}
                    selected={selected.has(it.id)}
                    busy={rowBusy.has(it.id)}
                    setRef={setRef}
                    onActivate={onActivate}
                    onDraft={onDraft}
                    onToggleSel={onToggleSel}
                    onDecide={decide}
                    onRecheck={recheckOne}
                  />
                ))}
              </ul>
            )}
            {q.hasNextPage && (
              <button type="button" className="btn btn-ghost show-more" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
                {q.isFetchingNextPage ? t('Загружаем…') : `${t('Показать ещё')}${hiddenLeft > 0 ? ` ${t('(в очереди ещё {n})', { n: hiddenLeft })}` : ''}`}
              </button>
            )}
          </>
        )}
      </section>

      {last && (
        <div className="cur-undo" role="status" aria-live="polite">
          <span>
            {last.kind === 'approved' ? t('Принято') : t('Отклонено')}: «{last.item.title.slice(0, 40)}»
          </span>
          <button type="button" className="btn btn-gold btn-sm" onClick={undo}>{t('Вернуть (Z)')}</button>
          <button type="button" className="icon-btn" aria-label={t('Скрыть')} onClick={() => setLast(null)}><Icon name="x" size={18} /></button>
        </div>
      )}
    </div>
  );
}
