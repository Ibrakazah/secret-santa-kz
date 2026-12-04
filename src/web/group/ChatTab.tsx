import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChatSide } from '../../shared/api';
import { openThreads, useChat, usePostMessage, useRecipient } from '../lib/hooks';
import { timeRu } from '../lib/format';
import { Avatar, SantaSilhouette } from '../components/Avatar';
import { Empty, ErrorBox, Spinner } from '../components/Ui';
import { IlluEnvelope } from '../components/Illustrations';
import { Icon } from '../components/Icon';

type Unread = { total: number; recipient: number; santa: number };

/** Бейджи непрочитанного по двум чатам: счётчик считает сервер, опрос идёт и когда вкладка «Чаты» закрыта. */
export function useChatUnread(groupId: string, enabled: boolean, activeSide: ChatSide | null): Unread {
  const r = useChat(groupId, 'recipient', false, enabled);
  const s = useChat(groupId, 'santa', false, enabled);
  const rec = activeSide === 'recipient' ? 0 : (r.data?.unread ?? 0);
  const san = activeSide === 'santa' ? 0 : (s.data?.unread ?? 0);
  return { total: rec + san, recipient: rec, santa: san };
}

function Conversation({
  groupId,
  side,
  active,
  other,
}: {
  groupId: string;
  side: ChatSide;
  active: boolean;
  other: { name: string; avatar: React.ReactNode };
}) {
  const q = useChat(groupId, side, active);
  const post = usePostMessage(groupId, side);
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const msgs = q.data?.messages ?? [];
  const lastSeq = msgs.length ? msgs[msgs.length - 1].seq : 0;
  const key = `${groupId}:${side}`;

  // пока тред открыт, опрос помечает сообщения прочитанными; при открытии — сразу перезапрос
  useEffect(() => {
    if (!active) return;
    openThreads.add(key);
    void q.refetch();
    const onVis = () => document.visibilityState === 'visible' && void q.refetch();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      openThreads.delete(key);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [active, key]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [lastSeq]);

  const send = () => {
    const t = text.trim();
    if (!t || post.isPending) return;
    post.mutate(t, { onSuccess: () => setText('') });
  };

  return (
    <div className="chat">
      <div className="chat-log" aria-live="polite">
        {q.isPending ? <Spinner label="Открываем чат…" /> : q.isError && msgs.length === 0 ? (
          <ErrorBox error={q.error} onRetry={() => void q.refetch()} />
        ) : msgs.length === 0 ? (
          <Empty art={<IlluEnvelope />} title="Пока ни слова">
            {side === 'recipient' ? 'Напишите первым — получатель не узнает, кто вы.' : 'Тайный Санта ещё не писал. Можно написать первым.'}
          </Empty>
        ) : (
          msgs.map((m) => (
            <div key={m.seq} className={`bubble-row ${m.mine ? 'mine' : 'theirs'}`}>
              {!m.mine && <div className="bubble-av">{other.avatar}</div>}
              <div className="bubble">
                {!m.mine && <span className="bubble-name">{other.name}</span>}
                <p>{m.text}</p>
                <small>{timeRu(m.at)}</small>
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          className="input"
          rows={1}
          value={text}
          maxLength={1000}
          placeholder={side === 'recipient' ? 'Сообщение получателю…' : 'Ответить Санте…'}
          aria-label="Сообщение"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button className="btn btn-primary send-btn" disabled={!text.trim() || post.isPending} aria-label="Отправить">
          <Icon name="send" size={20} />
        </button>
      </form>
    </div>
  );
}

export function ChatTab({ groupId, unread, side, setSide }: { groupId: string; unread: Unread; side: ChatSide; setSide: (s: ChatSide) => void }) {
  const rec = useRecipient(groupId, true);

  return (
    <div className="stack-sm">
      <div className="seg seg-wide" role="tablist" aria-label="Чаты">
        <button role="tab" aria-selected={side === 'recipient'} className={side === 'recipient' ? 'sel' : ''} onClick={() => setSide('recipient')}>
          Получателю
          {side !== 'recipient' && unread.recipient > 0 && <span className="tab-badge">{unread.recipient}</span>}
        </button>
        <button role="tab" aria-selected={side === 'santa'} className={side === 'santa' ? 'sel' : ''} onClick={() => setSide('santa')}>
          Моему Санте
          {side !== 'santa' && unread.santa > 0 && <span className="tab-badge">{unread.santa}</span>}
        </button>
      </div>
      <p className="hint-dark">
        {side === 'recipient'
          ? 'Вы пишете получателю как «Тайный Санта» — он не узнает, кто вы.'
          : 'Тайный Санта пишет вам. Вы можете ответить — он тоже не раскроет себя.'}
      </p>
      {side === 'recipient' ? (
        <Conversation
          groupId={groupId}
          side="recipient"
          active
          other={{
            name: rec.data?.name ?? 'Получатель',
            avatar: rec.data ? <Avatar id={rec.data.avatar} size={34} /> : <SantaSilhouette size={34} />,
          }}
        />
      ) : (
        <Conversation groupId={groupId} side="santa" active other={{ name: 'Тайный Санта', avatar: <SantaSilhouette size={34} /> }} />
      )}
    </div>
  );
}
