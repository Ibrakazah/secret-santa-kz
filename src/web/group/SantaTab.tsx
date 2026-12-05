import type { GroupDetail } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useReveal, useSanta } from '../lib/hooks';
import { Link } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { Switch } from '../components/Ui';
import { Illu } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { ChatSection } from './ChatTab';
import { SantaDelivery } from './Delivery';
import { ElfInboxCard } from './Elf';
import { GuessCard } from './Guess';

import { t } from '../i18n';
import { tr } from '../i18n/rich';
type SantaState = 'searching' | 'bought' | 'received';

const COPY: Record<SantaState, { illu: 'santa-search' | 'gift-wrapped' | 'gift-open'; title: string; text: string }> = {
  searching: {
    illu: 'santa-search',
    title: t('Санта ещё ищет'),
    text: t('Он выбирает подарок. Он может написать вам в тайном чате ниже — или ответить на ваши вопросы.'),
  },
  bought: {
    illu: 'gift-wrapped',
    title: t('Санта уже купил подарок'),
    text: t('Осталось дождаться вручения. Когда подарок окажется у вас в руках — отметьте это ниже.'),
  },
  received: {
    illu: 'gift-open',
    title: t('Подарок у вас'),
    text: t('Спасибо, что отметили! Можно написать Санте в тайном чате ниже и сказать спасибо.'),
  },
};

export function SantaTab({ detail, jumpToChat = false }: { detail: GroupDetail; jumpToChat?: boolean }) {
  const { group, me } = detail;
  const q = useSanta(group.id, true);
  const received = useAct((value: boolean) => api(`/groups/${group.id}/received`, { body: { value } }), {
    invalidate: [['group', group.id]],
  });
  const info = q.data;
  const state: SantaState = me.received ? 'received' : info?.santaBought ? 'bought' : 'searching';
  const c = COPY[state];
  // после раскрытия пары уже открыты всем: показываем Санту по имени, а не «узнаете, если…»
  const revealed = group.status === 'revealed';
  const rv = useReveal(group.id, revealed);
  const mySanta = revealed ? rv.data?.pairs.find((p) => p.toMe)?.giver : undefined;
  return (
    <div className="stack">
      {/* анкета эльфа — первым: это просьба ответить, а не статус */}
      {group.status === 'drawn' && <ElfInboxCard groupId={group.id} />}
      <section className="card postcard center-text santa-card">
        <Illu name={c.illu} size={140} />
        <h2>{t('Ваш Тайный Санта')}</h2>
        {state !== 'searching' && (
          <span className="chip chip-ok santa-ready">
            <Icon name="check" size={14} /> {t('Подарок готов')}
          </span>
        )}
        <h3 className="santa-state">{c.title}</h3>
        <p className="muted santa-text">{c.text}</p>
        {info?.santaGone && <p className="notice notice-warn">{t('Ваш Санта покинул группу, но обмен продолжается.')}</p>}
        {revealed ? (
          mySanta ? (
            <div className="santa-revealed">
              <Avatar id={mySanta.avatar} size={56} />
              <p className="santa-anon">
                {tr('Ваш Санта — {name}', { name: <strong>{mySanta.name}</strong> })}
              </p>
              <Link className="btn btn-gold btn-sm" to={`/g/${group.id}/reveal`}>
                {t('Сказать спасибо')}
              </Link>
            </div>
          ) : (
            <p className="muted santa-anon">{t('Пары открыты — загляните во вкладку «Раскрытие».')}</p>
          )
        ) : (
          <p className="muted santa-anon">{t('Кто это — узнаете в момент раскрытия, который назначил организатор.')}</p>
        )}
        <Switch
          checked={me.received}
          onChange={(v) => received.mutate(v)}
          disabled={received.isPending}
          label={t('Подарок получен')}
          hint={me.received ? t('Спасибо, что отметили!') : t('Нажмите, когда подарок окажется у вас в руках')}
        />
      </section>
      {group.status === 'drawn' && <GuessCard groupId={group.id} />}
      <SantaDelivery groupId={group.id} status={group.status} />
      <ChatSection groupId={group.id} side="santa" jump={jumpToChat} />
    </div>
  );
}
