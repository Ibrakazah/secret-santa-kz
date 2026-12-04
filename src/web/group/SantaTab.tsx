import type { GroupDetail } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useSanta } from '../lib/hooks';
import { Switch } from '../components/Ui';
import { IlluEnvelope } from '../components/Illustrations';

export function SantaTab({ detail }: { detail: GroupDetail }) {
  const { group, me } = detail;
  const q = useSanta(group.id, true);
  const received = useAct((value: boolean) => api(`/groups/${group.id}/received`, { body: { value } }), {
    invalidate: [['group', group.id]],
  });
  const info = q.data;
  return (
    <div className="stack">
      <section className="card postcard center-text">
        <IlluEnvelope />
        <h2>Ваш Тайный Санта</h2>
        <p className="muted">Кто это — узнаете только если Санта сам захочет раскрыться.</p>
        {info?.santaBought ? (
          <p className="notice notice-ok">Санта уже купил подарок 🎁</p>
        ) : info?.santaGone ? (
          <p className="notice notice-warn">Ваш Санта покинул группу, но обмен продолжается.</p>
        ) : (
          <p className="notice notice-info">Санта ещё выбирает подарок. Загляните в «Чаты» — он может написать вам или ответить на ваши вопросы.</p>
        )}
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
