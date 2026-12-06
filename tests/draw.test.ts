import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { draw, validatePairs, exclusionKey, minChoices } from '../src/server/draw/algorithm';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `u${String(i).padStart(2, '0')}`);

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 2 ** 32;
  };
}

/** Полный перебор: существует ли допустимая перестановка. */
function bruteForcePossible(people: string[], exclusions: [string, string][]): boolean {
  const banned = new Set(exclusions.map(([a, b]) => exclusionKey(a, b)));
  const n = people.length;
  const used = new Array(n).fill(false);
  const rec = (i: number): boolean => {
    if (i === n) return true;
    for (let j = 0; j < n; j++) {
      if (used[j] || j === i || banned.has(exclusionKey(people[i], people[j]))) continue;
      used[j] = true;
      if (rec(i + 1)) return true;
      used[j] = false;
    }
    return false;
  };
  return rec(0);
}

/** Все допустимые перестановки (perm[i] — индекс получателя i). */
function allDraws(people: string[], exclusions: [string, string][]): number[][] {
  const banned = new Set(exclusions.map(([a, b]) => exclusionKey(a, b)));
  const n = people.length;
  const used = new Array(n).fill(false);
  const cur: number[] = [];
  const out: number[][] = [];
  const rec = (i: number) => {
    if (i === n) return void out.push(cur.slice());
    for (let j = 0; j < n; j++) {
      if (used[j] || j === i || banned.has(exclusionKey(people[i], people[j]))) continue;
      used[j] = true;
      cur.push(j);
      rec(i + 1);
      cur.pop();
      used[j] = false;
    }
  };
  rec(0);
  return out;
}

/** Эталон вердикта перебором: возможно, у каждого ≥ minChoices вариантов, организатор (индекс 0) по своему получателю не узнаёт ВСЕ пары (частичная подсказка — только предупреждение). */
function bruteVerdict(people: string[], exclusions: [string, string][], withOrganizer: boolean): boolean {
  const n = people.length;
  const all = allDraws(people, exclusions);
  if (!all.length) return false;
  if (n <= 3) return true;
  for (let g = 0; g < n; g++) if (new Set(all.map((p) => p[g])).size < minChoices(n)) return false;
  if (withOrganizer) {
    for (const r of new Set(all.map((p) => p[0]))) if (all.filter((p) => p[0] === r).length === 1) return false;
  }
  return true;
}

const instance = (maxN: number) =>
  fc.integer({ min: 3, max: maxN }).chain((n) =>
    fc.record({
      n: fc.constant(n),
      exclusions: fc.array(
        fc.tuple(fc.integer({ min: 0, max: n - 1 }), fc.integer({ min: 0, max: n - 1 })).filter(([a, b]) => a !== b),
        { maxLength: Math.floor((n * (n - 1)) / 2 * 0.6) },
      ),
      seed: fc.integer(),
    }),
  );

describe('жеребьёвка: базовые случаи', () => {
  it('меньше трёх участников — too_few', () => {
    expect(draw({ participants: ids(2), exclusions: [], rng: Math.random })).toMatchObject({ ok: false, reason: 'too_few' });
    expect(draw({ participants: [], exclusions: [], rng: Math.random })).toMatchObject({ ok: false, reason: 'too_few' });
  });

  it('три участника — валидно и с предупреждением small_group', () => {
    const r = draw({ participants: ids(3), exclusions: [], rng: seeded(1) });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warning).toBe('small_group');
      expect(validatePairs(ids(3), [], r.pairs)).toBeNull();
    }
  });

  it('три участника с одним исключением — невозможно (каждому остаётся один кандидат, цикл не сходится)', () => {
    const p = ids(3);
    const r = draw({ participants: p, exclusions: [[p[0], p[1]]], rng: seeded(2) });
    expect(r.ok).toBe(false);
    expect(bruteForcePossible(p, [[p[0], p[1]]])).toBe(false);
  });

  it('человек исключён со всеми — blockers содержит его', () => {
    const p = ids(5);
    const ex: [string, string][] = p.slice(1).map((q) => [p[0], q]);
    const r = draw({ participants: p, exclusions: ex, rng: seeded(3) });
    expect(r).toMatchObject({ ok: false, reason: 'impossible' });
    if (!r.ok) expect(r.blockers).toContain(p[0]);
  });

  it('«семья» из n-1 человек — невозможно, blockers — члены семьи', () => {
    const p = ids(5);
    const family = p.slice(0, 4);
    const ex: [string, string][] = [];
    for (let i = 0; i < family.length; i++) for (let j = i + 1; j < family.length; j++) ex.push([family[i], family[j]]);
    const r = draw({ participants: p, exclusions: ex, rng: seeded(4) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.blockers.every((b) => family.includes(b))).toBe(true);
  });

  it('семейная пара в группе из 6 — возможно', () => {
    const p = ids(6);
    const r = draw({ participants: p, exclusions: [[p[0], p[1]], [p[2], p[3]]], rng: seeded(5) });
    expect(r.ok).toBe(true);
    if (r.ok) expect(validatePairs(p, [[p[0], p[1]], [p[2], p[3]]], r.pairs)).toBeNull();
  });

  it('дубликаты в списке участников схлопываются', () => {
    const r = draw({ participants: ['a', 'b', 'c', 'a'], exclusions: [], rng: seeded(6) });
    expect(r.ok && r.pairs.length).toBe(3);
  });

  it('распределение не вырождено: за 600 прогонов каждый получатель встречается у дарителя', () => {
    const p = ids(4);
    const seen = new Map<string, Set<string>>();
    const rng = seeded(7);
    for (let i = 0; i < 600; i++) {
      const r = draw({ participants: p, exclusions: [], rng });
      if (!r.ok) throw new Error('unexpected');
      for (const { giver, receiver } of r.pairs) {
        if (!seen.has(giver)) seen.set(giver, new Set());
        seen.get(giver)!.add(receiver);
      }
    }
    for (const g of p) expect(seen.get(g)!.size).toBe(3);
  });
});

describe('жеребьёвка: свойства (fast-check)', () => {
  it('5000 случайных групп n=3…30: если ok — биекция, без самодарения, исключения соблюдены; если нет — blockers нарушают условие Холла', () => {
    fc.assert(
      fc.property(instance(30), ({ n, exclusions, seed }) => {
        const p = ids(n);
        const ex = exclusions.map(([a, b]) => [p[a], p[b]] as [string, string]);
        const r = draw({ participants: p, exclusions: ex, rng: seeded(seed) });
        if (r.ok) return validatePairs(p, ex, r.pairs) === null;
        if (r.reason === 'too_constrained') return r.blockers.length > 0;
        if (r.reason !== 'impossible') return false;
        // Холл: у множества blockers меньше допустимых получателей, чем самих blockers
        const banned = new Set(ex.map(([a, b]) => exclusionKey(a, b)));
        const neighbours = new Set<string>();
        for (const g of r.blockers) for (const q of p) if (q !== g && !banned.has(exclusionKey(g, q))) neighbours.add(q);
        return neighbours.size < r.blockers.length;
      }),
      { numRuns: 5000 },
    );
  });

  it('n ≤ 8: вердикт «возможно/невозможно» совпадает с полным перебором', () => {
    fc.assert(
      fc.property(instance(8), ({ n, exclusions, seed }) => {
        const p = ids(n);
        const ex = exclusions.map(([a, b]) => [p[a], p[b]] as [string, string]);
        const r = draw({ participants: p, exclusions: ex, rng: seeded(seed) });
        // «невозможна» — ровно когда перебор не нашёл ни одной жеребьёвки
        if (!r.ok && r.reason === 'impossible' && bruteForcePossible(p, ex)) return false;
        return r.ok === bruteVerdict(p, ex, false);
      }),
      { numRuns: 3000 },
    );
  });

  it('n ≤ 7, с организатором: отказ ровно тогда, когда по исключениям и своему получателю он узнал бы все пары', () => {
    fc.assert(
      fc.property(instance(7), ({ n, exclusions, seed }) => {
        const p = ids(n);
        const ex = exclusions.map(([a, b]) => [p[a], p[b]] as [string, string]);
        const r = draw({ participants: p, exclusions: ex, rng: seeded(seed), organizer: p[0] });
        return r.ok === bruteVerdict(p, ex, true);
      }),
      { numRuns: 3000 },
    );
  });
});

/** Эталон подсказки перебором: при каком-то получателе организатора (индекс 0) у кого-то из остальных ровно один вариант. */
function bruteHint(people: string[], exclusions: [string, string][]): boolean {
  const n = people.length;
  const all = allDraws(people, exclusions);
  for (const r of new Set(all.map((p) => p[0]))) {
    const fixed = all.filter((p) => p[0] === r);
    for (let g = 1; g < n; g++) if (new Set(fixed.map((p) => p[g])).size <= 1) return true;
  }
  return false;
}

describe('жеребьёвка: подсказка организатору и большие группы', () => {
  it('n ≤ 8, с организатором: organizer_hint ровно тогда, когда перебор находит однозначную чужую пару', () => {
    fc.assert(
      fc.property(instance(8), ({ n, exclusions, seed }) => {
        const p = ids(n);
        const ex = exclusions.map(([a, b]) => [p[a], p[b]] as [string, string]);
        const r = draw({ participants: p, exclusions: ex, rng: seeded(seed), organizer: p[0] });
        if (!r.ok || n === 3) return true;
        return (r.warning === 'organizer_hint') === bruteHint(p, ex);
      }),
      { numRuns: 3000 },
    );
  });

  it('n = 9–10, мало исключений (оценка без перебора): подсказка совпадает с перебором', () => {
    // здесь чаще срабатывает оценка без перебора — сверяем её с полным разбором на группах, где перебор ещё посилен
    fc.assert(
      fc.property(
        fc.integer({ min: 9, max: 10 }).chain((n) =>
          fc.record({
            n: fc.constant(n),
            exclusions: fc.array(fc.tuple(fc.integer({ min: 0, max: n - 1 }), fc.integer({ min: 0, max: n - 1 })).filter(([a, b]) => a !== b), { maxLength: 2 * n }),
            seed: fc.integer(),
          }),
        ),
        ({ n, exclusions, seed }) => {
          const p = ids(n);
          const ex = exclusions.map(([a, b]) => [p[a], p[b]] as [string, string]);
          const r = draw({ participants: p, exclusions: ex, rng: seeded(seed), organizer: p[0] });
          if (!r.ok) return true;
          return (r.warning === 'organizer_hint') === bruteHint(p, ex);
        },
      ),
      { numRuns: 60 },
    );
  });

  const big = (n: number) => {
    const p = Array.from({ length: n }, (_, i) => `m${String(i).padStart(4, '0')}`);
    const ex: [string, string][] = [];
    for (let i = 2; i + 1 < n && ex.length < 250; i += 2) ex.push([p[i], p[i + 1]]); // семейные пары
    for (let i = 4; ex.length < 500; i++) ex.push([p[1], p[i]]); // и один, исключённый почти со всеми
    return { p, ex };
  };

  it('500 и 1000 участников с организатором и 500 исключениями — быстро и корректно', () => {
    for (const [n, budget] of [[500, 300], [1000, 1000]] as const) {
      const { p, ex } = big(n);
      const t = performance.now();
      const r = draw({ participants: p, exclusions: ex, rng: seeded(n), organizer: p[0] });
      const ms = performance.now() - t;
      expect(r.ok).toBe(true);
      if (r.ok) expect(validatePairs(p, ex, r.pairs)).toBeNull();
      expect(ms).toBeLessThan(budget);
    }
  });

  it('в большой группе человек с двумя вариантами по-прежнему даёт organizer_hint', () => {
    const n = 300;
    const p = Array.from({ length: n }, (_, i) => `m${String(i).padStart(4, '0')}`);
    // у m0001 остаются только m0000 (организатор) и m0002: получив m0002, организатор знает, что m0001 дарит ему
    const ex: [string, string][] = [];
    for (let i = 3; i < n; i++) ex.push([p[1], p[i]]);
    const r = draw({ participants: p, exclusions: ex, rng: seeded(9), organizer: p[0] });
    expect(r).toMatchObject({ ok: true, warning: 'organizer_hint' });
  });
});
