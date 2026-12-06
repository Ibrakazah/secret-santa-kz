/**
 * Звуковые эффекты интерфейса — всё синтезом, коротко и негромко. Каждая функция — тихий no-op,
 * если звуки выключены, вкладка скрыта или нет Web Audio. Вызовы в компонентах однострочные.
 */
import { bellVoice, jinglePhrase, midiFreq, noiseVoice, panner, sfxRun, sleighHit } from './sound';

/** Чтобы частые повторы (двойной тап, каскад) не сливались в кашу. */
const last = new Map<string, number>();
export function throttled(key: string, ms: number, now = Date.now()): boolean {
  const prev = last.get(key) ?? -Infinity;
  if (now - prev < ms) return true;
  last.set(key, now);
  return false;
}

/** Мягкий «динь» на главных кнопках. */
export function tap() {
  if (throttled('tap', 80)) return;
  sfxRun((c, d, t) => bellVoice(c, d, midiFreq(84), t, 0.35, 0.22));
}

/** Тасовка конвертов: серия бумажных шорохов (шум через полосовой фильтр, частота и громкость пляшут). */
export function shuffle() {
  sfxRun((c, d, t) => {
    for (let i = 0; i < 12; i++) {
      const at = t + i * 0.075 + Math.random() * 0.025;
      noiseVoice(c, d, at, 0.045 + Math.random() * 0.03, { freq: 1800 + Math.random() * 1800, q: 0.9, level: 0.35 + Math.random() * 0.25 });
    }
  });
}

/** Встряхивание снежного шара: шуршание снега (шум со сдвигом фильтра) и россыпь высоких звонов. */
export function shakeGlobe() {
  if (throttled('globe', 400)) return;
  sfxRun((c, d, t) => {
    noiseVoice(c, d, t, 0.55, { freq: 900, sweepTo: 3200, q: 0.7, level: 0.35, attack: 0.08 });
    noiseVoice(c, d, t + 0.25, 0.5, { freq: 3000, sweepTo: 1200, q: 0.7, level: 0.25, attack: 0.06 });
    const notes = [96, 100, 103, 98, 101];
    notes.forEach((m, i) => bellVoice(c, d, midiFreq(m), t + 0.08 + i * 0.09 + Math.random() * 0.03, 0.7, 0.16));
  });
}

/** Открытие получателя: короткая фанфара на колокольчиках C–E–G–C и аккорд. */
export function recipientFanfare() {
  sfxRun((c, d, t) => {
    [72, 76, 79].forEach((m, i) => bellVoice(c, d, midiFreq(m), t + i * 0.09, 0.8, 0.5));
    for (const m of [72, 76, 79, 84]) bellVoice(c, d, midiFreq(m), t + 0.3, 1.6, 0.32);
    sleighHit(c, d, t + 0.3, 0.35);
  });
}

/** Сообщение отправлено: лёгкий «вжух» вверх и две ноты. */
export function chatSend() {
  sfxRun((c, d, t) => {
    noiseVoice(c, d, t, 0.14, { freq: 1500, sweepTo: 5000, q: 1.2, level: 0.18, attack: 0.03 });
    bellVoice(c, d, midiFreq(79), t + 0.02, 0.4, 0.28);
    bellVoice(c, d, midiFreq(84), t + 0.09, 0.5, 0.28);
  });
}

/** Пришло сообщение: две мягкие ноты вниз. */
export function chatReceive() {
  if (throttled('recv', 1500)) return;
  sfxRun((c, d, t) => {
    bellVoice(c, d, midiFreq(88), t, 0.7, 0.3);
    bellVoice(c, d, midiFreq(84), t + 0.12, 0.9, 0.3);
  });
}

/** «Подарок куплен»: весёлый мажорный аккорд перебором и встрях бубенцов. */
export function giftBought() {
  sfxRun((c, d, t) => {
    [60, 64, 67, 72, 76].forEach((m, i) => bellVoice(c, d, midiFreq(m + 12), t + i * 0.035, 1.3, 0.3));
    sleighHit(c, d, t + 0.05, 0.4);
    sleighHit(c, d, t + 0.2, 0.3);
  });
}

/** Встряхивание бубенцов в течение dur секунд (ритм ~9 встрясок в секунду). */
function sleighShake(c: BaseAudioContext, d: AudioNode, t: number, dur: number, level: number) {
  for (let x = 0; x < dur; x += 0.11) sleighHit(c, d, t + x + Math.random() * 0.02, level * (0.7 + Math.random() * 0.3));
}

/** Раскрытие пар: фанфара (G–C–E–G, «та-та-таам»), бубенцы и фраза «Jingle Bells». */
export function revealFanfare() {
  sfxRun((c, d, t) => {
    const fan: [number, number, number][] = [
      [67, 0, 0.3], [72, 0.12, 0.3], [76, 0.24, 0.3], [79, 0.36, 1.4],
    ];
    for (const [m, at, dur] of fan) {
      bellVoice(c, d, midiFreq(m), t + at, dur + 0.4, 0.45);
      bellVoice(c, d, midiFreq(m + 12), t + at, dur, 0.18);
    }
    for (const m of [60, 64, 67]) bellVoice(c, d, midiFreq(m), t + 0.36, 1.8, 0.25);
    sleighShake(c, d, t + 0.36, 1.1, 0.4);
    jinglePhrase(c, d, t + 1.2, 0.4);
  });
}

/** Салют: глухой «бум» (синус с падающей частотой + шум) и потрескивание искр. pan: −1 слева … 1 справа. */
export function firework(pan = 0) {
  if (throttled('fw', 120)) return;
  sfxRun((c, d, t) => {
    const p = panner(c, d, pan + (Math.random() - 0.5) * 0.3);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.25);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.6, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g);
    g.connect(p.node);
    o.start(t);
    o.stop(t + 0.35);
    noiseVoice(c, p.node, t, 0.22, { freq: 1100, type: 'lowpass', q: 0.5, level: 0.5 });
    for (let i = 0; i < 14; i++) {
      const at = t + 0.12 + Math.random() * 0.6;
      noiseVoice(c, p.node, at, 0.012 + Math.random() * 0.02, { freq: 4000 + Math.random() * 4000, type: 'highpass', q: 0.7, level: 0.12 + Math.random() * 0.18 });
    }
  });
}

/** Пролёт саней: бубенцы приближаются и удаляются (громкость), пролетая слева направо (панорама). */
export function sleighFlyby() {
  if (throttled('sleigh', 2000)) return;
  sfxRun((c, d, t) => {
    const dur = 2.8;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = panner(c, d, -0.9);
    env.connect(p.node);
    if (p.pan) {
      p.pan.setValueAtTime(-0.9, t);
      p.pan.linearRampToValueAtTime(0.9, t + dur);
    }
    sleighShake(c, env, t, dur, 0.55);
    jinglePhrase(c, env, t + 0.3, 0.35);
  });
}
