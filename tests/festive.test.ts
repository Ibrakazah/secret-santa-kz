import { describe, expect, it } from 'vitest';
import { clearUnwrapped, isUnwrapped, markUnwrapped, unwrapKey, UNWRAP_PREFIX } from '../src/web/lib/unwrap';
import { BELL_PARTIALS, chime, chimeMidi, isSoundOn, jingle, JINGLE, midiFreq, PENTA, setSoundOn, SOUND_KEY, strike } from '../src/web/lib/sound';

/** Storage в памяти: тесты идут в node, без DOM. */
function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    dump: () => Object.fromEntries(m),
  } as Storage;
}

describe('распаковка получателя: отметка на устройстве', () => {
  it('в ключе только id группы — ни имени, ни аватара получателя', () => {
    const s = memStorage();
    clearUnwrapped(s);
    markUnwrapped('grp-1', s);
    const entries = Object.entries((s as unknown as { dump: () => Record<string, string> }).dump());
    expect(entries).toEqual([[unwrapKey('grp-1'), '1']]);
    expect(unwrapKey('grp-1')).toBe(`${UNWRAP_PREFIX}grp-1`);
  });

  it('коробка показывается один раз на группу', () => {
    const s = memStorage();
    clearUnwrapped(s);
    expect(isUnwrapped('g-a', s)).toBe(false);
    markUnwrapped('g-a', s);
    expect(isUnwrapped('g-a', s)).toBe(true);
    expect(isUnwrapped('g-b', s)).toBe(false);
  });

  it('«показать снова» снимает только свои отметки', () => {
    const s = memStorage();
    clearUnwrapped(s);
    markUnwrapped('g1', s);
    markUnwrapped('g2', s);
    s.setItem('santa-draft:g1:recipient', 'черновик');
    expect(clearUnwrapped(s)).toBe(2);
    expect(isUnwrapped('g1', s)).toBe(false);
    expect(s.getItem('santa-draft:g1:recipient')).toBe('черновик');
  });

  it('сломанное хранилище не роняет экран', () => {
    const bad = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
      removeItem: () => {},
    };
    clearUnwrapped(memStorage());
    expect(() => markUnwrapped('gx', bad)).not.toThrow();
    // после markUnwrapped вкладка помнит распаковку даже без хранилища
    expect(isUnwrapped('gx', bad)).toBe(true);
  });
});

describe('колокольчики', () => {
  it('звуки по умолчанию включены (до жеста всё равно тишина) и переключаются', () => {
    const s = memStorage();
    expect(isSoundOn(s)).toBe(true);
    setSoundOn(false, s);
    expect(s.getItem(SOUND_KEY)).toBe('0');
    expect(isSoundOn(s)).toBe(false);
    setSoundOn(true, s);
    expect(s.getItem(SOUND_KEY)).toBe('1');
    expect(isSoundOn(s)).toBe(true);
    setSoundOn(false, s);
    expect(isSoundOn(s)).toBe(false);
  });

  it('пентатоника идёт по кругу и не ломается на отрицательных и дробных номерах', () => {
    expect(PENTA.map((_, i) => chimeMidi(i))).toEqual(PENTA);
    expect(chimeMidi(6)).toBe(PENTA[0]);
    expect(chimeMidi(-1)).toBe(PENTA[5]);
    expect(chimeMidi(2.7)).toBe(PENTA[2]);
  });

  it('частоты нот: A4 = 440, C5 ≈ 523 Гц', () => {
    expect(midiFreq(69)).toBeCloseTo(440, 5);
    expect(midiFreq(72)).toBeCloseTo(523.25, 1);
  });

  it('спектр колокола: основной тон громче обертонов ×2,76 и ×5,4', () => {
    expect(BELL_PARTIALS.map((p) => p.ratio)).toEqual([1, 2.76, 5.4]);
    for (let i = 1; i < BELL_PARTIALS.length; i++) expect(BELL_PARTIALS[i].gain).toBeLessThan(BELL_PARTIALS[i - 1].gain);
  });

  it('«Jingle Bells»: E E E, E E E, E G C D E — ноты по возрастанию времени', () => {
    const E = 76, G = 79, C = 72, D = 74;
    expect(JINGLE.map(([m]) => m)).toEqual([E, E, E, E, E, E, E, G, C, D, E]);
    const t = JINGLE.map(([, b]) => b);
    expect([...t].sort((a, b) => a - b)).toEqual(t);
  });

  it('без браузера и Web Audio вызовы звука — тихий no-op', () => {
    expect(() => {
      chime(3);
      jingle();
      strike();
    }).not.toThrow();
  });
});
