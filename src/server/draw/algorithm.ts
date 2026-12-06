// Жеребьёвка как поиск совершенного паросочетания в двудольном графе «даритель → получатель».
// Рёбра запрещены для себя и для исключений (исключения симметричны).
// Чистый модуль: без БД, без времени, rng передаётся снаружи.

export type DrawInput = {
  participants: string[];
  exclusions: [string, string][];
  rng: () => number; // [0, 1)
  /** Организатор: он один задаёт и видит исключения и знает своего получателя — по нему проверяем «не предопределены ли пары». */
  organizer?: string;
};

export type DrawResult =
  | { ok: true; pairs: { giver: string; receiver: string }[]; warning?: 'small_group' | 'organizer_hint' }
  | { ok: false; reason: 'too_few' | 'impossible' | 'too_constrained'; blockers: string[] };

/**
 * Сколько разных получателей должно оставаться у каждого дарителя (с учётом всех исключений, а не только его собственных).
 * Иначе организатор, который один видит и задаёт исключения, может подобрать их так, что пары предопределены,
 * и узнать их до раскрытия. n = 3 — отдельный случай (warning: 'small_group'): там вариантов меньше по определению.
 * Порог 2, а не больше: «не дарить трём своим родственникам» в группе из 6 — обычная просьба, её не запрещаем.
 */
export const minChoices = (n: number) => (n <= 3 ? 1 : 2);

/**
 * Для каждого дарителя — число получателей, с которыми существует хоть одна допустимая жеребьёвка.
 * matchR — любое совершенное паросочетание (получатель → даритель). Ребро u → r (r не текущий получатель u)
 * входит в какое-то совершенное паросочетание тогда и только тогда, когда u и даритель r лежат в одной
 * компоненте сильной связности орграфа «u → v, если u может дарить текущему получателю v» (чередующийся цикл).
 */
export function choicesPerGiver(adj: number[][], matchR: number[]): number[] {
  const comp = sccOfGivers(adj, matchR);
  return adj.map((rs, u) => rs.filter((r) => matchR[r] === u || comp[matchR[r]] === comp[u]).length);
}

/** Компоненты сильной связности орграфа дарителей «u → v, если u может дарить текущему получателю v». */
function sccOfGivers(adj: number[][], matchR: number[]): number[] {
  const n = adj.length;
  const giverOf = matchR; // получатель r сейчас у дарителя giverOf[r]
  // Тарьян итеративно: группы до сотен человек, но без риска переполнить стек.
  const index = new Array<number>(n).fill(-1);
  const low = new Array<number>(n).fill(0);
  const onStack = new Array<boolean>(n).fill(false);
  const comp = new Array<number>(n).fill(-1);
  const stack: number[] = [];
  let counter = 0;
  let comps = 0;
  const succ = (u: number) => adj[u].map((r) => giverOf[r]);
  for (let s = 0; s < n; s++) {
    if (index[s] !== -1) continue;
    const work: { u: number; next: number[]; i: number }[] = [{ u: s, next: succ(s), i: 0 }];
    index[s] = low[s] = counter++;
    stack.push(s);
    onStack[s] = true;
    while (work.length) {
      const top = work[work.length - 1];
      if (top.i < top.next.length) {
        const v = top.next[top.i++];
        if (index[v] === -1) {
          index[v] = low[v] = counter++;
          stack.push(v);
          onStack[v] = true;
          work.push({ u: v, next: succ(v), i: 0 });
        } else if (onStack[v]) low[top.u] = Math.min(low[top.u], index[v]);
        continue;
      }
      work.pop();
      if (work.length) low[work[work.length - 1].u] = Math.min(low[work[work.length - 1].u], low[top.u]);
      if (low[top.u] === index[top.u]) {
        let w: number;
        do {
          w = stack.pop()!;
          onStack[w] = false;
          comp[w] = comps;
        } while (w !== top.u);
        comps++;
      }
    }
  }
  return comp;
}

/**
 * Паросочетание, где u дарит r (ребро u → r допустимо в какой-то жеребьёвке): сдвиг по чередующемуся пути
 * от прежнего дарителя r до u. Возвращает null, если такой жеребьёвки нет.
 */
function forceEdge(adj: number[][], matchR: number[], u: number, r: number): number[] | null {
  const n = adj.length;
  if (matchR[r] === u) return matchR.slice();
  const matchG = new Array<number>(n);
  matchR.forEach((g, rr) => (matchG[g] = rr));
  const start = matchR[r];
  const prev = new Array<number>(n).fill(-2);
  prev[start] = -1;
  const queue = [start];
  for (let head = 0; head < queue.length && prev[u] === -2; ) {
    const x = queue[head++]; // без shift(): он O(n) и на сотнях людей превращает BFS в квадрат
    for (const rr of adj[x]) {
      const w = matchR[rr];
      if (rr === r || prev[w] !== -2) continue;
      prev[w] = x;
      queue.push(w);
    }
  }
  if (prev[u] === -2) return null;
  const out = matchR.slice();
  // путь start → … → u: каждый берёт получателя следующего, u берёт r
  for (let w = u; prev[w] !== -1; w = prev[w]) out[matchG[w]] = prev[w];
  out[r] = u;
  return out;
}

/**
 * Что организатор может вывести по своим исключениям и своему получателю. all — для какого-то его варианта
 * однозначны все чужие пары (это отказ: исключения подобраны так, что организатор знает всё); some — дарители,
 * чья пара однозначна хотя бы при одном его варианте (это предупреждение: в маленьких группах с «парами»
 * так бывает по самой математике, например 4 человека и одна пара-исключение; отказ там ломал бы обычный сценарий).
 */
function organizerSees(adj: number[][], matchR: number[], o: number, banned: Set<number>[]): { all: number[]; some: number[] } {
  const n = adj.length;
  const deg = adj.map((rs) => rs.length); // исключения симметричны: у получателя столько же дарителей, сколько у него получателей
  const edges = deg.reduce((a, b) => a + b, 0);
  return quietEnough(n, edges, deg) ? { all: [], some: [] } : organizerSeesExact(adj, matchR, o, banned, deg, edges);
}

/**
 * Можно ли без перебора сказать, что организатор не вычислит ни одной пары. Если чья-то пара однозначна при его
 * варианте o → r, то после o → r и ещё одного ребра i → r' совершенного паросочетания нет, и по Холлу есть
 * дарители S и получатели T без рёбер между ними, |S| + |T| ≥ n − 1. Все пары S × T — это самодарение или
 * исключения, поэтому a · (max(a, n − 1 − a) − 1) ≤ 2X, где a = min(|S|, |T|), X — число исключений.
 * У каждого из меньшей стороны вариантов не больше a + 1. Значит, если у всех вариантов больше A + 1
 * (A — наибольшее такое a) и не меньше трёх, подсказки нет. Исключений в группе не больше 500, так что
 * в больших группах A = 1–2 и проверка сводится к «нет ли человека почти без вариантов».
 */
function quietEnough(n: number, edges: number, deg: number[]): boolean {
  const twoX = n * (n - 1) - edges;
  let maxA = 0;
  for (let a = 1; a <= n; a++) if (a * (Math.max(a, n - 1 - a) - 1) <= twoX) maxA = a;
  let minDeg = Infinity;
  for (const d of deg) if (d < minDeg) minDeg = d;
  return minDeg >= Math.max(maxA + 2, 3);
}

/** Полный разбор по каждому варианту организатора: малые группы и группы, где у кого-то почти нет вариантов. */
function organizerSeesExact(
  adj: number[][], matchR: number[], o: number, banned: Set<number>[], deg: number[], edges: number,
): { all: number[]; some: number[] } {
  const n = adj.length;
  // «Все пары однозначны» = в оставшемся графе ровно одно совершенное паросочетание, а у такого графа
  // на m + m вершинах не больше m(m + 1)/2 рёбер. Если рёбер больше, отказа этот вариант не даст.
  const m = n - 1;
  const uniqueMax = (m * (m + 1)) / 2;
  // Получатели с одинаковыми исключениями взаимозаменяемы (перестановка двух таких — симметрия графа, организатор
  // на месте), поэтому вывод для них одинаков: хватает одного представителя. Отдельный ключ — для тех, кто исключён друг с другом.
  const key = (x: number, withSelf: boolean) => [...banned[x], ...(withSelf ? [x] : [])].sort((a, b) => a - b).join(',');
  const seenOpen = new Set<string>();
  const seenClosed = new Set<string>();
  const some = new Set<number>();
  let all: number[] = [];
  for (const r of adj[o]) {
    const open = key(r, false);
    const closed = key(r, true);
    if (seenOpen.has(open) || seenClosed.has(closed)) continue;
    seenOpen.add(open);
    seenClosed.add(closed);
    const allPossible = !all.length && edges - deg[o] - deg[r] + 1 <= uniqueMax;
    if (some.size && !allPossible) continue; // предупреждение уже есть, отказа этот вариант не даст
    const forced = forceEdge(adj, matchR, o, r);
    if (!forced) continue;
    const fixedAdj = adj.map((rs, i) => (i === o ? [r] : rs));
    const ch = choicesPerGiver(fixedAdj, forced);
    ch.forEach((c, i) => i !== o && c <= 1 && some.add(i));
    if (!all.length && ch.every((c, i) => i === o || c <= 1)) all = Array.from({ length: n }, (_, i) => i).filter((i) => i !== o);
  }
  return { all, some: [...some] };
}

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

export function draw({ participants, exclusions, rng, organizer }: DrawInput): DrawResult {
  const people = Array.from(new Set(participants));
  const n = people.length;
  if (n < 3) return { ok: false, reason: 'too_few', blockers: [] };

  const idx = new Map(people.map((p, i) => [p, i]));
  // Исключения по индексам: строковый ключ на каждую из n² пар заметно тормозил на тысяче участников.
  const banned = people.map(() => new Set<number>());
  for (const [a, b] of exclusions) {
    const ia = idx.get(a);
    const ib = idx.get(b);
    if (ia === undefined || ib === undefined) continue;
    banned[ia].add(ib);
    banned[ib].add(ia);
  }

  // Список смежности по индексам, перемешанный.
  const all = people.map((_, i) => i);
  const adj: number[][] = all.map((g) => shuffle(all.filter((r) => r !== g && !banned[g].has(r)), rng));

  const matchR: number[] = new Array(n).fill(-1); // получатель → даритель
  const order = shuffle(all, rng);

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

  let hint = false;
  // Хватает ли свободы выбора: иначе исключения фактически назначают пары, и организатор знает их заранее.
  if (n > 3) {
    const need = minChoices(n);
    const choices = choicesPerGiver(adj, matchR);
    const tight = people.filter((_, i) => choices[i] < need);
    if (tight.length) return { ok: false, reason: 'too_constrained', blockers: tight };
    const o = organizer === undefined ? undefined : idx.get(organizer);
    if (o !== undefined) {
      const seen = organizerSees(adj, matchR, o, banned);
      if (seen.all.length) return { ok: false, reason: 'too_constrained', blockers: seen.all.map((i) => people[i]) };
      if (seen.some.length) hint = true;
    }
  }

  const pairs = matchR.map((g, r) => ({ giver: people[g], receiver: people[r] }));
  if (n === 3) return { ok: true, pairs, warning: 'small_group' };
  return hint ? { ok: true, pairs, warning: 'organizer_hint' } : { ok: true, pairs };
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
