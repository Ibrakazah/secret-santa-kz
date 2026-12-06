import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { SleighArt } from './Sleigh';
import { useSky } from './sky';
import { Fireworks } from './Fireworks';

/**
 * Живой фон за всем приложением: северное сияние, мерцающие звёзды, заснеженные холмы с ёлкой,
 * снеговиком и домиком, изредка — сани Санты по дуге. Всё на CSS (transform/opacity), постоянного JS-цикла нет:
 * параллакс пересчитывается только по событию пальца/мыши или наклона телефона.
 * Снег (Snow.tsx) рисуется поверх, контент — ещё выше. На экране раскрытия небо темнеет, после раскрытия — салют.
 */

/** Звёзды — box-shadow одной точки: десятки звёзд за один слой без лишних узлов. Детерминированный разброс, чтобы не прыгали между рендерами. */
function starField(count: number, seed: number, size: number) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = (rnd() * 100).toFixed(2);
    const y = (rnd() * rnd() * 70).toFixed(2); // гуще у верха неба
    const a = (0.45 + rnd() * 0.55).toFixed(2);
    out.push(`${x}vw ${y}vh 0 ${size > 1 ? 0.4 : 0}px rgba(235,243,255,${a})`);
  }
  return out.join(',');
}
const STARS = [starField(46, 7, 1), starField(30, 91, 1.5), starField(14, 313, 2)];

/** Огоньки на большой ёлке: x, y, цвет. */
const LIGHTS: [number, number, string][] = [
  [700, 112, '#f2c14e'], [722, 118, '#e04a66'], [684, 124, '#7fb4ff'],
  [712, 136, '#4fb286'], [692, 146, '#f2c14e'], [735, 142, '#7fb4ff'],
  [668, 150, '#e04a66'], [725, 160, '#f2c14e'], [700, 166, '#e04a66'], [678, 172, '#4fb286'], [748, 170, '#e04a66'],
];

const pickDelay = () => 20000 + Math.random() * 20000;

export function Scene() {
  const sky = useSky();
  const ref = useRef<HTMLDivElement>(null);
  const [fly, setFly] = useState(0);
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // параллакс: палец/мышь и наклон телефона (только там, где наклон доступен без запроса разрешения — на iOS пропускаем)
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    let raf = 0;
    let tx = 0;
    let ty = 0;
    const apply = () => {
      raf = 0;
      el.style.setProperty('--px', tx.toFixed(3));
      el.style.setProperty('--py', ty.toFixed(3));
    };
    const set = (x: number, y: number) => {
      tx = Math.max(-1, Math.min(1, x));
      ty = Math.max(-1, Math.min(1, y));
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onMove = (e: PointerEvent) => set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      set(e.gamma / 25, (e.beta - 45) / 30);
    };
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: unknown } }).DeviceOrientationEvent;
    const tilt = !!DOE && typeof DOE.requestPermission !== 'function';
    window.addEventListener('pointermove', onMove, { passive: true });
    if (tilt) window.addEventListener('deviceorientation', onTilt, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      if (tilt) window.removeEventListener('deviceorientation', onTilt);
      el.style.removeProperty('--px');
      el.style.removeProperty('--py');
    };
  }, [reduced]);

  // сани: раз в 20–40 секунд, только в видимой вкладке и без reduced-motion
  useEffect(() => {
    if (reduced) return;
    let timer = 0;
    const plan = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!document.hidden) setFly((n) => n + 1);
        plan(pickDelay());
      }, ms);
    };
    plan(9000 + Math.random() * 8000);
    const onVis = () => (document.hidden ? window.clearTimeout(timer) : plan(pickDelay()));
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [reduced]);

  return (
    <div ref={ref} className={`scene scene-${sky}`} aria-hidden="true">
      <div className="scene-aurora">
        <span className="aur aur-1" />
        <span className="aur aur-2" />
        <span className="aur aur-3" />
      </div>
      <div className="scene-stars">
        {STARS.map((sh, i) => (
          <span key={i} className={`stars stars-${i + 1}`} style={{ boxShadow: sh } as CSSProperties} />
        ))}
      </div>
      <div className="scene-dim" />
      {sky === 'fireworks' && !reduced && <Fireworks />}
      {fly > 0 && !reduced && (
        <div key={fly} className="sky-sleigh" onAnimationEnd={(e) => e.target === e.currentTarget && setFly(0)}>
          <div className="sky-sleigh-arc">
            <SleighArt className="sky-sleigh-svg" />
          </div>
        </div>
      )}

      {/* дальние холмы с ёлочками */}
      <svg className="hill hill-far" viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice">
        <path d="M0 120 Q120 80 260 108 T540 96 T820 104 T1060 90 T1200 102 V200 H0Z" fill="#1d3d72" />
        <path d="M0 120 Q120 80 260 108 T540 96 T820 104 T1060 90 T1200 102 V112 Q1060 100 820 114 T540 106 T260 118 T0 130Z" fill="#9fbbe3" opacity=".28" />
        <g fill="#183463">
          {[80, 150, 330, 410, 470, 880, 940, 1010, 1130].map((x, i) => (
            <path key={x} d={`M${x} ${86 + (i % 3) * 8} l${12 + (i % 2) * 4} ${30} h-${24 + (i % 2) * 8}z`} />
          ))}
        </g>
      </svg>

      {/* средний план */}
      <svg className="hill hill-mid" viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice">
        <path d="M0 150 Q180 112 380 140 T760 128 T1200 138 V200 H0Z" fill="#2a4f8c" />
        <path d="M0 150 Q180 112 380 140 T760 128 T1200 138 V146 Q980 128 760 138 T380 150 T0 160Z" fill="#c9dbf3" opacity=".45" />
        <g fill="#21427a">
          {[40, 230, 300, 520, 860, 1080, 1150].map((x, i) => (
            <g key={x}>
              <path d={`M${x} ${100 + (i % 2) * 10} l18 26 h-36z M${x} ${114 + (i % 2) * 10} l22 30 h-44z`} />
              <path d={`M${x} ${100 + (i % 2) * 10} l9 13 h-18z`} fill="#dce8f8" opacity=".5" />
            </g>
          ))}
        </g>
      </svg>

      {/* ближний план: ёлка, снеговик, домик */}
      <svg className="hill hill-near" viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice">
        {/* домик с тёплым окном и дымом */}
        <g className="house">
          <rect x="455" y="146" width="56" height="34" fill="#3a2a3e" />
          <path d="M447 148 L483 120 L519 148Z" fill="#e9f1fb" />
          <rect x="497" y="118" width="9" height="20" fill="#3a2a3e" />
          <rect className="house-window" x="466" y="156" width="14" height="12" rx="1.5" fill="#ffc867" />
          <rect x="488" y="160" width="12" height="20" fill="#5b3a2c" />
          <circle className="smoke smoke-1" cx="501" cy="112" r="4" fill="#c9d8ee" />
          <circle className="smoke smoke-2" cx="501" cy="112" r="5" fill="#c9d8ee" />
          <circle className="smoke smoke-3" cx="501" cy="112" r="6" fill="#c9d8ee" />
        </g>
        {/* снеговик */}
        <g className="snowman">
          <circle cx="590" cy="170" r="15" fill="#eef4fc" />
          <circle cx="590" cy="146" r="11" fill="#eef4fc" />
          <circle cx="586" cy="144" r="1.4" fill="#16233d" />
          <circle cx="594" cy="144" r="1.4" fill="#16233d" />
          <path d="M590 148 l9 2 l-9 1z" fill="#f08a3c" />
          <path d="M579 154 h22" stroke="#c8243f" strokeWidth="4" strokeLinecap="round" />
          <rect x="582" y="128" width="16" height="9" rx="1" fill="#16233d" />
          <rect x="579" y="136" width="22" height="3" rx="1" fill="#16233d" />
        </g>
        {/* большая украшенная ёлка */}
        <g className="xtree">
          <rect x="698" y="176" width="10" height="12" fill="#5b3a2c" />
          <path d="M703 96 L738 150 H668Z" fill="#1f5a4a" />
          <path d="M703 112 L750 170 H656Z" fill="#1b5143" />
          <path d="M703 132 L762 184 H644Z" fill="#174838" />
          <path d="M703 96 L716 116 Q703 112 690 116Z M672 150 Q703 140 734 150 L738 150 H668Z" fill="#e9f1fb" opacity=".55" />
          {LIGHTS.map(([x, y, c], i) => (
            <circle key={i} className="xlight" cx={x} cy={y} r="3.2" fill={c} style={{ ['--i' as string]: i, color: c } as CSSProperties} />
          ))}
          <path className="xstar" d="M703 80 l3.5 7.5 8 1 -6 5.5 1.6 8 -7.1 -4 -7.1 4 1.6 -8 -6 -5.5 8 -1z" fill="#f2c14e" />
        </g>
        <path d="M0 176 Q160 160 360 172 T760 178 T1200 168 V200 H0Z" fill="#dbe7f7" opacity=".92" />
        <path d="M0 186 Q240 174 520 186 T1200 182 V200 H0Z" fill="#f4f8ff" />
      </svg>
    </div>
  );
}
