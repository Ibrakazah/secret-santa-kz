import { useEffect, useRef } from 'react';

/** Три слоя снега (DESIGN-BRIEF 2.1): дальний, средний, ближний. Скорость — секунд на высоту экрана. */
const LAYERS = [
  { share: 0.5, rMin: 0.6, rMax: 1, alpha: 0.25, period: 30, blur: 0 },
  { share: 0.35, rMin: 1.5, rMax: 2, alpha: 0.55, period: 20, blur: 0 },
  { share: 0.15, rMin: 2.5, rMax: 3.5, alpha: 0.9, period: 12, blur: 1 },
] as const;

type Flake = { x: number; y: number; r: number; s: number; sway: number; vx: number; vy: number };

/** Палец или курсор разгоняет снежинки: радиус влияния и сила, px. Тап — сильнее и шире. */
const PUSH_R = 90;
const TAP_R = 150;

const make = (layer: number, count: number): Flake[] => {
  const L = LAYERS[layer];
  return Array.from({ length: count }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: L.rMin + Math.random() * (L.rMax - L.rMin),
    s: Math.random() * Math.PI * 2,
    sway: 0.6 + Math.random() * 0.8,
    vx: 0,
    vy: 0,
  }));
};

export function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const wide = window.matchMedia('(min-width: 1024px)');
    let raf = 0;
    let last = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let running = false;
    let layers: Flake[][] = [];

    // не больше 90 снежинок на ≥1024px, 50 на мобайле, 20 — статичный кадр при reduced-motion
    const total = () => (reduce.matches ? 20 : wide.matches ? 90 : 50);
    const seed = () => {
      const n = total();
      const counts = LAYERS.map((l) => Math.round(n * l.share));
      layers = LAYERS.map((_, i) => make(i, counts[i]));
    };
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!running) paint();
    };
    const paint = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      layers.forEach((flakes, li) => {
        const L = LAYERS[li];
        // свечение ближнего слоя — полупрозрачный ореол, а не shadowBlur: тот стоил 3,5 мс на кадр (в 12 раз дороже всего снега)
        const pass = (k: number, alpha: number) => {
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          for (const f of flakes) {
            const x = f.x * w + Math.sin(f.s) * 8 * f.sway;
            const y = f.y * h;
            ctx.moveTo(x + f.r * k, y);
            ctx.arc(x, y, f.r * k, 0, Math.PI * 2);
          }
          ctx.fill();
        };
        if (L.blur) pass(1.9, L.alpha * 0.22);
        pass(1, L.alpha);
      });
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    };
    const frame = (t: number) => {
      if (!running) return;
      const dt = Math.min((t - (last || t)) / 1000, 0.05);
      last = t;
      // толчок от пальца гаснет по времени, а не по кадрам — одинаково на 30 и 120 Гц
      const damp = Math.exp(-dt * 3.5);
      layers.forEach((flakes, li) => {
        const fall = dt / LAYERS[li].period;
        for (const f of flakes) {
          f.vx *= damp;
          f.vy *= damp;
          f.x += (f.vx * dt) / w;
          f.y += fall + (f.vy * dt) / h;
          if (f.x < -0.02) f.x += 1.04;
          else if (f.x > 1.02) f.x -= 1.04;
          f.s += dt * 0.9 * f.sway;
          if (f.y > 1.02 || f.y < -0.05) {
            f.y = -0.02;
            f.x = Math.random();
            f.vx = 0;
            f.vy = 0;
          }
        }
      });
      paint();
      raf = requestAnimationFrame(frame);
    };
    const sheetOpen = () => document.body.classList.contains('no-scroll');
    const start = () => {
      if (running || reduce.matches || document.hidden || sheetOpen()) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };
    const sync = () => {
      if (document.hidden || sheetOpen() || reduce.matches) stop();
      else start();
    };
    const onMotion = () => {
      stop();
      seed();
      paint();
      sync();
    };
    // палец или курсор: снежинки рядом получают толчок прочь от точки касания; ближние слои — сильнее (видна глубина)
    const push = (x: number, y: number, radius: number, speed: number) => {
      if (!running) return;
      layers.forEach((flakes, li) => {
        const depth = 0.4 + li * 0.45;
        for (const f of flakes) {
          const dx = f.x * w - x;
          const dy = f.y * h - y;
          const d = Math.hypot(dx, dy);
          if (d >= radius || d < 0.1) continue;
          const k = (1 - d / radius) * speed * depth;
          f.vx += (dx / d) * k;
          f.vy += (dy / d) * k;
        }
      });
    };
    let lastMove = 0;
    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMove < 32) return;
      lastMove = now;
      push(e.clientX, e.clientY, PUSH_R, 120);
    };
    const onTap = (e: PointerEvent) => push(e.clientX, e.clientY, TAP_R, 520);
    seed();
    resize();
    paint();
    start();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onTap, { passive: true });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', sync);
    reduce.addEventListener('change', onMotion);
    wide.addEventListener('change', onMotion);
    // лист открывается — снег на паузе (Sheet ставит класс на body)
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => {
      stop();
      mo.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onTap);
      document.removeEventListener('visibilitychange', sync);
      reduce.removeEventListener('change', onMotion);
      wide.removeEventListener('change', onMotion);
    };
  }, []);

  return (
    <>
      <canvas ref={ref} className="snow" aria-hidden="true" />
      <div className="snowdrift" aria-hidden="true" />
    </>
  );
}
