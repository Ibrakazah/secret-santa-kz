// Звуки (src/web/lib/sound.ts, sfx.ts): настройка, эффекты, тишина при выключенном звуке и в скрытой вкладке,
// аудиосессия iPhone только по явному включению. Тесты в node: Web Audio подменяем счётчиком узлов.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
}

/** Поддельный AudioContext: считает созданные узлы, время двигаем руками. */
class FakeParam {
  value = 0;
  setValueAtTime() { return this; }
  exponentialRampToValueAtTime() { return this; }
  linearRampToValueAtTime() { return this; }
  cancelScheduledValues() { return this; }
}
const counts = { ctx: 0, osc: 0, noise: 0, started: [] as number[] };
class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  Q = new FakeParam();
  pan = new FakeParam();
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  type = '';
  buffer: unknown = null;
  connect() {}
  disconnect() {}
  start(t = 0) { counts.started.push(t); }
  stop() {}
}
class FakeCtx {
  static now = 0;
  state = 'running';
  sampleRate = 8000;
  destination = new FakeNode();
  constructor() { counts.ctx++; }
  get currentTime() { return FakeCtx.now; }
  resume() { return Promise.resolve(); }
  createGain() { return new FakeNode(); }
  createOscillator() { counts.osc++; return new FakeNode(); }
  createBiquadFilter() { return new FakeNode(); }
  createDynamicsCompressor() { return new FakeNode(); }
  createConvolver() { return new FakeNode(); }
  createStereoPanner() { return new FakeNode(); }
  createBufferSource() { counts.noise++; return new FakeNode(); }
  createBuffer(_ch: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
}

let store: Storage;
beforeEach(() => {
  vi.resetModules();
  store = memStorage();
  counts.ctx = counts.osc = counts.noise = 0;
  counts.started = [];
  FakeCtx.now = 0;
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  vi.stubGlobal('localStorage', store);
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('window', {
    AudioContext: FakeCtx,
    addEventListener: (n: string, f: (e: unknown) => void) => (listeners[n] ??= []).push(f),
    removeEventListener() {},
    dispatchEvent: (e: { type: string }) => (listeners[e.type] ?? []).forEach((f) => f(e)),
  });
  vi.stubGlobal('CustomEvent', class { constructor(public type: string) {} });
  vi.stubGlobal('Audio', class { setAttribute() {} play() { return Promise.resolve(); } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('настройки звука', () => {
  it('звуки включены по умолчанию и выключаются', async () => {
    const s = await import('../src/web/lib/sound');
    expect(s.isSoundOn()).toBe(true);
    s.setSoundOn(false);
    expect(store.getItem(s.SOUND_KEY)).toBe('0');
    expect(s.isSoundOn()).toBe(false);
  });

  it('iPhone: playback-сессия только после явного включения переключателем', async () => {
    const nav: { audioSession: { type: string } } = { audioSession: { type: 'auto' } };
    vi.stubGlobal('navigator', nav);
    const s = await import('../src/web/lib/sound');
    s.unlockAudio(); // по умолчанию — не трогаем: playback глушил бы чужую музыку и игнорировал беззвучный режим
    expect(nav.audioSession.type).toBe('auto');
    expect(counts.ctx).toBe(1);
    s.setSoundOn(true); // явное включение
    expect(nav.audioSession.type).toBe('playback');
  });

  it('беззвучный WAV для iOS — корректный RIFF/WAVE data-URI', async () => {
    const { silentWav } = await import('../src/web/lib/sound');
    const uri = silentWav(10);
    expect(uri.startsWith('data:audio/wav;base64,')).toBe(true);
    const raw = atob(uri.split(',')[1]);
    expect(raw.slice(0, 4)).toBe('RIFF');
    expect(raw.slice(8, 12)).toBe('WAVE');
    expect(raw.length).toBe(44 + 20);
  });
});

describe('эффекты', () => {
  it('при выключенных звуках ни один эффект не создаёт AudioContext и узлы', async () => {
    store.setItem('santa:sound', '0');
    const s = await import('../src/web/lib/sound');
    const fx = await import('../src/web/lib/sfx');
    s.chime(1);
    s.jingle();
    s.strike();
    fx.tap();
    fx.shuffle();
    fx.shakeGlobe();
    fx.recipientFanfare();
    fx.chatSend();
    fx.chatReceive();
    fx.giftBought();
    fx.revealFanfare();
    fx.firework(0.5);
    fx.sleighFlyby();
    expect(counts.ctx).toBe(0);
    expect(counts.osc + counts.noise).toBe(0);
  });

  it('при включённых звуках каждый эффект строит граф и ставит ноты', async () => {
    const fx = await import('../src/web/lib/sfx');
    const all = [fx.tap, fx.shuffle, fx.shakeGlobe, fx.recipientFanfare, fx.chatSend, fx.chatReceive, fx.giftBought, fx.revealFanfare, () => fx.firework(-1), fx.sleighFlyby];
    for (const f of all) {
      const before = counts.osc + counts.noise;
      f();
      expect(counts.osc + counts.noise, f.name).toBeGreaterThan(before);
    }
    expect(counts.ctx).toBe(1); // один общий контекст на всё приложение
  });

  it('в скрытой вкладке эффекты молчат', async () => {
    vi.stubGlobal('document', { hidden: true, addEventListener() {}, removeEventListener() {} });
    const fx = await import('../src/web/lib/sfx');
    fx.giftBought();
    expect(counts.osc + counts.noise).toBe(0);
  });

  it('до первого жеста эффекты молчат и не создают контекст (иначе ноты копились и звучали на первом касании)', async () => {
    const nav = { userActivation: { hasBeenActive: false } };
    vi.stubGlobal('navigator', nav);
    const fx = await import('../src/web/lib/sfx');
    fx.revealFanfare();
    expect(counts.ctx).toBe(0);
    expect(counts.osc + counts.noise).toBe(0);
    nav.userActivation.hasBeenActive = true;
    fx.giftBought();
    expect(counts.osc + counts.noise).toBeGreaterThan(0);
  });

  it('выключение звука глушит уже поставленные ноты: старая шина отключается', async () => {
    const s = await import('../src/web/lib/sound');
    const a = s.liveAudio()!;
    const old = a.g.sfx;
    const spy = vi.spyOn(old, 'disconnect');
    s.setSoundOn(false);
    expect(spy).toHaveBeenCalled();
    s.setSoundOn(true);
    expect(s.liveAudio()!.g.sfx).not.toBe(old);
  });

  it('троттлинг: двойной тап не сливается в кашу', async () => {
    const { throttled } = await import('../src/web/lib/sfx');
    expect(throttled('k', 100, 1000)).toBe(false);
    expect(throttled('k', 100, 1050)).toBe(true);
    expect(throttled('k', 100, 1101)).toBe(false);
  });
});
