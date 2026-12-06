import type { KeyboardEvent } from 'react';

function stepFor(key: string, vertical: boolean): number {
  if (key === (vertical ? 'ArrowDown' : 'ArrowRight')) return 1;
  if (key === (vertical ? 'ArrowUp' : 'ArrowLeft')) return -1;
  return 0;
}

/**
 * Клавиатурная модель tablist (WAI-ARIA APG, автоматическая активация): стрелки, Home/End.
 * Шаг считается от сфокусированной вкладки (не от выбранной); фокус и выбор переходят на новую вкладку.
 * Горизонтальный список — ←/→, вертикальный (aria-orientation="vertical") — ↑/↓; остальные стрелки не перехватываем.
 */
export function onTablistKeyDown(e: KeyboardEvent<HTMLElement>) {
  const step = stepFor(e.key, e.currentTarget.getAttribute('aria-orientation') === 'vertical');
  if (!step && e.key !== 'Home' && e.key !== 'End') return;
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  if (!tabs.length) return;
  e.preventDefault();
  const focused = tabs.indexOf(document.activeElement as HTMLElement);
  const selected = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  const current = focused >= 0 ? focused : Math.max(0, selected);
  let target = (current + step + tabs.length) % tabs.length;
  if (e.key === 'Home') target = 0;
  if (e.key === 'End') target = tabs.length - 1;
  tabs[target].focus();
  tabs[target].click();
}

/**
 * Ключ экрана для сброса Boundary: путь без вкладки группы. Вкладка — часть адреса (/g/:id/:tab),
 * и ключ по полному pathname перемонтировал всю страницу группы при каждой смене вкладки:
 * терялся фокус на вкладке (клавиатура в tablist), черновики и состояние экрана.
 */
export function screenKey(pathname: string): string {
  return pathname.replace(/^(\/g\/[^/]+)\/[^/]*\/?$/, '$1');
}
