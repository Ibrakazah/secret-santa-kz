import type { KeyboardEvent } from 'react';

/** Клавиатурная модель tablist: стрелки, Home/End; фокус и выбор переходят на соседнюю вкладку. */
export function onTablistKeyDown(e: KeyboardEvent<HTMLElement>) {
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  if (!step && e.key !== 'Home' && e.key !== 'End') return;
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  if (!tabs.length) return;
  e.preventDefault();
  const i = Math.max(0, tabs.indexOf(document.activeElement as HTMLElement));
  const n = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + step + tabs.length) % tabs.length;
  tabs[n].focus();
  tabs[n].click();
}
