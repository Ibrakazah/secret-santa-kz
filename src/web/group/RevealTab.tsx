import { useEffect, useState } from 'react';
import type { GroupDetail, RevealResult } from '../../shared/api';
import { api, ApiError } from '../lib/api';
import { useAct, useMe, useReveal } from '../lib/hooks';
import { dateRu, todayIn } from '../lib/format';
import { Avatar } from '../components/Avatar';
import { Confetti } from '../components/Confetti';
import { Empty, ErrorBox, Spinner, Switch } from '../components/Ui';
import { IlluGiftBox } from '../components/Illustrations';
import { ConfirmSheet } from '../components/Sheet';
import { useToast } from '../components/Toast';

function Consent({ detail }: { detail: GroupDetail }) {
  const { group, me } = detail;
  const toast = useToast();
  const [early, setEarly] = useState(false);
  const consent = useAct((value: boolean) => api(`/groups/${group.id}/reveal/consent`, { body: { value } }), {
    invalidate: [['group', group.id]],
  });
  const open = useAct((confirmEarly: boolean) => api(`/groups/${group.id}/reveal/open`, { body: confirmEarly ? { confirmEarly: true } : {} }), {
    invalidate: [['group', group.id], ['groups']],
    silent: true,
    onSuccess: () => setEarly(false),
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'conflict') setEarly(true);
      else {
        setEarly(false);
        toast(e instanceof ApiError ? e.message : 'Не получилось', 'error');
      }
    },
  });
  const tooEarly = todayIn(group.tz) < group.exchangeDate;

  return (
    <div className="stack">
      <section className="card postcard stack-sm">
        <h2>Раскрытие</h2>
        <p>
          В день вручения ({dateRu(group.exchangeDate)}) группа может узнать, кто кому дарил. Если вы согласны раскрыться, ваша пара
          появится на экране раскрытия. Решить можно в любой момент до его открытия.
        </p>
        <Switch
          checked={me.revealConsent}
          onChange={(v) => consent.mutate(v)}
          disabled={consent.isPending}
          label="Раскрыть, что я был Сантой"
          hint={me.revealConsent ? 'Вас увидят на карточках раскрытия' : 'Останетесь тайным Сантой'}
        />
      </section>

      {me.isOrganizer && (
        <section className="card stack-sm">
          <h3>Для организатора</h3>
          <p className="muted">Когда все подарки вручены, откройте раскрытие — карточки перевернутся у всех участников.</p>
          <button
            className="btn btn-gold btn-block"
            disabled={open.isPending}
            onClick={() => (tooEarly ? setEarly(true) : open.mutate(false))}
          >
            Открыть раскрытие
          </button>
        </section>
      )}

      <ConfirmSheet
        open={early}
        onClose={() => setEarly(false)}
        title="Дата ещё не наступила"
        confirmLabel="Открыть сейчас"
        busy={open.isPending}
        onConfirm={() => open.mutate(true)}
      >
        <p>
          Дата ещё не наступила, открыть сейчас? Вручение запланировано на {dateRu(group.exchangeDate)}. После открытия раскрытие нельзя отменить.
        </p>
      </ConfirmSheet>
    </div>
  );
}

function ThanksForm({ groupId, pairs }: { groupId: string; pairs: RevealResult['pairs'] }) {
  const { data: me } = useMe();
  const toast = useToast();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const mine = pairs.find((p) => p.toMe);
  const send = useAct(() => api(`/groups/${groupId}/thanks`, { body: { text: text.trim() } }), {
    invalidate: [['reveal', groupId]],
    onSuccess: () => {
      setSent(true);
      toast('Спасибо отправлено 💌');
    },
  });
  if (sent || mine?.thanks)
    return (
      <section className="card center-text">
        <p>Вы поблагодарили своего Санту 💌</p>
      </section>
    );
  return (
    <form
      className="card stack-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) send.mutate();
      }}
    >
      <h3>Сказать спасибо Санте</h3>
      <textarea className="input" rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Спасибо за подарок, он как раз то, что нужно!" aria-label="Благодарность" />
      <button className="btn btn-primary btn-block" disabled={!text.trim() || send.isPending}>
        Отправить
      </button>
    </form>
  );
}

function Cards({ groupId, data }: { groupId: string; data: RevealResult }) {
  const [round, setRound] = useState(1);
  const total = data.pairs.length;
  useEffect(() => {
    // второй залп, когда перевернулась последняя карточка
    const t = setTimeout(() => setRound((r) => r + 1), 800 + total * 1500 + 600);
    return () => clearTimeout(t);
  }, [total]);

  return (
    <div className="stack">
      <Confetti burst={round} />
      <section className="reveal-head">
        <h2>Вот кто кому дарил!</h2>
        <p className="lead">Карточки переворачиваются по очереди.</p>
      </section>
      {total === 0 ? (
        <div className="card">
          <Empty art={<IlluGiftBox />} title="Все остались тайными">
            Никто не захотел раскрываться — и это тоже по-новогоднему.
          </Empty>
        </div>
      ) : (
        <div className="pair-list" key={round === 1 ? 'a' : 'a'}>
          {data.pairs.map((p, i) => {
            const d = 0.5 + i * 1.5;
            return (
              <article key={i} className="pair-card">
                <div className="pair-row">
                  <FlipCard who={p.giver} caption="Дарил" delay={d} />
                  <span className="pair-arrow" aria-hidden="true">
                    →
                  </span>
                  <FlipCard who={p.receiver} caption="Получил" delay={d + 0.7} />
                </div>
                {p.thanks && (
                  <p className="thanks-bubble">
                    <span>Спасибо от получателя</span>
                    «{p.thanks}»
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
      {data.someHidden && <p className="notice notice-info center-text">Не все согласились на раскрытие — поэтому вы видите только свои пары: кому дарили вы и кто дарил вам (если ваш Санта согласился).</p>}
      <ThanksForm groupId={groupId} pairs={data.pairs} />
    </div>
  );
}

function FlipCard({ who, caption, delay }: { who: { name: string; avatar: GroupDetail['members'][number]['avatar'] }; caption: string; delay: number }) {
  return (
    <div className="flip" style={{ ['--d' as string]: `${delay}s` }}>
      <div className="flip-inner">
        <div className="flip-face flip-front">
          <Avatar id={who.avatar} size={64} />
          <strong>{who.name}</strong>
          <small>{caption}</small>
        </div>
        <div className="flip-face flip-back" aria-hidden="true">
          <span>?</span>
        </div>
      </div>
    </div>
  );
}

export function RevealTab({ detail }: { detail: GroupDetail }) {
  const revealed = detail.group.status === 'revealed';
  const q = useReveal(detail.group.id, revealed);
  if (!revealed) return <Consent detail={detail} />;
  if (q.isPending) return <Spinner label="Раскрываем…" />;
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  return <Cards groupId={detail.group.id} data={q.data} />;
}
