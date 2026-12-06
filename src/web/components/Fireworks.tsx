import { useEffect, useRef } from 'react';

/**
 * Салют за карточками пар на экране раскрытия: 1–3 залпа раз в несколько секунд — искра взлетает, рассыпается и гаснет.
 * Один rAF-цикл; останавливается в скрытой вкладке и при размонтировании. Монтирует его только Scene (и не при reduced-motion).
 * Конфетти раскрытия (RevealFx) — разовый выстрел на переднем плане; здесь — фоновая декорация, поэтому отдельный лёгкий холст.
 */
const COLORS = ['#f2c14e', '#ffd978', '#e04a66', '#4fb286', '#7fb4ff', '#ffffff'];

type Rocket = { x: number; y: number; vy: number; top: number; c: string };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; age: number; c: string };

export function Fireworks() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    let w = 0;
    let h = 0;
    let raf = 0;
    let last = 0;
    let nextVolley = 600;
    let rockets: Rocket[] = [];
    let sparks: Spark[] = [];
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const launch = () => {
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        rockets.push({
          x: w * (0.15 + Math.random() * 0.7),
          y: h + 10 + i * 40,
          vy: -(h * 0.75 + Math.random() * h * 0.25),
          top: h * (0.12 + Math.random() * 0.3),
          c: COLORS[(Math.random() * COLORS.length) | 0],
        });
      }
    };
    const burst = (r: Rocket) => {
      const n = w < 500 ? 34 : 54;
      const speed = Math.min(w, h) * (0.22 + Math.random() * 0.12);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
        const v = speed * (0.6 + Math.random() * 0.4);
        sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.1 + Math.random() * 0.6, age: 0, c: Math.random() < 0.2 ? '#fff' : r.c });
      }
    };
    const frame = (t: number) => {
      const dt = Math.min((t - (last || t)) / 1000, 0.05);
      last = t;
      nextVolley -= dt * 1000;
      if (nextVolley <= 0) {
        launch();
        nextVolley = 2200 + Math.random() * 2600;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const keep: Rocket[] = [];
      for (const r of rockets) {
        r.y += r.vy * dt;
        r.vy *= Math.pow(0.35, dt);
        if (r.y <= r.top || r.vy > -60) {
          burst(r);
          continue;
        }
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = r.c;
        ctx.fillRect(r.x - 1, r.y, 2, 9);
        keep.push(r);
      }
      rockets = keep;
      const alive: Spark[] = [];
      const drag = Math.pow(0.25, dt);
      for (const s of sparks) {
        s.age += dt;
        if (s.age >= s.life) continue;
        s.vx *= drag;
        s.vy = s.vy * drag + 70 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const k = 1 - s.age / s.life;
        ctx.globalAlpha = k * k;
        ctx.fillStyle = s.c;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 1.2 + k * 1.3, 0, Math.PI * 2);
        ctx.fill();
        alive.push(s);
      }
      sparks = alive;
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (raf || document.hidden) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVis = () => (document.hidden ? stop() : start());
    fit();
    start();
    window.addEventListener('resize', fit);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stop();
      window.removeEventListener('resize', fit);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  return <canvas ref={ref} className="sky-fireworks" />;
}
