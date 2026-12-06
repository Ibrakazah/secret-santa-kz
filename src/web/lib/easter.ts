// Пасхалки: чистая логика без DOM, чтобы её можно было проверить тестом.

/** Сани Санты пролетают, если сыграть на гирлянде столько нот подряд… */
export const SLEIGH_TAPS = 7;
/** …уложившись в столько миллисекунд. */
export const SLEIGH_WINDOW_MS = 5000;
/** Событие, по которому шапка запускает сани (его же можно вызвать из консоли: dispatchEvent(new Event('santa:sleigh'))). */
export const SLEIGH_EVENT = 'santa:sleigh';

/**
 * Счётчик «n касаний за окно»: возвращает true на n-м касании в пределах окна и обнуляется,
 * чтобы следующая пасхалка требовала новой серии, а не срабатывала на каждом касании после седьмого.
 */
export function makeTapCounter(n = SLEIGH_TAPS, windowMs = SLEIGH_WINDOW_MS) {
  let taps: number[] = [];
  return (now: number) => {
    taps = taps.filter((t) => now - t < windowMs);
    taps.push(now);
    if (taps.length < n) return false;
    taps = [];
    return true;
  };
}

/**
 * Число для «прокрутки» счётчика к цели: ease-out по прогрессу 0…1, целое, не дальше цели.
 * Строку вида «3/5» анимируем по частям — знаменатель сразу, числитель растёт.
 */
export function countStep(target: number, progress: number) {
  const p = Math.min(1, Math.max(0, progress));
  return Math.round(target * (1 - Math.pow(1 - p, 3)));
}

/** Слова-пароли для саней с клавиатуры (последние набранные буквы, регистр не важен). */
export const SECRET_WORDS = ['santa', 'санта', 'хохохо', 'hohoho'];
export const matchesSecret = (typed: string) => SECRET_WORDS.some((w) => typed.endsWith(w));

/** Что можно «докрутить» на проекторе: только «12» или «3/5». «3 + 2», «12:30», «3.5» — нет, иначе на экране мелькают неверные числа («0 + 2»). */
export function countable(text: string): { n: number; rest: string } | null {
  const m = text.match(/^(\d+)(\/\d+)?$/);
  return m ? { n: Number(m[1]), rest: m[2] ?? '' } : null;
}
