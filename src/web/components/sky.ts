import { useEffect, useSyncExternalStore } from 'react';

/** Режим живого фона: обычное небо, «ночь» (экран раскрытия до пар) и ночь с салютом (пары раскрыты). */
export type SkyMode = 'day' | 'night' | 'fireworks';

const claims = new Map<number, SkyMode>();
const subs = new Set<() => void>();
let current: SkyMode = 'day';
let seq = 0;

const emit = () => {
  const all = [...claims.values()];
  const next: SkyMode = all.includes('fireworks') ? 'fireworks' : all.includes('night') ? 'night' : 'day';
  if (next === current) return;
  current = next;
  subs.forEach((f) => f());
};

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

/** Экран просит фон сменить режим, пока смонтирован. Уходит с экрана — небо возвращается само. */
export function useSkyMode(mode: SkyMode | null) {
  useEffect(() => {
    if (!mode || mode === 'day') return;
    const k = ++seq;
    claims.set(k, mode);
    emit();
    return () => {
      claims.delete(k);
      emit();
    };
  }, [mode]);
}

export function useSky(): SkyMode {
  return useSyncExternalStore(subscribe, () => current, () => 'day');
}
