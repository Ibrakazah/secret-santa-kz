import { useEffect, useRef } from 'react';

/** Три слоя снега (DESIGN-BRIEF 2.1): дальний, средний, ближний. Скорость — секунд на высоту экрана. */
const LAYERS = [
  { share: 0.5, rMin: 0.6, rMax: 1, alpha: 0.25, period: 30, blur: 0 },
  { share: 0.35, rMin: 1.5, rMax: 2, alpha: 0.55, period: 20, blur: 0 },
  { share: 0.15, rMin: 2.5, rMax: 3.5, alpha: 0.9, period: 12, blur: 2 },
] as const;

type Flake = { x: number; y: number; r: number; s: number; sway: number };

const make = (layer: number, count: number): Flake[] => {
  const L = LAYERS[layer];
  return Array.from({ length: count }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: L.rMin + Math.random() * (L.rMax - L.rMin),
    s: Math.random() * Math.PI * 2,
    sway: 0.6 + Math.random() * 0.8,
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
        ctx.globalAlpha = L.alpha;
        ctx.shadowBlur = L.blur;
        ctx.shadowColor = 'rgba(255,255,255,.9)';
        ctx.beginPath();
        for (const f of flakes) {
          const x = f.x * w + Math.sin(f.s) * 8 * f.sway;
          const y = f.y * h;
          ctx.moveTo(x + f.r, y);
          ctx.arc(x, y, f.r, 0, Math.PI * 2);
        }
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    };
    const frame = (t: number) => {
      if (!running) return;
      const dt = Math.min((t - (last || t)) / 1000, 0.05);
      last = t;
      layers.forEach((flakes, li) => {
        const fall = dt / LAYERS[li].period;
        for (const f of flakes) {
          f.y += fall;
          f.s += dt * 0.9 * f.sway;
          if (f.y > 1.02) {
            f.y = -0.02;
            f.x = Math.random();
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
    seed();
    resize();
    paint();
    start();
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
