/** Обрезает строку до `max` UTF-16 единиц, не разрывая суррогатную пару (эмодзи) посередине. */
export function clipText(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = max;
  const c = s.charCodeAt(end - 1);
  // последняя оставленная единица — старший суррогат: его пара осталась бы за границей
  if (end > 0 && c >= 0xd800 && c <= 0xdbff) end--;
  return s.slice(0, end);
}
