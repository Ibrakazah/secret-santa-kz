import { useEffect } from 'react';

/**
 * Фокус клавиатуры не должен «проваливаться» на <body>.
 * Так бывает, когда сфокусированная кнопка на время запроса становится disabled
 * («Добавить ботов», «Проверить без запуска»), исчезает (переход на другой экран, смена состояния)
 * или прячется. Тогда следующий Tab начинается с начала страницы, а скринридер молчит.
 * Кнопка, которая лишь выключилась, получает фокус обратно, когда снова включится;
 * если её больше нет — фокус уходит на <main id="main"> (tabIndex=-1, без рамки), откуда Tab идёт по контенту.
 * Если фокус уже куда-то перенесли (шторка вернула его на кнопку-открыватель, поле чата) — не вмешиваемся.
 */
export function useFocusKeeper() {
  useEffect(() => {
    let mo: MutationObserver | null = null;
    let timer = 0;
    let raf = 0;
    const stop = () => {
      mo?.disconnect();
      mo = null;
      clearTimeout(timer);
    };
    const lost = () => {
      const a = document.activeElement;
      return !a || a === document.body || a === document.documentElement;
    };
    const toMain = () => document.getElementById('main')?.focus({ preventScroll: true });
    const onOut = (e: FocusEvent) => {
      if (e.relatedTarget) return;
      const el = e.target;
      if (!(el instanceof HTMLElement)) return;
      stop();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        // окно ушло в фон или фокус уже перенесли программно — не трогаем
        if (!lost() || !document.hasFocus()) return;
        if (!el.isConnected || !el.getClientRects().length) {
          toMain();
          return;
        }
        if (!(el as HTMLButtonElement).disabled) return; // просто кликнули мимо — это не потеря
        mo = new MutationObserver(() => {
          if (!el.isConnected) {
            stop();
            if (lost()) toMain();
          } else if (!(el as HTMLButtonElement).disabled) {
            stop();
            if (lost()) el.focus({ preventScroll: true });
          }
        });
        mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
        timer = window.setTimeout(stop, 20000);
      });
    };
    // пользователь сам перевёл фокус — ждать кнопку больше незачем
    const onIn = () => stop();
    document.addEventListener('focusout', onOut);
    document.addEventListener('focusin', onIn);
    return () => {
      stop();
      cancelAnimationFrame(raf);
      document.removeEventListener('focusout', onOut);
      document.removeEventListener('focusin', onIn);
    };
  }, []);
}
