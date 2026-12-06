import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { draftKey, readDraft, writeDraft } from '../lib/drafts';
import type { ChatSide, Message } from '../../shared/api';
import { openThreads, useChat, usePostMessage, useRecipient } from '../lib/hooks';
import { dfmt, timeRu } from '../lib/format';
import { Avatar, MysteryAvatar, SantaSilhouette } from '../components/Avatar';
import { Empty, ErrorBox, Spinner } from '../components/Ui';
import { Illu } from '../components/Illustrations';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { noteTab, useMarkNotesRead } from '../lib/notes';
import { chatReceive, chatSend } from '../lib/sfx';

import { t } from '../i18n';
/** Текст сообщения: скрытые сервером фрагменты (▒▒▒) выделены и поясняют, почему скрыты. */
function MessageText({ m }: { m: Message }) {
  if (!m.masked) return <p>{m.text}</p>;
  return (
    <>
      <p>
        {m.text.split(/(▒+)/).map((part, i) =>
          part.startsWith('▒') ? (
            <span key={i} className="mask" tabIndex={0} role="img" aria-label={t('Имя скрыто для анонимности')} title={t('Имя скрыто для анонимности')}>
              {part}
            </span>
          ) : (
            part
          ),
        )}
      </p>
      <small className="bubble-masknote">{t('Имя скрыто для анонимности')}</small>
    </>
  );
}

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** «Сегодня», «Вчера» или «3 декабря» (локальное время устройства). */
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(iso) === dayKey(now.toISOString())) return t('Сегодня');
  if (dayKey(iso) === dayKey(yest.toISOString())) return t('Вчера');
  return dfmt(d, { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

const STARTERS = [t('Какой у тебя любимый цвет?'), t('Есть ли аллергия?'), t('Что ты давно хочешь?')];

type Unread = { total: number; recipient: number; santa: number };

/** Бейджи непрочитанного по двум чатам: счётчик считает сервер, опрос идёт и когда чат не на экране.
 *  activeSide — тред, открытый на экране сейчас: его бейдж не показываем (он уже читается). */
export function useChatUnread(groupId: string, enabled: boolean, activeSide: ChatSide | null): Unread {
  const r = useChat(groupId, 'recipient', false, enabled);
  const s = useChat(groupId, 'santa', false, enabled);
  // получатель удалил аккаунт — чат с ним не показывается, значит и бейдж не погасить: не считаем
  const who = useRecipient(groupId, enabled);
  const rec = activeSide === 'recipient' || who.data?.gone ? 0 : (r.data?.unread ?? 0);
  const san = activeSide === 'santa' ? 0 : (s.data?.unread ?? 0);
  return { total: rec + san, recipient: rec, santa: san };
}

function Conversation({
  groupId,
  side,
  active,
  jump,
  other,
}: {
  groupId: string;
  side: ChatSide;
  active: boolean;
  /** пришли по ссылке на чат (уведомление): при первой загрузке прокрутить к последнему сообщению */
  jump: boolean;
  other: { name: string; avatar: React.ReactNode; head: React.ReactNode; note: string };
}) {
  const q = useChat(groupId, side, active);
  const post = usePostMessage(groupId, side);
  const toast = useToast();
  const dKey = draftKey(groupId, side);
  // Черновик свой у каждой стороны (и переживает уход со вкладки), чтобы текст,
  // написанный получателю, никогда не оказался в поле «Моему Санте».
  const [text, setTextState] = useState(() => readDraft(dKey));
  const setText = (v: string) => {
    setTextState(v);
    writeDraft(dKey, v);
  };
  const sending = useRef(false);
  // бот пробной группы отвечает получателю примерно через секунду, а опрос — раз в 3 с:
  // после своего сообщения дважды перезапрашиваем чат вне очереди, чтобы ответ не «задерживался»
  const followUps = useRef<number[]>([]);
  useEffect(() => () => followUps.current.forEach((h) => window.clearTimeout(h)), []);
  const [hit, setHit] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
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
  }, [active, key]); // eslint-disable-line react-hooks/exhaustive-deps -- q нестабилен, переподписываться на каждый его рендер не нужно

  // Чат встроен в вкладку под основной карточкой, поэтому страницу не дёргаем без причины:
  // при открытии — только если пришли по ссылке на чат; дальше — на своё сообщение
  // или если низ чата и так был на экране (человек читает переписку).
  const seenSeq = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (q.isPending) return;
    const end = endRef.current;
    const prevSeq = seenSeq.current;
    seenSeq.current = lastSeq;
    if (!end) return;
    if (prevSeq === null) {
      if (jump) end.scrollIntoView({ block: 'end' });
      return;
    }
    if (lastSeq === prevSeq) return;
    const mine = msgs[msgs.length - 1]?.mine;
    if (!mine) chatReceive();
    const nearEnd = end.getBoundingClientRect().top < window.innerHeight + 240;
    if (mine || nearEnd) end.scrollIntoView({ block: 'end' });
  }, [lastSeq, q.isPending]); // eslint-disable-line react-hooks/exhaustive-deps -- реагируем только на новое сообщение, msgs/jump читаем на месте

  const send = () => {
    const body = text.trim();
    // ref, а не post.isPending: состояние мутации доходит до рендера через setTimeout(0),
    // и два быстрых Enter успевали отправить одно сообщение дважды.
    if (!body || sending.current) return;
    sending.current = true;
    writeDraft(dKey, '');
    post.mutate(body, {
      onSettled: () => {
        sending.current = false;
      },
      onError: () => writeDraft(dKey, text),
      onSuccess: (sent) => {
        chatSend();
        setText('');
        if (side === 'recipient') {
          followUps.current.forEach((h) => window.clearTimeout(h));
          followUps.current = [1200, 2500].map((ms) => window.setTimeout(() => void q.refetch(), ms));
        }
        // кнопка «Отправить» на время запроса выключается и теряет фокус — возвращаем его в поле,
        // чтобы можно было сразу писать дальше (на телефоне не закрывается клавиатура)
        const a = document.activeElement;
        if (!a || a === document.body || (a as HTMLElement).classList?.contains('send-btn')) inputRef.current?.focus({ preventScroll: true });
        if (sent.masked) {
          // сервер скрыл имя или контакт: мягко объясняем, что так и задумано
          toast(t('Мы скрыли имя или контакт, чтобы вы остались анонимными'), 'info');
          setHit(true);
          setTimeout(() => setHit(false), 6000);
        }
      },
    });
  };

  return (
    <div className="chat">
      <div className="chat-head">
        {other.head}
        <div className="chat-head-text">
          <strong>{other.name}</strong>
          <span>{other.note}</span>
        </div>
      </div>
      <div className="chat-log" role="log" aria-live="polite" aria-relevant="additions">
        {q.isPending ? <Spinner label={t('Открываем чат…')} /> : q.isError && msgs.length === 0 ? (
          <ErrorBox error={q.error} onRetry={() => void q.refetch()} />
        ) : msgs.length === 0 ? (
          <div className="chat-empty">
            <Empty art={<Illu name="chat-empty" size={120} />} title={t('Пока ни слова')}>
              {side === 'recipient' ? t('Напишите первым — получатель не узнает, кто вы.') : t('Тайный Санта ещё не писал. Можно написать первым.')}
            </Empty>
            {side === 'recipient' && (
              <div className="chat-starters" role="group" aria-label={t('Заготовки вопросов')}>
                {STARTERS.map((t) => (
                  <button key={t} type="button" className="chat-pick" onClick={() => { setText(t); inputRef.current?.focus(); }}>
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          msgs.map((m, i) => {
            const prev = msgs[i - 1];
            const next = msgs[i + 1];
            const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
            const first = newDay || prev.mine !== m.mine;
            const last = !next || next.mine !== m.mine || dayKey(next.at) !== dayKey(m.at);
            return (
              <Fragment key={m.seq}>
                {newDay && <div className="chat-day">{dayLabel(m.at)}</div>}
                <div className={`bubble-row ${m.mine ? 'mine' : 'theirs'} ${first ? 'g-first' : ''} ${last ? 'g-last' : ''}`}>
                  {!m.mine && <div className="bubble-av">{last ? other.avatar : null}</div>}
                  <div className="bubble">
                    {!m.mine && first && <span className="bubble-name">{other.name}</span>}
                    <MessageText m={m} />
                    <small>{timeRu(m.at)}</small>
                  </div>
                </div>
              </Fragment>
            );
          })
        )}
        <div ref={endRef} className="chat-end" />
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          ref={inputRef}
          className="input chat-input"
          rows={1}
          value={text}
          maxLength={1000}
          placeholder={side === 'recipient' ? t('Сообщение получателю…') : t('Ответить Санте…')}
          aria-label={t('Сообщение')}
          onChange={(e) => setText(e.target.value)}
          // клавиатура телефона выезжает не сразу: потом доводим поле в середину видимой области
          onFocus={(e) => {
            const el = e.currentTarget;
            if (!window.matchMedia?.('(pointer: coarse)').matches) return;
            setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button
          className="send-btn"
          disabled={!text.trim() || post.isPending}
          aria-label={t('Отправить')}
          // касание кнопки не уводит фокус из поля: клавиатура телефона остаётся открытой
          onPointerDown={(e) => e.preventDefault()}
        >
          <Icon name="send" size={20} />
        </button>
        <p className={`composer-note ${hit ? 'hit' : ''}`}>
          {hit ? t('Мы скрыли имя или контакт, чтобы вы остались анонимными.') : t('Не называйте имён и контактов: они скрываются автоматически.')}
        </p>
      </form>
    </div>
  );
}

/** Тайный чат отдельной секцией под основной карточкой «Кому я дарю» / «Мой Санта». */
export function ChatSection({ groupId, side, jump }: { groupId: string; side: ChatSide; jump: boolean }) {
  const rec = useRecipient(groupId, side === 'recipient');
  const hid = `chat-title-${side}`;
  // чат на экране — уведомления о его сообщениях прочитаны
  useMarkNotesRead(true, (n) => n.kind === 'message' && noteTab(n.link!, groupId) === (side === 'santa' ? 'santa' : 'give'), [groupId, side]);
  return (
    <section className="chat-section stack-sm" id="chat" aria-labelledby={hid}>
      <div className="chat-section-head">
        <h2 id={hid} className="section-title">
          {side === 'recipient' ? t('Тайный чат с получателем') : t('Тайный чат с Сантой')}
        </h2>
        <p className="on-dark small">
          {side === 'recipient' ? t('Спросите о вкусах — получатель увидит только «Тайный Санта».') : t('Санта может задать вопрос о подарке. Кто он — узнаете при раскрытии.')}
        </p>
      </div>
      {side === 'recipient' ? (
        <Conversation
          groupId={groupId}
          side="recipient"
          active
          jump={jump}
          other={{
            // ADR-44: до раскрытия Санта не знает имени получателя — «Ваш получатель» и подарок-загадка
            name: rec.data && !rec.data.hidden ? rec.data.name : t('Ваш получатель'),
            avatar: rec.data && !rec.data.hidden ? <Avatar id={rec.data.avatar} size={34} /> : rec.data ? <MysteryAvatar size={34} /> : <SantaSilhouette size={34} />,
            head: rec.data && !rec.data.hidden ? <Avatar id={rec.data.avatar} size={36} /> : rec.data ? <MysteryAvatar size={36} /> : <SantaSilhouette size={36} />,
            note: t('Он(а) не знает, кто вы'),
          }}
        />
      ) : (
        <Conversation groupId={groupId} side="santa" active jump={jump} other={{ name: t('Тайный Санта'), avatar: <SantaSilhouette size={34} />, head: <Illu name="santa-silhouette" size={36} />, note: t('Вы не знаете, кто это') }} />
      )}
    </section>
  );
}
