// Числовые лимиты и имена параметров без zod: их импортирует клиент, а shared/api.ts тянет за собой zod.
/** Не больше стольких ботов на группу. */
export const BOTS_MAX = 6;
export const ASBOT_PARAM = 'asBot';
/** Больше строк в одной группе не импортируем: жеребьёвка и экраны рассчитаны на сотни, не тысячи. */
export const INVITES_MAX = 500;
export const CATALOG_MAX_IMPORT = 50;
/** Эльф-разведчик (ADR-41): столько раз Санта может отправить эльфа к своему получателю. */
export const ELF_MAX = 3;
export const ELF_TOPIC_MAX = 140;
