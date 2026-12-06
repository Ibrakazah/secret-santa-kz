import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe } from '../../lib/hooks';
import { useToast } from '../Toast';
import { Icon } from '../Icon';
import type { GroupDetail, Member } from '../../../shared/api';
import { ASBOT_PARAM } from '../../../shared/limits';
import { TRY_PARAM, TRY_PATH, takeIntent } from '../../lib/queryClient';

import { t } from '../../i18n';
// Личная пробная группа: вы + 5 ботов с готовыми вишлистами. Общие демо-группы делят все проверяющие,
// а здесь можно провести жеребьёвку, написать в чат и раскрыть пары, никому не мешая.
const BOT_WISHES: { title: string; comment: string }[][] = [
  [{ title: t('Настольная игра «Каркассон»'), comment: t('Люблю играть с друзьями по выходным') }, { title: t('Тёплый плед'), comment: t('Серый или бежевый') }],
  [{ title: t('Книга «Мастер и Маргарита» в подарочном издании'), comment: t('С иллюстрациями') }, { title: t('Набор хорошего чая'), comment: t('Улун или пуэр') }],
  [{ title: t('Термокружка'), comment: t('Чтобы влезала в подстаканник машины') }, { title: t('Пазл на 1000 деталей'), comment: t('Пейзаж или город') }],
  [{ title: t('Наушники-вкладыши'), comment: t('Белые, без проводов') }, { title: t('Свеча с ароматом хвои'), comment: t('Без резкого запаха') }],
  [{ title: t('Скетчбук и линеры'), comment: t('Рисую по вечерам') }, { title: t('Комнатное растение'), comment: t('Неприхотливое, например замиокулькас') }],
];

const iso = (d: Date) => d.toISOString();
const ymd = (d: Date) => d.toISOString().slice(0, 10);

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
    let created: string | null = null;
    try {
      const now = Date.now();
      const { group: g } = await api<GroupDetail>('/groups', {
        body: {
          name: t('Пробная группа'),
          budget: 10000,
          drawAt: iso(new Date(now + 60 * 60_000)),
          exchangeDate: ymd(new Date(now + 7 * 86_400_000)),
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Almaty',
        },
      });
      created = g.id;
      for (const wishes of BOT_WISHES) {
        const bot = await api<Member>(`/groups/${g.id}/bots`, { body: {} });
        for (const w of wishes) await api(`/groups/${g.id}/wishlist/items?${ASBOT_PARAM}=${bot.userId}`, { body: w });
      }
      await qc.invalidateQueries({ queryKey: ['groups'] });
      toast(t('Пробная группа готова: нажмите «Провести жеребьёвку» — пары составятся сразу'));
      nav(`/g/${g.id}`);
    } catch (e) {
      if (created) {
        // группа уже есть — ведём в неё, ботов можно добавить во вкладке «Участники»
        await qc.invalidateQueries({ queryKey: ['groups'] });
        toast(t('Группа создана, но не все боты добавились — добавьте их во вкладке «Участники»'), 'error');
        nav(`/g/${created}`);
      } else toast(e instanceof Error && e.message ? e.message : t('Не получилось создать пробную группу'), 'error');
    } finally {
      building = false;
      setBusy(false);
    }
  };

  // Пришли с экрана входа по «Попробовать за минуту» — собираем группу сами, один раз (параметр снимаем, чтобы «назад» не собрал вторую).
  const [sp, setSp] = useSearchParams();
  const auto = sp.get(TRY_PARAM) === '1';
  useEffect(() => {
    if (!auto || !me || me.isDemo) return;
    setSp({}, { replace: true });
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
