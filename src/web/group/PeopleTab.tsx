import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useNavigate } from 'react-router-dom';
import type { GroupDetail, Member } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useMe } from '../lib/hooks';
import { copyText } from '../lib/format';
import { shareInTelegram } from '../lib/telegram';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { ConfirmSheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { BotsBlock } from './Bots';

function InviteBlock({ code, name, groupId, canReset }: { code: string; name: string; groupId: string; canReset: boolean }) {
  const toast = useToast();
  const [confirmReset, setConfirmReset] = useState(false);
  const reset = useAct(() => api(`/groups/${groupId}/invite/reset`, { method: 'POST' }), {
    invalidate: [['group', groupId]],
    onSuccess: () => {
      setConfirmReset(false);
      toast('Новый код готов — старая ссылка больше не работает');
    },
  });
  const link = `${location.origin}/j/${code}`;
  const share = async () => {
    if (shareInTelegram(link, `Присоединяйтесь к группе «${name}» — тайный обмен подарками`)) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Тайный Санта', text: `Присоединяйтесь к группе «${name}» — тайный обмен подарками`, url: link });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    }
    toast((await copyText(link)) ? 'Ссылка скопирована' : 'Не удалось скопировать — выделите ссылку вручную');
  };
  return (
    <section className="card postcard invite-block">
      <h2>Пригласить</h2>
      <p className="muted">Отправьте ссылку, покажите QR или назовите код.</p>
      <div className="invite-main">
        <div className="qr" aria-label="QR-код приглашения" role="img">
          <QRCodeSVG value={link} size={132} level="M" marginSize={0} fgColor="#1b2b27" bgColor="#ffffff" />
        </div>
        <div className="code-box">
          <span className="eyebrow">Код группы</span>
          <button
            className="big-code"
            aria-label={`Код ${code.split('').join(' ')}. Нажмите, чтобы скопировать`}
            onClick={async () => toast((await copyText(code)) ? 'Код скопирован' : 'Не удалось скопировать')}
          >
            {code}
          </button>
        </div>
      </div>
      <div className="link-line">
        <Icon name="link" size={18} />
        <input className="input" readOnly value={link} aria-label="Ссылка-приглашение" onFocus={(e) => e.currentTarget.select()} />
      </div>
      <div className="row-btns">
        <button className="btn btn-ghost-paper" onClick={async () => toast((await copyText(link)) ? 'Ссылка скопирована' : 'Не удалось скопировать')}>
          <Icon name="copy" size={18} /> Копировать
        </button>
        <button className="btn btn-primary" onClick={share}>
          <Icon name="share" size={18} /> Поделиться
        </button>
      </div>
      {canReset && (
        <button className="btn btn-link" onClick={() => setConfirmReset(true)}>
          Код попал не туда? Выпустить новый
        </button>
      )}
      <ConfirmSheet
        open={confirmReset}
        title="Выпустить новый код?"
        confirmLabel="Выпустить"
        busy={reset.isPending}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => reset.mutate()}
      >
        <p>Старые код и ссылка перестанут работать. Те, кто уже в группе, останутся в ней.</p>
      </ConfirmSheet>
    </section>
  );
}

export function PeopleTab({ detail }: { detail: GroupDetail }) {
  const { group, members, me } = detail;
  const { data: myself } = useMe();
  const nav = useNavigate();
  const open = group.status === 'open';
  const [target, setTarget] = useState<Member | null>(null);
  const [leave, setLeave] = useState(false);

  const kick = useAct((userId: string) => api(`/groups/${group.id}/members/${userId}`, { method: 'DELETE' }), {
    invalidate: [['group', group.id], ['exclusions', group.id], ['groups']],
    onSuccess: () => {
      setTarget(null);
      setLeave(false);
    },
  });
  const leaveGroup = useAct(() => api(`/groups/${group.id}/members/${myself?.id}`, { method: 'DELETE' }), {
    invalidate: [['groups']],
    onSuccess: () => nav('/'),
  });

  return (
    <div className="stack">
      {open && <InviteBlock code={group.inviteCode} name={group.name} groupId={group.id} canReset={me.isOrganizer} />}
      <section className="card">
        <h2>Участники · {members.length}</h2>
        <ul className="people">
          {members.map((m) => (
            <li key={m.userId}>
              <Avatar id={m.avatar} size={46} />
              <div className="people-name">
                <strong>{m.gone ? 'Участник вышел' : m.name}</strong>
                {m.userId === myself?.id && <small>это вы</small>}
              </div>
              {m.isBot && <span className="chip chip-bot">бот</span>}
              {m.isOrganizer && <span className="chip chip-gold">Организатор</span>}
              {open && me.isOrganizer && !m.isOrganizer && !m.isBot && (
                <button className="btn btn-link remove-member" aria-label={`Убрать ${m.name} из группы`} onClick={() => setTarget(m)}>
                  Убрать
                </button>
              )}
            </li>
          ))}
        </ul>
        {open && members.length < 3 && (
          <p className="notice notice-info">Для жеребьёвки нужно минимум 3 участника — позовите ещё {3 - members.length}.</p>
        )}
        {open && !me.isOrganizer && (
          <button className="btn btn-link-danger" onClick={() => setLeave(true)}>
            Выйти из группы
          </button>
        )}
      </section>

      {open && me.isOrganizer && <BotsBlock detail={detail} />}

      <ConfirmSheet
        open={!!target}
        onClose={() => setTarget(null)}
        title="Убрать из группы?"
        confirmLabel="Убрать"
        danger
        busy={kick.isPending}
        onConfirm={() => target && kick.mutate(target.userId)}
      >
        <p>{target?.name} больше не будет участвовать в обмене. Его вишлист удалится, а исключения с ним — тоже.</p>
      </ConfirmSheet>
      <ConfirmSheet
        open={leave}
        onClose={() => setLeave(false)}
        title="Выйти из группы?"
        confirmLabel="Выйти"
        danger
        busy={leaveGroup.isPending}
        onConfirm={() => leaveGroup.mutate()}
      >
        <p>Ваш вишлист в этой группе удалится. Вернуться можно по тому же приглашению, пока не прошла жеребьёвка.</p>
      </ConfirmSheet>
    </div>
  );
}
