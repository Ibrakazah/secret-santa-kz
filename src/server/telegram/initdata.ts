import { createHmac, timingSafeEqual } from 'node:crypto';
import { clipText } from '../../shared/text.js';

/** Окно свежести initData: не старше часа и не из будущего более чем на минуту. */
export const INITDATA_MAX_AGE_SEC = 3600;
export const INITDATA_MAX_FUTURE_SEC = 60;

export type TgInitUser = { id: number; firstName: string; isBot: boolean; languageCode: string };
export type InitDataResult = { ok: true; user: TgInitUser; authDate: number } | { ok: false; reason: string };

/**
 * Проверка подписи Telegram WebApp initData по официальной схеме:
 *   data_check_string = пары key=value (кроме hash), отсортированные по ключу, через \n
 *   secret_key        = HMAC_SHA256(key="WebAppData", msg=bot_token)
 *   hash              = hex(HMAC_SHA256(key=secret_key, msg=data_check_string))
 * Возвращает только id и first_name: username и фото в приложение не попадают (анонимность).
 * Причину отказа наружу не показываем (reason — для тестов), initData не логируем.
 */
export function verifyInitData(initData: string, botToken: string, nowMs: number): InitDataResult {
  const bad = (reason: string): InitDataResult => ({ ok: false, reason });
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return bad('hash');
  params.delete('hash');
  const checkString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const want = createHmac('sha256', secret).update(checkString).digest();
  const got = Buffer.from(hash, 'hex');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return bad('signature');

  const authDate = Number(params.get('auth_date'));
  if (!Number.isInteger(authDate) || authDate <= 0) return bad('auth_date');
  const nowSec = Math.floor(nowMs / 1000);
  if (nowSec - authDate > INITDATA_MAX_AGE_SEC || authDate - nowSec > INITDATA_MAX_FUTURE_SEC) return bad('expired');

  let u: { id?: unknown; first_name?: unknown; is_bot?: unknown; language_code?: unknown } | null;
  try {
    u = JSON.parse(params.get('user') ?? '');
  } catch {
    return bad('user');
  }
  const id = u?.id;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return bad('user.id');
  return { ok: true, authDate, user: { id, firstName: typeof u?.first_name === 'string' ? u.first_name : '', isBot: u?.is_bot === true, languageCode: typeof u?.language_code === 'string' ? u.language_code.slice(0, 10) : '' } };
}

/** Имя для аккаунта из first_name: без @, без управляющих символов, до 40 знаков. */
export function displayName(firstName: string) {
  const s = firstName.replace(/[\p{C}@]/gu, '').replace(/\s+/g, ' ').trim();
  const t = clipText(s, 40).trim();
  return t || 'Участник';
}
