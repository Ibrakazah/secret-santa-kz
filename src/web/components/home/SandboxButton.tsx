import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../lib/api';
import { useMe } from '../../lib/hooks';
import { useToast } from '../Toast';
import { Icon } from '../Icon';
import type { GroupDetail } from '../../../shared/api';
import { TRY_PARAM, TRY_PATH, takeIntent } from '../../lib/queryClient';

import { t } from '../../i18n';
// Личная пробная группа: вы + 5 ботов с готовыми вишлистами. Общие демо-группы делят все проверяющие,
// а здесь можно провести жеребьёвку, написать в чат и раскрыть пары, никому не мешая.
// Группу, ботов и их вишлисты (с ценами) собирает сервер одним запросом на языке профиля (routes/sandbox.ts).

// идёт ли сборка: вне компонента, чтобы перемонтирование кнопки (обновился список групп) не дало нажать второй раз
let building = false;

export function SandboxButton() {
  const me = useMe().data;
  const [busy, setBusy] = useState(building);
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();

  const run = async () => {
    if (building) return;
    building = true;
    setBusy(true);
    try {
      // одна транзакция на сервере: группа + 5 ботов + вишлисты; повтор в течение минуты вернёт ту же группу
      // экран группы грузим параллельно с запросом: после ответа переход мгновенный
      void import('../../pages/Group').catch(() => {});
      const detail = await api<GroupDetail>('/groups/sandbox', {
        body: { tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Almaty' },
      });
      const g = detail.group;
      qc.setQueryData(['group', g.id], detail);
      void qc.invalidateQueries({ queryKey: ['groups'] });
      toast(t('Пробная группа готова: нажмите «Провести жеребьёвку» — пары составятся сразу'));
      nav(`/g/${g.id}`);
    } catch (e) {
      // лимит 30 групп в час: сервер говорит, когда окно освободится (details.retryAfterSec, он же Retry-After)
      const retry = e instanceof ApiError && e.code === 'rate_limited' ? (e.details as { retryAfterSec?: number } | undefined)?.retryAfterSec : undefined;
      const msg = e instanceof ApiError && e.code === 'rate_limited'
        ? t('Слишком много пробных групп за час — попробуйте через {n} мин', { n: Math.max(1, Math.ceil((retry ?? 3600) / 60)) })
        : null;
      toast(msg ?? (e instanceof Error && e.message ? e.message : t('Не получилось создать пробную группу')), 'error');
    } finally {
      building = false;
      setBusy(false);
    }
  };

  // Пришли с экрана входа по «Попробовать за минуту» — собираем группу сами, один раз.
  // Доверяем метке экрана входа в этой вкладке (takeIntent), а не только ?try=1 в адресе: при гонке перезагрузки
  // с повторным запросом «кто я» экран входа успевал увести на «/» без параметра, и группа не собиралась.
  // Параметр снимаем, чтобы «назад» не собрал вторую (сервер и так вернёт ту же группу в течение минуты).
  const [sp, setSp] = useSearchParams();
  const auto = sp.get(TRY_PARAM) === '1';
  useEffect(() => {
    if (!me || me.isDemo) return;
    if (auto) setSp({}, { replace: true });
    if (takeIntent(TRY_PATH)) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- автозапуск один раз на пользователя
  }, [auto, me?.id]);

  // демо-аккаунты общие: «личная» группа под ними была бы видна всем, кто вошёл тем же героем
  if (!me || me.isDemo) return null;

  return (
    <button type="button" className="hm-ideas hm-sandbox" onClick={run} disabled={busy} aria-busy={busy}>
      <span className="hm-ideas-icon" aria-hidden="true">
        <Icon name="dice" size={28} />
      </span>
      <span className="hm-ideas-text">
        <strong>{busy ? t('Собираем группу…') : t('Попробовать за минуту')}</strong>
        <small>{t('Своя пробная группа: вы и 5 ботов с вишлистами — проведите жеребьёвку, напишите в тайный чат, раскройте пары')}</small>
      </span>
    </button>
  );
}
