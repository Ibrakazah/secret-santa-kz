/**
 * Колокольчики без звуковых файлов: Web Audio синтезирует ноту из основного тона и двух обертонов
 * (спектр колокола), с экспоненциальным затуханием. Звук по умолчанию выключен; включается
 * переключателем в шапке или в профиле. Любая ошибка — тихий no-op: звук только украшение.
 */

export const SOUND_KEY = 'santa:sound';
export const SOUND_EVENT = 'santa:sound-changed';
export const VOLUME = 0.15;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export function isSoundOn(s: Store | null = store()): boolean {
  try {
    return s?.getItem(SOUND_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoundOn(v: boolean, s: Store | null = store()) {
  try {
    s?.setItem(SOUND_KEY, v ? '1' : '0');
  } catch {
    /* приватный режим: настройка живёт до перезагрузки */
  }
  try {
    window.dispatchEvent(new CustomEvent(SOUND_EVENT, { detail: v }));
  } catch {
    /* вне браузера */
  }
}

/** Частота ноты по номеру MIDI (A4 = 69 = 440 Гц). */
export const midiFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Пентатоника C5 D5 E5 G5 A5 C6 — любые две ноты подряд звучат мягко. */
export const PENTA = [72, 74, 76, 79, 81, 84];
export const chimeMidi = (i: number) => PENTA[((Math.trunc(i) % PENTA.length) + PENTA.length) % PENTA.length];

/** Обертоны колокола: основной тон, ×2,76 и ×5,4 с убывающей громкостью. */
export const BELL_PARTIALS: { ratio: number; gain: number }[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2.76, gain: 0.4 },
  { ratio: 5.4, gain: 0.18 },
];

/** «Jingle Bells», первая фраза: [MIDI, начало в долях]. E E E, E E E, E G C D E. */
export const JINGLE: [number, number][] = [
  [76, 0], [76, 1], [76, 2],
  [76, 4], [76, 5], [76, 6],
  [76, 8], [79, 9], [72, 10], [74, 11.5], [76, 12],
];
export const JINGLE_BEAT = 0.15;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = VOLUME;
      master.connect(ctx.destination);
    }
    // iOS и Telegram держат контекст в suspended до жеста пользователя
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

/** Разбудить звук на жесте (касание экрана): после перезагрузки страницы контекст создаётся «спящим». */
export function unlockAudio() {
  if (isSoundOn()) audio();
}

function canPlay(): boolean {
  try {
    return isSoundOn() && !document.hidden;
  } catch {
    return false;
  }
}

function bell(freq: number, at: number, dur: number, level = 1) {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime + Math.max(0, at);
  for (const p of BELL_PARTIALS) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * p.ratio;
    // верхние обертоны гаснут быстрее — так и звучит металл
    const d = dur / p.ratio ** 0.35;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, p.gain * level), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + d + 0.05);
  }
}

/** Одна нота колокольчика: i-я ступень пентатоники по кругу. */
export function chime(i = 0) {
  if (!canPlay()) return;
  try {
    bell(midiFreq(chimeMidi(i)), 0, 1.2, 0.8);
  } catch {
    /* звук — украшение */
  }
}

/** Первая фраза «Jingle Bells» колокольчиками — финал раскрытия. */
export function jingle() {
  if (!canPlay()) return;
  try {
    for (const [m, beat] of JINGLE) bell(midiFreq(m + 12), beat * JINGLE_BEAT, 0.9, 0.55);
  } catch {
    /* звук — украшение */
  }
}

/** Низкий удар курантов: печать на жеребьёвке. */
export function strike() {
  if (!canPlay()) return;
  try {
    bell(midiFreq(55), 0, 2.2, 1);
    bell(midiFreq(67), 0.01, 1.4, 0.35);
  } catch {
    /* звук — украшение */
  }
}
