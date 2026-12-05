import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ElfInbox, ElfPage, GroupStatus } from '../../shared/api';
import { ELF_MAX, ELF_TOPIC_MAX } from '../../shared/limits';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { timeRu } from '../lib/format';
import { useToast } from '../components/Toast';

import { t } from '../i18n';
// Эльф-разведчик (ADR-41). Санта называет, что хочет узнать; эльф прячет это в анкету из трёх вопросов
// среди отвлекающих. Получатель видит только вопросы — ни темы, ни какой из них «настоящий».

const EXAMPLES = () => [t('Кофе или чай?'), t('Какой размер одежды?'), t('Чем увлекается сейчас?'), t('Сладкое или полезное?')];

const usePage = (groupId: string, status: GroupStatus) =>
  useQuery({
    queryKey: ['elf', groupId, status],
    queryFn: () => api<ElfPage>(`/groups/${groupId}/elf`),
    // пока эльф в пути — заглядываем чаще: ответ (и у бота пробной группы) появляется без перезагрузки
    refetchInterval: (q) => (q.state.data?.missions.some((m) => m.status === 'asked') ? 4000 : 60_000),
  });

/** Для Санты: отправить эльфа и прочитать, с чем он вернулся. */
export function ElfScout({ groupId, status }: { groupId: string; status: GroupStatus }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = usePage(groupId, status);
  const [topic, setTopic] = useState('');
  const send = useAct((tp: string) => api<ElfPage>(`/groups/${groupId}/elf`, { body: { topic: tp } }), {
    onSuccess: (p) => {
      qc.setQueryData(['elf', groupId, status], p);
      setTopic('');
      toast(p.generic ? t('ИИ сейчас недоступен: эльф задаст общий вопрос о пожеланиях, вашу тему он не использует') : t('Эльф ушёл на разведку 🧝'));
    },
  });
  const page = q.data;
  if (!page || (status !== 'drawn' && !page.missions.length)) return null;
  const trimmed = topic.trim();
  return (
    <section className="card stack-sm elf" aria-labelledby="elf-h">
      <div className="card-head">
        <h2 id="elf-h">
          <span aria-hidden="true">🧝 </span>
          {t('Эльф-разведчик')}
        </h2>
        {status === 'drawn' && <span className="chip">{t('осталось {n} из {max}', { n: page.left, max: ELF_MAX })}</span>}
      </div>
      <p className="muted small">
        {t('Не знаете, что подарить? Скажите эльфу, что выяснить. Он задаст получателю три вопроса и спрячет ваш среди отвлекающих — получатель не поймёт, что именно вас интересует.')}
      </p>

      {page.missions.length > 0 && (
        <ul className="elf-list">
          {page.missions.map((m) => (
            <li key={m.id} className={`elf-mission elf-${m.status}`}>
              <p className="elf-topic">
                <span className="muted small">{t('Вы спросили:')}</span> {m.topic}
              </p>
              {m.status === 'asked' && (
                <p className="elf-wait small" role="status">
                  <span className="elf-walk" aria-hidden="true">🧝</span> {t('Эльф в пути — ждём, пока получатель ответит на анкету')}
                </p>
              )}
              {m.status === 'answered' && (
                <p className="elf-report">
                  <span aria-hidden="true">🔎 </span>
                  {m.report}
                </p>
              )}
              {m.status === 'skipped' && <p className="muted small">{t('Получатель пропустил анкету — эльф вернулся ни с чем.')}</p>}
              <time className="muted small" dateTime={m.answeredAt ?? m.createdAt}>
                {timeRu(m.answeredAt ?? m.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}

      {page.canAsk && (
        <form
          className="stack-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmed.length >= 3) send.mutate(trimmed);
          }}
        >
          <label className="sr-only" htmlFor="elf-topic">
            {t('Что узнать у получателя')}
          </label>
          <input
            id="elf-topic"
            className="input"
            value={topic}
            maxLength={ELF_TOPIC_MAX}
            placeholder={t('Например: любит кофе или чай?')}
            onChange={(e) => setTopic(e.target.value)}
          />
          <div className="elf-examples">
            {EXAMPLES().map((x) => (
              <button key={x} type="button" className="elf-opt" onClick={() => setTopic(x)}>
                {x}
              </button>
            ))}
          </div>
          <button className="btn btn-gold btn-block" disabled={trimmed.length < 3 || send.isPending}>
            {send.isPending ? t('Эльф собирается в путь…') : t('Отправить эльфа')}
          </button>
        </form>
      )}
      {status === 'drawn' && !page.canAsk && page.left === 0 && <p className="muted small">{t('Эльф уже сходил все три раза — дальше выбирайте сами!')}</p>}
    </section>
  );
}

/** Для получателя: анкета от эльфа его Тайного Санты. */
export function ElfInboxCard({ groupId }: { groupId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['elf-inbox', groupId], queryFn: () => api<ElfInbox>(`/groups/${groupId}/elf/inbox`), refetchInterval: 60_000 });
  const [picks, setPicks] = useState<Record<number, string | null>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [own, setOwn] = useState<Record<number, boolean>>({});
  const done = () => {
    setPicks({});
    setNotes({});
    setOwn({});
    qc.invalidateQueries({ queryKey: ['elf-inbox', groupId] });
  };
  const m = q.data?.mission;
  const answer = useAct(
    () =>
      api(`/groups/${groupId}/elf/${m!.id}/answer`, {
        body: { answers: m!.questions.map((_, i) => ({ choice: own[i] ? null : picks[i] ?? null, note: (notes[i] ?? '').trim() })) },
      }),
    {
      onSuccess: () => {
        toast(t('Спасибо! Эльф побежал к Санте 🧝'));
        done();
      },
    },
  );
  const skip = useAct(() => api(`/groups/${groupId}/elf/${m!.id}/skip`, { method: 'POST' }), { onSuccess: done, silent: true });
  if (!m) return null;
  const ready = m.questions.every((_, i) => (own[i] ? (notes[i] ?? '').trim().length > 0 : !!picks[i]));
  return (
    <section className="card stack-sm elf elf-inbox" aria-labelledby="elf-in-h">
      <h2 id="elf-in-h">
        <span aria-hidden="true">🧝 </span>
        {t('Эльф вашего Санты принёс вопросы')}
      </h2>
      <p className="muted small">{t('Три коротких вопроса — ответы помогут Санте не промахнуться с подарком. Что именно его интересует, эльф не скажет.')}</p>
      {m.questions.map((qq, i) => (
        <fieldset key={i} className="elf-q">
          <legend>{qq.q}</legend>
          <div className="elf-options">
            {qq.options.map((o) => (
              <button
                key={o}
                type="button"
                className={`elf-opt ${!own[i] && picks[i] === o ? 'on' : ''}`}
                aria-pressed={!own[i] && picks[i] === o}
                onClick={() => {
                  setOwn((v) => ({ ...v, [i]: false }));
                  setPicks((v) => ({ ...v, [i]: o }));
                }}
              >
                {o}
              </button>
            ))}
            <button type="button" className={`elf-opt ${own[i] ? 'on' : ''}`} aria-pressed={!!own[i]} onClick={() => setOwn((v) => ({ ...v, [i]: !v[i] }))}>
              {t('Свой вариант')}
            </button>
          </div>
          {own[i] && (
            <input
              className="input"
              maxLength={120}
              autoFocus
              aria-label={t('Свой вариант')}
              value={notes[i] ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                setNotes((n) => ({ ...n, [i]: v }));
              }}
            />
          )}
        </fieldset>
      ))}
      <button className="btn btn-gold btn-block" disabled={!ready || answer.isPending} onClick={() => answer.mutate()}>
        {t('Отправить эльфу')}
      </button>
      <button className="btn-link" disabled={skip.isPending} onClick={() => skip.mutate()}>
        {t('Пропустить')}
      </button>
    </section>
  );
}
