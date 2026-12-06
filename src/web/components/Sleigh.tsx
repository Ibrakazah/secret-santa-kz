import { useEffect, useState } from 'react';
import { SLEIGH_EVENT, matchesSecret } from '../lib/easter';
import { sleighFlyby } from '../lib/sfx';
import { haptic } from '../lib/telegram';
import { prefersReducedMotion } from './RevealFx';
import { useToast } from './Toast';
import { t } from '../i18n';

/**
 * Пасхалка: сани Санты с упряжкой пролетают над страницей, за ними тянется золотая пыль.
 * Запуск — событие SLEIGH_EVENT (семь нот на гирлянде в шапке). Декорация: aria-hidden, не ловит касания.
 */
export function Sleigh() {
  const [run, setRun] = useState(0);
  const toast = useToast();
  useEffect(() => {
    const go = () => {
      toast(t('Хо-хо-хо! Санта пролетел над страницей — вы нашли пасхалку.'), 'info');
      haptic('success');
      sleighFlyby();
      if (!prefersReducedMotion()) setRun((n) => n + 1);
    };
    // пасхалка для ноутбука: набрать «santa», «санта» или «хохохо» вне полей ввода — тоже сани
    let typed = '';
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      typed = (typed + e.key.toLowerCase()).slice(-8);
      if (matchesSecret(typed)) {
        typed = '';
        window.dispatchEvent(new Event(SLEIGH_EVENT));
      }
    };
    window.addEventListener(SLEIGH_EVENT, go);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(SLEIGH_EVENT, go);
      window.removeEventListener('keydown', onKey);
    };
  }, [toast]);
  if (!run) return null;
  return (
    <div key={run} className="sleigh-sky" aria-hidden="true" onAnimationEnd={(e) => e.target === e.currentTarget && setRun(0)}>
      <div className="sleigh-bob">
        <span className="sleigh-dust" />
        <SleighArt className="sleigh-svg" />
      </div>
    </div>
  );
}

/** Рисунок саней с упряжкой: общий для пасхалки и фонового пролёта (Scene.tsx). */
export function SleighArt({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 230 74" width="230" height="74" aria-hidden="true" focusable="false">
      {/* вожжи */}
      <path d="M70 40 Q110 30 150 34 L196 30" stroke="#f2c14e" strokeWidth="1.4" fill="none" opacity=".9" />
      {/* олень сзади */}
      <g className="sleigh-deer" fill="#8a5a3b">
        <ellipse cx="128" cy="38" rx="15" ry="7" />
        <circle cx="145" cy="30" r="5" />
        <path d="M118 43 l-6 11 M124 44 l-2 12 M133 44 l3 12 M139 42 l7 10" stroke="#8a5a3b" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M144 25 l-3 -8 m3 8 l2 -9 m-4 2 l-4 -3 m6 -2 l4 -3" stroke="#d9b68a" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </g>
      {/* ведущий — с красным носом */}
      <g className="sleigh-deer sleigh-deer-lead" fill="#9b6744">
        <ellipse cx="180" cy="32" rx="15" ry="7" />
        <circle cx="197" cy="24" r="5" />
        <path d="M170 37 l-6 11 M176 38 l-2 12 M185 38 l3 12 M191 36 l7 10" stroke="#9b6744" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M196 19 l-3 -8 m3 8 l2 -9 m-4 2 l-4 -3 m6 -2 l4 -3" stroke="#e3c49b" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        <circle className="sleigh-nose" cx="202" cy="25" r="2.6" fill="#ff4d5e" />
      </g>
      {/* сани и Санта */}
      <g>
        <path d="M8 56 Q4 64 14 64 L72 64 Q82 64 84 56" stroke="#f2c14e" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M14 36 L70 36 Q78 36 76 46 L72 56 L20 56 Q12 56 12 46 Z" fill="#c8243f" />
        <path d="M14 40 L74 40" stroke="#f2c14e" strokeWidth="2" />
        <rect x="40" y="18" width="18" height="18" rx="3" fill="#4fb286" />
        <path d="M49 18 v18 M40 27 h18" stroke="#f2c14e" strokeWidth="2" />
        <circle cx="28" cy="28" r="9" fill="#d72f4a" />
        <circle cx="28" cy="18" r="5.5" fill="#f6d2b5" />
        <path d="M22.5 19 Q28 30 33.5 19 Z" fill="#fff" />
        <path d="M22 15 Q28 4 36 12 L33 14 Z" fill="#d72f4a" />
        <circle cx="36.5" cy="12" r="2" fill="#fff" />
      </g>
    </svg>
  );
}
