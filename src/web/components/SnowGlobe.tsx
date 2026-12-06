import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Avatar as AvatarId } from '../../shared/api';
import { Avatar, MysteryAvatar } from './Avatar';
import { RevealFx, prefersReducedMotion, type RevealFxHandle } from './RevealFx';
import { isUnwrapped, markUnwrapped } from '../lib/unwrap';
import { recipientFanfare, shakeGlobe } from '../lib/sfx';
import { haptic } from '../lib/telegram';

import { t } from '../i18n';
type Stage = 'idle' | 'shaking' | 'settling' | 'done';

/** Тайминги, мс: вьюга в шаре → снег оседает и проступает получатель → обычная карточка. */
const T_SHAKE = 900;
const T_SHOW = 1500;
const T_DONE = 3600;
const FLAKES = 140;

type Flake = { x: number; y: number; vx: number; vy: number; r: number; a: number };

/**
 * Снег внутри шара: частицы живут в круге радиуса R, оседают сугробом на дне.
 * Встряхивание (тап, кнопка, движение телефона) раскручивает вьюгу, потом снег медленно ложится.
 */
function useGlobeSnow(canvas: React.RefObject<HTMLCanvasElement | null>, stage: Stage, poke: React.RefObject<number>) {
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const size = el.clientWidth || 200;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = Math.round(size * dpr);
    el.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = size / 2;
    // в покое снег лежит на дне — сугроб внизу шара
    const flakes: Flake[] = Array.from({ length: FLAKES }, () => {
      const ang = Math.PI * (0.2 + Math.random() * 0.6);
      const d = R * (0.62 + Math.random() * 0.32);
      return { x: Math.cos(ang) * d * 1.1, y: Math.sin(ang) * d, vx: 0, vy: 0, r: 0.8 + Math.random() * 2.2, a: 0.55 + Math.random() * 0.45 };
    });
    let raf = 0;
    let last = 0;
    let swirl = 0;
    let seen = poke.current;
    const frame = (now: number) => {
      const dt = Math.min((now - (last || now)) / 1000, 0.04);
      last = now;
      // новый толчок — закручиваем вьюгу
      if (poke.current !== seen) {
        seen = poke.current;
        swirl = 1;
        for (const f of flakes) {
          f.vx += (Math.random() - 0.5) * 520;
          f.vy -= 180 + Math.random() * 360;
        }
      }
      swirl = Math.max(0, swirl - dt * 0.9);
      for (const f of flakes) {
        // вихрь вокруг центра, пока шар «трясётся», и медленное падение потом
        f.vx += -f.y * swirl * 9 * dt + (Math.random() - 0.5) * 30 * dt;
        f.vy += f.x * swirl * 9 * dt + (22 + f.r * 8) * dt;
        const drag = swirl > 0.05 ? 0.985 : 0.93;
        f.vx *= drag;
        f.vy *= drag;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        const d = Math.hypot(f.x, f.y);
        const lim = R - 6 - f.r;
        if (d > lim) {
          f.x *= lim / d;
          f.y *= lim / d;
          f.vx *= -0.2;
          f.vy *= -0.2;
        }
      }
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = '#ffffff';
      for (const f of flakes) {
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(R + f.x, R + f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // «меньше движения»: один неподвижный кадр с сугробом, без цикла
      if (prefersReducedMotion()) return;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [canvas, poke, stage === 'done']); // eslint-disable-line react-hooks/exhaustive-deps -- нужен только переход в done, а не каждая смена стадии
}

/**
 * Первое открытие «Кому я дарю»: снежный шар. Встряхни — поднимется вьюга, а когда снег осядет, внутри окажется получатель.
 * Пока шар не встряхнули, ничего о получателе не рендерится (имя не мелькнёт ниже).
 * Отметка «открыто» — только id группы в localStorage.
 */
export function SnowGlobe({ groupId, avatar, name, hidden = false, children }: { groupId: string; avatar: AvatarId; name: string; hidden?: boolean; children: ReactNode }) {
  const [stage, setStage] = useState<Stage>(() => (isUnwrapped(groupId) ? 'done' : 'idle'));
  const [fresh, setFresh] = useState(false);
  const fx = useRef<RevealFxHandle>(null);
  const globeRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const poke = useRef(0);
  useGlobeSnow(canvasRef, stage, poke);

  // таймеры живут в ref и гасятся только при размонтировании: смена стадии не должна отменять следующие шаги
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const afterRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // после шара фокус — на открывшуюся карточку, а не в начало страницы
    const el = afterRef.current;
    if (!fresh || !el) return;
    el.focus({ preventScroll: true });
    // высокий шар сменился короткой карточкой — страница осталась прокрученной, и имя получателя пряталось
    // под липкой шапкой с вкладками. Возвращаем начало карточки в поле зрения ниже шапки.
    const top = el.getBoundingClientRect().top;
    const sticky = (document.querySelector('.group-tabs, .tabs') as HTMLElement | null)?.getBoundingClientRect().bottom ?? 0;
    const pad = Math.max(sticky, 72) + 12;
    if (top < pad || top > window.innerHeight * 0.6)
      window.scrollTo({ top: window.scrollY + top - pad, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [fresh]);
  const runCeremony = () => {
    timers.current = [
      setTimeout(() => setStage('settling'), T_SHAKE),
      setTimeout(() => {
        recipientFanfare();
        haptic('success');
        const r = globeRef.current?.getBoundingClientRect();
        if (r) fx.current?.fire('sparks', r.left + r.width / 2, r.top + r.height * 0.4);
      }, T_SHOW),
      setTimeout(() => {
        setFresh(true);
        setStage('done');
      }, T_DONE),
    ];
  };

  const shake = () => {
    if (stage === 'done') return;
    poke.current++;
    haptic('light');
    shakeGlobe();
    if (stage !== 'idle') return; // повторные тапы просто подкручивают вьюгу
    markUnwrapped(groupId);
    if (prefersReducedMotion()) {
      recipientFanfare();
      setFresh(true);
      setStage('done');
      return;
    }
    setStage('shaking');
    runCeremony();
  };

  // встряхнуть сам телефон (Android и браузеры без запроса разрешения; на iOS — тап или кнопка)
  const shakeRef = useRef(shake);
  shakeRef.current = shake;
  useEffect(() => {
    if (stage === 'done' || typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return;
    let lastHit = 0;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const g = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
      const now = performance.now();
      if (g > 22 && now - lastHit > 600) {
        lastHit = now;
        shakeRef.current();
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [stage === 'done']); // eslint-disable-line react-hooks/exhaustive-deps -- shake берём через ref, слушатель не пересоздаём

  const revealed = stage === 'settling';
  return (
    <>
      <p className="gu-sr" aria-live="polite">
        {stage === 'settling' || (stage === 'done' && fresh) ? (hidden ? t('Ваш получатель — тайна до раскрытия') : t('Ваш получатель: {name}', { name })) : ''}
      </p>
      <RevealFx ref={fx} />
      {stage === 'done' ? (
        <div ref={afterRef} tabIndex={fresh ? -1 : undefined} style={fresh ? { outline: 'none' } : undefined} className={fresh ? 'gu-after' : undefined}>{children}</div>
      ) : (
        <section className={`card postcard gu-card sg-card sg-${stage}`} aria-labelledby="sg-title">
          <p className="eyebrow">{t('Жеребьёвка прошла')}</p>
          <h2 id="sg-title">{t('Ваш получатель — в снежном шаре')}</h2>
          <p className="muted">
            {hidden
              ? t('Встряхните шар: когда снег уляжется, вы увидите вишлист своего получателя. Кто он — тайна до раскрытия, даже для вас.')
              : t('Встряхните шар: когда снег уляжется, вы увидите, кому дарите. Даже организатор не знает.')}
          </p>
          {/* шар можно просто коснуться; для клавиатуры и экранного диктора — кнопка ниже */}
          <div className="sg-globe" ref={globeRef} onClick={shake} aria-hidden="true">
            <div className="sg-glass">
              <div className="sg-scene">
                {revealed ? (
                  <div className="sg-who">
                    {hidden ? <MysteryAvatar size={76} /> : <Avatar id={avatar} size={76} />}
                    <strong className={hidden ? 'sg-mystery' : undefined}>{hidden ? t('Тайна до раскрытия') : name}</strong>
                  </div>
                ) : (
                  <svg className="sg-tree" viewBox="0 0 60 70">
                    <path d="M30 4 L46 30 H38 L52 50 H8 L22 30 H14 Z" fill="#2f6e8f" />
                    <path d="M30 4 L46 30 H38 L52 50 H8 L22 30 H14 Z" fill="none" stroke="#e8f3ff" strokeOpacity=".7" strokeWidth="1.5" />
                    <rect x="26" y="50" width="8" height="10" fill="#7a5a3a" />
                    <circle cx="30" cy="5" r="3" fill="#f2c14e" />
                    <text x="30" y="40" textAnchor="middle" fontSize="16" fontWeight="800" fill="#ffffff">?</text>
                  </svg>
                )}
              </div>
              <canvas ref={canvasRef} className="sg-snow" />
              <div className="sg-shine" />
            </div>
            <div className="sg-base">
              <span className="sg-plate">{t('Тайный Санта')}</span>
            </div>
          </div>
          <button type="button" className="btn btn-gold btn-lg btn-block gu-cta" onClick={shake} aria-disabled={stage !== 'idle'}>
            {t('Встряхнуть шар')}
          </button>
        </section>
      )}
    </>
  );
}
