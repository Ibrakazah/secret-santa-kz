// Жеребьёвка как поиск совершенного паросочетания в двудольном графе «даритель → получатель».
// Рёбра запрещены для себя и для исключений (исключения симметричны).
// Чистый модуль: без БД, без времени, rng передаётся снаружи.

export type DrawInput = {
  participants: string[];
  exclusions: [string, string][];
  rng: () => number; // [0, 1)
};

export type DrawResult =
  | { ok: true; pairs: { giver: string; receiver: string }[]; warning?: 'small_group' }
  | { ok: false; reason: 'too_few' | 'impossible'; blockers: string[] };

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function exclusionKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function draw({ participants, exclusions, rng }: DrawInput): DrawResult {
  const people = Array.from(new Set(participants));
  const n = people.length;
  if (n < 3) return { ok: false, reason: 'too_few', blockers: [] };

  const banned = new Set(exclusions.map(([a, b]) => exclusionKey(a, b)));
  const idx = new Map(people.map((p, i) => [p, i]));

  // Список смежности по индексам, перемешанный.
  const adj: number[][] = people.map((g) =>
    shuffle(
      people.filter((r) => r !== g && !banned.has(exclusionKey(g, r))).map((r) => idx.get(r)!),
      rng,
    ),
  );

  const matchR: number[] = new Array(n).fill(-1); // получатель → даритель
  const order = shuffle(people.map((_, i) => i), rng);

  for (const g of order) {
    const visitedR = new Array<boolean>(n).fill(false);
    const tryKuhn = (u: number): boolean => {
      for (const r of adj[u]) {
        if (visitedR[r]) continue;
        visitedR[r] = true;
        if (matchR[r] === -1 || tryKuhn(matchR[r])) {
          matchR[r] = u;
          return true;
        }
      }
      return false;
    };
    if (!tryKuhn(g)) {
      // Нарушение условия Холла: S = g + дарители, достижимые по чередующимся путям.
      // Все соседи S заняты дарителями из S\{g}, значит |N(S)| = |S| - 1 < |S|.
      const S = new Set<number>([g]);
      visitedR.forEach((v, r) => {
        if (v && matchR[r] !== -1) S.add(matchR[r]);
      });
      return { ok: false, reason: 'impossible', blockers: [...S].map((i) => people[i]) };
    }
  }

  const pairs = matchR.map((g, r) => ({ giver: people[g], receiver: people[r] }));
  return n === 3 ? { ok: true, pairs, warning: 'small_group' } : { ok: true, pairs };
}

/** Проверка корректности результата — используется в тестах и как защита перед записью в БД. */
export function validatePairs(
  participants: string[],
  exclusions: [string, string][],
  pairs: { giver: string; receiver: string }[],
): string | null {
  const set = new Set(participants);
  if (pairs.length !== set.size) return 'count';
  const givers = new Set(pairs.map((p) => p.giver));
  const receivers = new Set(pairs.map((p) => p.receiver));
  if (givers.size !== set.size || receivers.size !== set.size) return 'not_bijection';
  const banned = new Set(exclusions.map(([a, b]) => exclusionKey(a, b)));
  for (const p of pairs) {
    if (!set.has(p.giver) || !set.has(p.receiver)) return 'unknown_member';
    if (p.giver === p.receiver) return 'self';
    if (banned.has(exclusionKey(p.giver, p.receiver))) return 'excluded';
  }
  return null;
}

/** Криптостойкий rng для продакшена. */
export function cryptoRng(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 2 ** 32;
}
