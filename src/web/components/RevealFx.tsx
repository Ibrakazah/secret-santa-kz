import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { firework } from '../lib/sfx';

type FxKind = 'burst' | 'sparks' | 'snow';
export type RevealFxHandle = { fire: (kind: FxKind, x?: number, y?: number) => void };

type P = {
  x: number; y: number; vx: number; vy: number; g: number; drag: number;
  r: number; rot: number; vr: number; c: string; shape: 0 | 1 | 2 | 3; life: number; age: number; sway: number; ph: number;
};

const COLORS = ['#f2c14e', '#ffd978', '#e04a66', '#ffffff', '#4fb286', '#7fb4ff', '#ff9bad'];
const GOLD = ['#fff1b8', '#f2c14e', '#ffd978', '#fff'];

export const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Один canvas на весь экран: конфетти, искры и снегопад. Работает на transform-less 2D, цикл rAF живёт, пока есть частицы. */
export const RevealFx = forwardRef<RevealFxHandle>(function RevealFx(_, ref) {
  const cv = useRef<HTMLCanvasElement>(null);
  const parts = useRef<P[]>([]);
  const raf = useRef(0);
  const last = useRef(0);
  const size = useRef({ w: 0, h: 0, dpr: 1 });

  const loop = useRef<(t: number) => void>(() => {});
  loop.current = (t: number) => {
    const canvas = cv.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dt = Math.min(2.2, (t - (last.current || t)) / 16.67);
    last.current = t;
    const { w, h, dpr } = size.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const next: P[] = [];
    for (const p of parts.current) {
      p.age += dt;
      if (p.age > p.life) continue;
      p.vy += p.g * dt;
      p.vx *= Math.pow(p.drag, dt);
      p.vy *= p.g > 0.05 ? Math.pow(p.drag, dt) : 1;
      p.x += (p.vx + Math.sin(p.age * 0.05 + p.ph) * p.sway) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.y > h + 30) continue;
      const k = p.age / p.life;
      ctx.globalAlpha = k > 0.7 ? Math.max(0, 1 - (k - 0.7) / 0.3) : 1;
      ctx.fillStyle = p.c;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.shape === 0) ctx.fillRect(-p.r / 2, -p.r / 3, p.r, p.r * 0.6);
      else if (p.shape === 1) {
        ctx.beginPath();
        ctx.arc(0, 0, p.r / 2, 0, 6.3);
        ctx.fill();
      } else if (p.shape === 2) {
        // четырёхлучевая искра
        const a = p.r, b = p.r * 0.22;
        ctx.beginPath();
        ctx.moveTo(0, -a); ctx.lineTo(b, -b); ctx.lineTo(a, 0); ctx.lineTo(b, b);
        ctx.lineTo(0, a); ctx.lineTo(-b, b); ctx.lineTo(-a, 0); ctx.lineTo(-b, -b);
        ctx.closePath();
        ctx.fill();
      } else {
        // снежинка — мягкий круг с ореолом
        ctx.globalAlpha *= 0.85;
        ctx.beginPath();
        ctx.arc(0, 0, p.r / 2, 0, 6.3);
        ctx.fill();
      }
      ctx.restore();
      next.push(p);
    }
    parts.current = next;
    if (next.length) raf.current = requestAnimationFrame((tt) => loop.current(tt));
    else {
      raf.current = 0;
      last.current = 0;
      ctx.clearRect(0, 0, w, h);
    }
  };

  const start = () => {
    if (!raf.current) raf.current = requestAnimationFrame((tt) => loop.current(tt));
  };

  useEffect(() => {
    const fit = () => {
      const c = cv.current;
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth, h = window.innerHeight;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      size.current = { w, h, dpr };
    };
    fit();
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('resize', fit);
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, []);

  useImperativeHandle(ref, () => ({
    fire(kind, x, y) {
      // в скрытой вкладке кадры стоят, а слайды вечеринки продолжают звать салют — частицы копились, и возврат на вкладку подвисал
      if (prefersReducedMotion() || document.hidden) return;
      if (parts.current.length > 600) return;
      const { w, h } = size.current;
      const cx = x ?? w / 2, cy = y ?? h * 0.4;
      const list = parts.current;
      const mobile = w < 500;
      if (kind === 'burst') {
        firework(w ? (cx / w) * 2 - 1 : 0);
        const n = mobile ? 90 : 150;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2;
          const v = 4 + Math.random() * 11;
          list.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 5, g: 0.28, drag: 0.985, r: 5 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: COLORS[(Math.random() * COLORS.length) | 0], shape: (Math.random() < 0.25 ? 1 : 0) as 0 | 1, life: 120 + Math.random() * 60, age: 0, sway: 0, ph: 0 });
        }
        for (let i = 0; i < 26; i++) {
          const a = Math.random() * Math.PI * 2;
          const v = 2 + Math.random() * 8;
          list.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, g: 0.06, drag: 0.97, r: 6 + Math.random() * 9, rot: 0.8, vr: 0.05, c: GOLD[(Math.random() * GOLD.length) | 0], shape: 2, life: 70 + Math.random() * 40, age: 0, sway: 0, ph: 0 });
        }
      } else if (kind === 'sparks') {
        for (let i = 0; i < 16; i++) {
          const a = Math.random() * Math.PI * 2;
          const v = 1 + Math.random() * 4.5;
          list.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, g: 0.03, drag: 0.95, r: 4 + Math.random() * 6, rot: 0.8, vr: 0.06, c: GOLD[(Math.random() * GOLD.length) | 0], shape: 2, life: 40 + Math.random() * 25, age: 0, sway: 0, ph: 0 });
        }
      } else {
        const n = mobile ? 36 : 70;
        for (let i = 0; i < n; i++) {
          list.push({ x: Math.random() * w, y: -10 - Math.random() * h * 0.5, vx: 0, vy: 0.8 + Math.random() * 1.4, g: 0, drag: 1, r: 3 + Math.random() * 5, rot: 0, vr: 0, c: '#fff', shape: 3, life: 520 + Math.random() * 200, age: 0, sway: 0.5 + Math.random() * 0.7, ph: Math.random() * 6 });
        }
      }
      start();
    },
  }));

  return <canvas ref={cv} className="rv-fx" aria-hidden="true" />;
});
