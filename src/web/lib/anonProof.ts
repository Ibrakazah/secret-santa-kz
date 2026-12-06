/** Плашка «Что видит организатор»: ссылка на разбор анонимности в README и показ ответа сервера как есть. */
export const ANON_README_URL = 'https://github.com/Ibrakazah/secret-santa-kz#как-устроена-анонимность';

/**
 * Ответ GET /groups/:id/progress в том виде, в каком он пришёл: без фильтра полей.
 * Если сервер когда-нибудь отдаст организатору лишнее (имя, id пары), оно будет видно прямо в плашке.
 */
export function serverReplyPreview(reply: unknown): string {
  return JSON.stringify(reply).replace(/,"/g, ', "');
}
