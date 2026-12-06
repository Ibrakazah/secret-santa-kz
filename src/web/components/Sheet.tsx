import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

import { t } from '../i18n';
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
