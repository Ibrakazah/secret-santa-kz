/**
 * Звук без файлов: всё синтезирует Web Audio — колокольчики (основной тон + обертоны с затуханием),
 * бубенцы (шумовой всплеск через полосовой фильтр), бас, мягкая реверберация (свёртка с синтезированным
 * импульсом). Один переключатель «Звуки» (по умолчанию включены; нота в шапке и профиль). До жеста
 * пользователя ничего не играет — так требуют браузеры. Любая ошибка — тихий no-op: звук только украшение.
 *
 * Почему «звук не работал»: (1) он был выключен по умолчанию, а переключатель — неприметная нота в шапке;
 * (2) на iPhone Web Audio молчит при беззвучном переключателе (категория ambient) — переводим аудиосессию
 * в playback (navigator.audioSession, Safari 17+, и беззвучный <audio> для старых iOS), но только когда
 * человек сам включил звук переключателем — playback ещё и приглушает чужую музыку (Spotify и т. п.),
 * навязывать это всем по умолчанию нельзя; (3) громкость была 0.15 — теперь шина SFX 0.5 и лимитер.
 */

export const SOUND_KEY = 'santa:sound';
export const SOUND_EVENT = 'santa:sound-changed';

/** Громкость шины эффектов (до лимитера). */
export const SFX_VOLUME = 0.5;
const REVERB_WET = 0.28;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};
const read = (k: string, s: Store | null) => {
  try {
    return s?.getItem(k) ?? null;
  } catch {
    return null;
  }
};
function write(k: string, v: string, s: Store | null) {
  try {
    s?.setItem(k, v);
  } catch {
    /* приватный режим: настройка живёт до перезагрузки */
  }
}
function notify() {
  try {
    window.dispatchEvent(new CustomEvent(SOUND_EVENT));
  } catch {
    /* вне браузера */
  }
}

/** Звуки (SFX) включены, пока человек сам их не выключил. */
export function isSoundOn(s: Store | null = store()): boolean {
  return read(SOUND_KEY, s) !== '0';
}
export function setSoundOn(v: boolean, s: Store | null = store()) {
  write(SOUND_KEY, v ? '1' : '0', s);
  notify();
  if (v) unlockAudio();
  else silenceNow();
}

/**
 * Выключили звук — заглушить и то, что уже поставлено в очередь: фанфара раскрытия и пролёт саней длятся
 * по 3 секунды и иначе доигрывали после нажатия «выкл». Старую шину отключаем, новые эффекты пойдут в свежую.
 */
function silenceNow() {
  if (!ctx || !graph) return;
  try {
    graph.sfx.disconnect();
    graph = buildGraph(ctx);
  } catch {
    /* звук — украшение */
  }
}

/** Человек сам включил звук в приложении — тогда можно играть и при беззвучном режиме iPhone. */
const explicitConsent = (s: Store | null = store()) => read(SOUND_KEY, s) === '1';

/* ---------- ноты ---------- */

/** Частота ноты по номеру MIDI (A4 = 69 = 440 Гц). */
export const midiFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Пентатоника C5 D5 E5 G5 A5 C6 — любые две ноты подряд звучат мягко. */
export const PENTA = [72, 74, 76, 79, 81, 84];
export const chimeMidi = (i: number) => PENTA[((Math.trunc(i) % PENTA.length) + PENTA.length) % PENTA.length];

export type Partial = { ratio: number; gain: number };
/** Обертоны колокола: основной тон, ×2,76 и ×5,4 с убывающей громкостью. */
export const BELL_PARTIALS: Partial[] = [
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
const JINGLE_BEAT = 0.15;

/* ---------- граф: шины, реверберация, лимитер ---------- */

export type Graph = { sfx: GainNode; out: AudioNode };

/** Импульс реверберации: стерео-шум с экспоненциальным затуханием (комната ~1,8 с). */
export function makeImpulse(c: BaseAudioContext, seconds = 1.8, decay = 3): AudioBuffer {
  const len = Math.max(1, Math.floor(c.sampleRate * seconds));
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

/** Шина SFX → (сухой сигнал + реверберация) → мягкий лимитер → выход. Работает и в OfflineAudioContext. */
export function buildGraph(c: BaseAudioContext, dest: AudioNode = c.destination): Graph {
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  limiter.connect(dest);
  const verb = c.createConvolver();
  verb.buffer = makeImpulse(c);
  const wet = c.createGain();
  wet.gain.value = REVERB_WET;
  verb.connect(wet);
  wet.connect(limiter);
  const sfx = c.createGain();
  sfx.gain.value = SFX_VOLUME;
  sfx.connect(limiter);
  sfx.connect(verb);
  return { sfx, out: limiter };
}

/* ---------- голоса ---------- */

/** Колокол: сумма синусов, верхние обертоны гаснут быстрее — так звучит металл. */
export function bellVoice(c: BaseAudioContext, dest: AudioNode, freq: number, t0: number, dur: number, level = 1, partials: Partial[] = BELL_PARTIALS) {
  for (const p of partials) {
    const f = freq * p.ratio;
    if (f > 18000) continue;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = f;
    const d = dur / p.ratio ** 0.35;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, p.gain * level), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    osc.connect(g);
    g.connect(dest);
    osc.start(t0);
    osc.stop(t0 + d + 0.05);
  }
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(c: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(c);
  if (!b) {
    b = c.createBuffer(1, Math.floor(c.sampleRate * 1.5), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(c, b);
  }
  return b;
}

/** Шумовой всплеск через фильтр: основа бубенцов, шуршания бумаги и хлопков. */
export function noiseVoice(
  c: BaseAudioContext,
  dest: AudioNode,
  t0: number,
  dur: number,
  o: { freq: number; q?: number; type?: BiquadFilterType; level?: number; attack?: number; sweepTo?: number },
) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const f = c.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq, t0);
  if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, t0 + dur);
  f.Q.value = o.q ?? 1;
  const g = c.createGain();
  const a = o.attack ?? 0.002;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.level ?? 1), t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(dur, a + 0.01));
  src.connect(f);
  f.connect(g);
  g.connect(dest);
  // смещение в буфере — каждый всплеск звучит чуть иначе
  src.start(t0, Math.random() * 1.2, dur + 0.05);
}

/** Один «встрях» бубенцов: три узкие полосы шума на высоких частотах — металлическое позвякивание. */
export function sleighHit(c: BaseAudioContext, dest: AudioNode, t0: number, level = 1) {
  noiseVoice(c, dest, t0, 0.11, { freq: 5200, q: 9, level: level * 0.9 });
  noiseVoice(c, dest, t0 + 0.008, 0.09, { freq: 7400, q: 10, level: level * 0.7 });
  noiseVoice(c, dest, t0 + 0.016, 0.07, { freq: 9800, q: 8, level: level * 0.5 });
  noiseVoice(c, dest, t0, 0.05, { freq: 6000, q: 0.8, type: 'highpass', level: level * 0.25 });
}

/** Панорама, если браузер её умеет (StereoPanner нет в старом Safari) — иначе узел-заглушка. */
export function panner(c: BaseAudioContext, dest: AudioNode, pan = 0): { node: AudioNode; pan: AudioParam | null } {
  try {
    if (typeof c.createStereoPanner === 'function') {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(dest);
      return { node: p, pan: p.pan };
    }
  } catch {
    /* нет панорамы — звук по центру */
  }
  const g = c.createGain();
  g.connect(dest);
  return { node: g, pan: null };
}

/* ---------- живой контекст ---------- */

let ctx: AudioContext | null = null;
let graph: Graph | null = null;

/** Контекст и шины; создаются лениво. Возвращает null вне браузера или без Web Audio. */
export function liveAudio(): { c: AudioContext; g: Graph } | null {
  try {
    if (!ctx) {
      if (typeof window === 'undefined') return null;
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC({ latencyHint: 'interactive' });
      graph = buildGraph(ctx);
    }
    // iOS и Telegram держат контекст в suspended до жеста пользователя
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    return graph ? { c: ctx, g: graph } : null;
  } catch {
    return null;
  }
}

/** Беззвучный WAV (data-URI): проигрывание через <audio> переводит аудиосессию iOS в «воспроизведение». */
export function silentWav(samples = 400, rate = 8000): string {
  const bytes = new Uint8Array(44 + samples * 2);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // моно
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples * 2, true);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return 'data:audio/wav;base64,' + btoa(bin);
}

let sessionDone = false;
let silentEl: HTMLAudioElement | null = null;
/** iPhone: при беззвучном переключателе Web Audio молчит, пока аудиосессия — ambient. */
function iosPlaybackSession() {
  if (sessionDone || !explicitConsent()) return;
  sessionDone = true;
  try {
    const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (s && 'type' in s) s.type = 'playback';
  } catch {
    /* старый браузер */
  }
  try {
    silentEl ??= new Audio(silentWav());
    silentEl.setAttribute('playsinline', '');
    silentEl.setAttribute('x-webkit-airplay', 'deny');
    silentEl.preload = 'auto';
    void silentEl.play().catch(() => {
      sessionDone = false; // не вышло вне жеста — попробуем на следующем касании
    });
  } catch {
    /* нет <audio> */
  }
}

let warmed = false;
/** Разбудить звук на жесте: создать/возобновить контекст, «разогреть» его пустым буфером (старые iOS), включить playback-сессию. */
export function unlockAudio() {
  if (!isSoundOn()) return;
  const a = liveAudio();
  if (!a) return;
  try {
    if (!warmed) {
      warmed = true;
      const b = a.c.createBufferSource();
      b.buffer = a.c.createBuffer(1, 1, a.c.sampleRate);
      b.connect(a.c.destination);
      b.start(0);
    }
  } catch {
    /* разогрев не обязателен */
  }
  iosPlaybackSession();
}

let unlockInstalled = false;
/** Слушать жесты всего приложения: каждый жест будит контекст, если браузер его усыпил. */
export function installAudioUnlock() {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const on = () => unlockAudio();
  for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, on, { capture: true, passive: true });
}

/**
 * Человек уже касался страницы. До первого жеста контекст создаётся «suspended»: ноты, поставленные в него
 * (например, фанфара раскрытия при reduced-motion — она играет сразу при загрузке), копились и звучали
 * на первом случайном касании, а Chrome сыпал сотни предупреждений в консоль. Нет API — считаем, что касался.
 */
export function hadUserGesture(): boolean {
  try {
    const ua = (navigator as unknown as { userActivation?: { hasBeenActive: boolean } }).userActivation;
    return !ua || ua.hasBeenActive;
  } catch {
    return true;
  }
}

/** Эффект можно играть: звуки включены, вкладка видна и человек уже касался страницы. */
export function canPlaySfx(): boolean {
  try {
    return isSoundOn() && !document.hidden && hadUserGesture();
  } catch {
    return false;
  }
}

let target: { c: BaseAudioContext; dest: AudioNode; at: number } | null = null;
/** Направить эффекты в другой контекст (OfflineAudioContext) — для проверки сигнала: не тишина и без клиппинга. */
export function renderSfxInto(c: BaseAudioContext, dest: AudioNode, at: number, fn: () => void) {
  target = { c, dest, at };
  try {
    fn();
  } finally {
    target = null;
  }
}

/** Выполнить эффект на шине SFX: fn получает контекст, вход шины и «сейчас». */
export function sfxRun(fn: (c: BaseAudioContext, dest: AudioNode, now: number) => void) {
  if (target) return fn(target.c, target.dest, target.at);
  if (!canPlaySfx()) return;
  try {
    const a = liveAudio();
    if (!a) return;
    fn(a.c, a.g.sfx, a.c.currentTime + 0.01);
  } catch {
    /* звук — украшение */
  }
}

/* ---------- базовые эффекты (историческое API) ---------- */

/** Одна нота колокольчика: i-я ступень пентатоники по кругу. */
export function chime(i = 0) {
  sfxRun((c, d, t) => bellVoice(c, d, midiFreq(chimeMidi(i)), t, 1.2, 0.8));
}

/** Фраза «Jingle Bells» колокольчиками в контексте c — общая для живого звука и офлайн-проверки. */
export function jinglePhrase(c: BaseAudioContext, dest: AudioNode, t0: number, level = 0.55) {
  for (const [m, beat] of JINGLE) bellVoice(c, dest, midiFreq(m + 12), t0 + beat * JINGLE_BEAT, 0.9, level);
}

/** Первая фраза «Jingle Bells» колокольчиками — финал раскрытия. */
export function jingle() {
  sfxRun((c, d, t) => jinglePhrase(c, d, t));
}

/** Низкий удар курантов: печать на жеребьёвке. */
export function strike() {
  sfxRun((c, d, t) => {
    bellVoice(c, d, midiFreq(55), t, 2.2, 1);
    bellVoice(c, d, midiFreq(67), t + 0.01, 1.4, 0.35);
  });
}
