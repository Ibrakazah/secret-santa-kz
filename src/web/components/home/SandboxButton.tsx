import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe } from '../../lib/hooks';
import { useToast } from '../Toast';
import { Icon } from '../Icon';
import { ASBOT_PARAM, type GroupDetail, type Member } from '../../../shared/api';

// Личная пробная группа: вы + 5 ботов с готовыми вишлистами. Общие демо-группы делят все проверяющие,
// а здесь можно провести жеребьёвку, написать в чат и раскрыть пары, никому не мешая.
const BOT_WISHES: { title: string; comment: string }[][] = [
  [{ title: 'Настольная игра «Каркассон»', comment: 'Люблю играть с друзьями по выходным' }, { title: 'Тёплый плед', comment: 'Серый или бежевый' }],
  [{ title: 'Книга «Мастер и Маргарита» в подарочном издании', comment: 'С иллюстрациями' }, { title: 'Набор хорошего чая', comment: 'Улун или пуэр' }],
  [{ title: 'Термокружка', comment: 'Чтобы влезала в подстаканник машины' }, { title: 'Пазл на 1000 деталей', comment: 'Пейзаж или город' }],
  [{ title: 'Наушники-вкладыши', comment: 'Белые, без проводов' }, { title: 'Свеча с ароматом хвои', comment: 'Без резкого запаха' }],
  [{ title: 'Скетчбук и линеры', comment: 'Рисую по вечерам' }, { title: 'Комнатное растение', comment: 'Неприхотливое, например замиокулькас' }],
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
          name: 'Пробная группа',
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
      toast('Пробная группа готова: заполните вишлист и проведите жеребьёвку во вкладке «Управление»');
      nav(`/g/${g.id}`);
    } catch (e) {
      if (created) {
        // группа уже есть — ведём в неё, ботов можно добавить во вкладке «Участники»
        await qc.invalidateQueries({ queryKey: ['groups'] });
        toast('Группа создана, но не все боты добавились — добавьте их во вкладке «Участники»', 'error');
        nav(`/g/${created}`);
      } else toast(e instanceof Error && e.message ? e.message : 'Не получилось создать пробную группу', 'error');
    } finally {
      building = false;
      setBusy(false);
    }
  };

  // демо-аккаунты общие: «личная» группа под ними была бы видна всем, кто вошёл тем же героем
  if (!me || me.isDemo) return null;

  return (
    <button type="button" className="hm-ideas hm-sandbox" onClick={run} disabled={busy} aria-busy={busy}>
      <span className="hm-ideas-icon" aria-hidden="true">
        <Icon name="dice" size={28} />
      </span>
      <span className="hm-ideas-text">
        <strong>{busy ? 'Собираем группу…' : 'Попробовать за минуту'}</strong>
        <small>Своя пробная группа: вы и 5 ботов с вишлистами — проведите жеребьёвку, напишите в тайный чат, раскройте пары</small>
      </span>
    </button>
  );
}
