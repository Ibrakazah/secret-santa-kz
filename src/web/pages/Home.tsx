import { Link } from 'react-router-dom';
import { useTitle } from '../lib/title';
import { useGroups, useMe } from '../lib/hooks';
import { plural } from '../lib/format';
import { Icon } from '../components/Icon';
import { Illu } from '../components/Illustrations';
import { GroupList } from '../components/home/GroupList';
import { CodeForm } from '../components/home/CodeForm';
import { IdeasBanner } from '../components/home/IdeasBanner';
import { SandboxButton } from '../components/home/SandboxButton';
import { HomeSkeleton } from '../components/home/HomeSkeleton';

import { t } from '../i18n';
/** Дней до ближайшего 1 января. */
function daysToNewYear(now = new Date()) {
  const ny = new Date(now.getFullYear() + 1, 0, 1);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((ny.getTime() - today.getTime()) / 86400000);
}

export function HomePage() {
  useTitle(t('Мои группы'));
  const { data: me } = useMe();
  const groups = useGroups();

  const list = groups.data;
  const waiting = list ? list.filter((g) => g.status !== 'revealed').length : 0;
  const days = daysToNewYear();
  const left = t('До Нового года {n} {unit}', { n: days, unit: plural(days, 'день', 'дня', 'дней') });
  const sub = list?.length && waiting
    ? `${left} · ${t('в {n} {unit} ждут подарка', { n: waiting, unit: plural(waiting, 'группе', 'группах', 'группах') })}`
    : left;

  return (
    <div className="stack home-wide">
      <section className="greet">
        <h1>{me?.name ? t('С праздником, {name}!', { name: me.name }) : t('С праздником!')}</h1>
        <p className="lead">{sub}</p>
      </section>

      {groups.isPending && (
        <>
          <div className="section-head">
            <h2 className="section-title">{t('Мои группы')}</h2>
          </div>
          <HomeSkeleton />
        </>
      )}

      {groups.isError && !list && (
        <div className="card hm-state" role="alert">
          <Illu name="garland-broken" size={140} />
          <h2>{t('Не достучались до Северного полюса')}</h2>
          <p>{t('Проверьте интернет и попробуйте ещё раз.')}</p>
          <button className="btn btn-primary btn-sm" onClick={() => groups.refetch()}>
            {t('Повторить')}
          </button>
        </div>
      )}

      {list && list.length > 0 && (
        <>
          <div className="section-head">
            <h2 className="section-title">{t('Мои группы')}</h2>
            <Link to="/groups/new" className="btn btn-gold btn-sm">
              <Icon name="plus" size={18} /> {t('Создать')}
            </Link>
          </div>
          <GroupList groups={list} />
          <div className="hm-extras">
            <CodeForm />
            <IdeasBanner />
            <SandboxButton />
          </div>
        </>
      )}

      {list && list.length === 0 && (
        <>
          <section className="card hm-state hm-empty">
            <Illu name="empty-groups" size={160} />
            <h2>{t('Пока вы ни в одной группе')}</h2>
            <ol className="hm-steps">
              <li>
                <span className="hm-step-ico">
                  <Icon name="plus" size={20} />
                </span>
                {t('Создайте группу')}
              </li>
              <li>
                <span className="hm-step-ico">
                  <Icon name="link" size={20} />
                </span>
                {t('Позовите по ссылке')}
              </li>
              <li>
                <span className="hm-step-ico">
                  <Icon name="dice" size={20} />
                </span>
                {t('Санта разыграет пары')}
              </li>
            </ol>
            <Link to="/groups/new" className="btn btn-gold">
              <Icon name="plus" size={20} /> {t('Создать группу')}
            </Link>
          </section>
          {/* пустая главная: проба за минуту — на первом экране телефона, это самый короткий путь увидеть продукт */}
          <div className="hm-extras">
            <SandboxButton />
            <CodeForm />
            <IdeasBanner />
          </div>
        </>
      )}
    </div>
  );
}
