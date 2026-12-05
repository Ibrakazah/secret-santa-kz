// Числовые лимиты и имена параметров без zod: их импортирует клиент, а shared/api.ts тянет за собой zod.
/** Не больше стольких ботов на группу. */
export const BOTS_MAX = 6;
export const ASBOT_PARAM = 'asBot';
/** Больше строк в одной группе не импортируем: жеребьёвка и экраны рассчитаны на сотни, не тысячи. */
export const INVITES_MAX = 500;
export const CATALOG_MAX_IMPORT = 50;
