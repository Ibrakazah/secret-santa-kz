import type { GroupDetail } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useSanta } from '../lib/hooks';
import { Switch } from '../components/Ui';
import { Illu } from '../components/Illustrations';
import { Icon } from '../components/Icon';

type SantaState = 'searching' | 'bought' | 'received';

const COPY: Record<SantaState, { illu: 'santa-search' | 'gift-wrapped' | 'gift-open'; title: string; text: string }> = {
  searching: {
    illu: 'santa-search',
    title: 'Санта ещё ищет',
    text: 'Он выбирает подарок. Загляните в «Чаты» — он может написать вам или ответить на ваши вопросы.',
  },
  bought: {
    illu: 'gift-wrapped',
    title: 'Санта уже купил подарок',
    text: 'Осталось дождаться вручения. Когда подарок окажется у вас в руках — отметьте это ниже.',
  },
  received: {
    illu: 'gift-open',
    title: 'Подарок у вас',
    text: 'Спасибо, что отметили! Можно написать Санте в «Чатах» и сказать спасибо.',
  },
};

export function SantaTab({ detail }: { detail: GroupDetail }) {
  const { group, me } = detail;
  const q = useSanta(group.id, true);
  const received = useAct((value: boolean) => api(`/groups/${group.id}/received`, { body: { value } }), {
    invalidate: [['group', group.id]],
  });
  const info = q.data;
  const state: SantaState = me.received ? 'received' : info?.santaBought ? 'bought' : 'searching';
  const c = COPY[state];
  return (
    <div className="stack">
      <section className="card postcard center-text santa-card">
        <Illu name={c.illu} size={140} />
        <h2>Ваш Тайный Санта</h2>
        {state !== 'searching' && (
          <span className="chip chip-ok santa-ready">
            <Icon name="check" size={14} /> Подарок готов
          </span>
        )}
        <h3 className="santa-state">{c.title}</h3>
        <p className="muted santa-text">{c.text}</p>
        {info?.santaGone && <p className="notice notice-warn">Ваш Санта покинул группу, но обмен продолжается.</p>}
        <p className="muted santa-anon">Кто это — узнаете только если Санта сам захочет раскрыться.</p>
        <Switch
          checked={me.received}
          onChange={(v) => received.mutate(v)}
          disabled={received.isPending}
          label="Подарок получен"
          hint={me.received ? 'Спасибо, что отметили!' : 'Нажмите, когда подарок окажется у вас в руках'}
        />
      </section>
    </div>
  );
}
