import type { KeyboardEvent } from 'react';

function stepFor(key: string): number {
  if (key === 'ArrowRight' || key === 'ArrowDown') return 1;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return -1;
  return 0;
}

/** Клавиатурная модель tablist: стрелки, Home/End; фокус и выбор переходят на соседнюю вкладку. */
export function onTablistKeyDown(e: KeyboardEvent<HTMLElement>) {
  const step = stepFor(e.key);
  if (!step && e.key !== 'Home' && e.key !== 'End') return;
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  if (!tabs.length) return;
  e.preventDefault();
  const current = Math.max(0, tabs.indexOf(document.activeElement as HTMLElement));
  let target = (current + step + tabs.length) % tabs.length;
  if (e.key === 'Home') target = 0;
  if (e.key === 'End') target = tabs.length - 1;
  tabs[target].focus();
  tabs[target].click();
}
