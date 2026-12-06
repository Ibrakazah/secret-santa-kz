import { useEffect } from 'react';

/**
 * Праздничная мелочь: при нажатии главных кнопок (золотых и основных) из-под пальца разлетаются
 * несколько искорок и снежинок. Чистый CSS-анимационный эффект на маленьких элементах, удаляются по окончании.
 * Кнопку и её обработчики не трогает; при reduced-motion — ничего.
 */
const GLYPHS = ['✦', '❄', '✧', '❅'];
const COLORS = ['#f2c14e', '#ffffff', '#ffd978', '#cfe2ff'];

export function ButtonSparkles() {
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onDown = (e: PointerEvent) => {
      if (reduce.matches || e.button > 0) return;
      const btn = (e.target as Element | null)?.closest?.('.btn-gold, .btn-primary');
      if (!btn || (btn as HTMLButtonElement).disabled) return;
      const n = 7;
      for (let i = 0; i < n; i++) {
        const s = document.createElement('span');
        s.className = 'btn-spark';
        s.setAttribute('aria-hidden', 'true');
        s.textContent = GLYPHS[i % GLYPHS.length];
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
        const d = 28 + Math.random() * 26;
        s.style.left = `${e.clientX}px`;
        s.style.top = `${e.clientY}px`;
        s.style.color = COLORS[i % COLORS.length];
        s.style.setProperty('--dx', `${Math.cos(a) * d}px`);
        s.style.setProperty('--dy', `${Math.sin(a) * d - 14}px`);
        s.style.setProperty('--r', `${(Math.random() - 0.5) * 180}deg`);
        s.addEventListener('animationend', () => s.remove(), { once: true });
        window.setTimeout(() => s.remove(), 1500);
        document.body.appendChild(s);
      }
    };
    window.addEventListener('pointerdown', onDown, { passive: true });
    return () => window.removeEventListener('pointerdown', onDown);
  }, []);
  return null;
}
