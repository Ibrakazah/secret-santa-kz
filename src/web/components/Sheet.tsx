import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

import { t } from '../i18n';

/*
 * Системное «Назад» закрывает шторку, а не уводит со страницы (на телефоне это главный жест «закрыть»:
 * раньше он выкидывал из группы на главную и терял черновик). Открытая шторка кладёт в историю запись
 * с тем же адресом и пометкой sheets: [...id]; «Назад» снимает её — шторка закрывается. Закрыли кнопкой,
 * Esc или тапом по фону — сами делаем history.back(), чтобы лишних записей не оставалось.
 * Состояние роутера (key/idx/usr) копируем в запись, поэтому для react-router адрес не меняется.
 */
type HState = { sheets?: string[] } & Record<string, unknown>;
const histState = (): HState => (window.history.state ?? {}) as HState;
/** Открытые сейчас шторки (запись в истории может пережить шторку, пока не отработал её back()). */
const liveSheets = new Set<string>();

/** Верхняя запись истории принадлежит открытой шторке (переход из шторки лучше делать с replace). */
export function sheetOnTop(): boolean {
  const s = histState().sheets ?? [];
  return s.length > 0 && liveSheets.has(s[s.length - 1]);
}

/** Закрыть верхнюю шторку так же, как системным «Назад» (для кнопки «Назад» Telegram). false — шторок нет. */
export function closeTopSheet(): boolean {
  if (!sheetOnTop()) return false;
  window.history.back();
  return true;
}

function useBackCloses(open: boolean, id: string, onCloseRef: { current: () => void }) {
  const ours = useRef(false); // наша запись ещё в истории
  useEffect(() => {
    if (!open) return;
    liveSheets.add(id);
    const st = histState();
    const stack = st.sheets ?? [];
    if (!stack.includes(id)) {
      const alive = stack.filter((s) => liveSheets.has(s));
      const next = { ...st, sheets: [...alive, id] };
      // сверху запись уже закрытой шторки (её back() ещё не отработал) — занимаем её, а не копим записи
      if (alive.length < stack.length) window.history.replaceState(next, '');
      else window.history.pushState(next, '');
    }
    ours.current = true;
    const onPop = () => {
      if (histState().sheets?.includes(id)) return; // сняли шторку поверх нашей — мы остаёмся
      ours.current = false;
      onCloseRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      liveSheets.delete(id);
      // откладываем: в StrictMode эффект тут же перезапустится, и запись нужно сохранить
      setTimeout(() => {
        if (liveSheets.has(id) || !ours.current) return;
        ours.current = false;
        const s = histState().sheets ?? [];
        // сверху не наша запись — значит, из шторки ушли на другой адрес: «назад» увёл бы с него
        if (s[s.length - 1] === id) window.history.back();
      }, 0);
    };
  }, [open, id, onCloseRef]);
}

/** Нижняя шторка на мобильном, по центру на широком экране. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // onClose часто приходит новой стрелкой на каждый рендер: держим в ref, чтобы эффект не перезапускался
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useBackCloses(open, titleId, onCloseRef);
  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      // Tab не уходит из диалога на страницу под ним
      if (e.key !== 'Tab' || !ref.current) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(
        // tabIndex<0 — элементы с «роуминговым» фокусом (радиогруппы): Tab их пропускает, значит и края ловушки не они
        (el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null && el.tabIndex >= 0,
      );
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      const cur = document.activeElement;
      // фокус может стоять на элементе вне порядка Tab (аватар, выбранный стрелками): край — «нет ничего дальше/раньше»
      const nothingAfter = !!cur && f.every((el) => el === cur || !!(cur.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING));
      const nothingBefore = !!cur && f.every((el) => el === cur || !!(cur.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (e.shiftKey && (cur === first || cur === ref.current || (ref.current.contains(cur) && nothingBefore))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (cur === last || (ref.current.contains(cur) && cur !== ref.current && nothingAfter))) {
        e.preventDefault();
        first.focus();
      } else if (!ref.current.contains(cur)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
      prevFocus?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="sheet-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={ref}>
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t('Закрыть')}>
            <Icon name="x" />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmSheet({
  open,
  onClose,
  title,
  children,
  confirmLabel,
  danger,
  busy,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <div className="row-btns">
          <button className="btn btn-ghost-paper" onClick={onClose} disabled={busy}>
            {t('Отмена')}
          </button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? t('Секунду…') : confirmLabel}
          </button>
        </div>
      }
    >
      {children}
    </Sheet>
  );
}
