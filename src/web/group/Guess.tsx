// «Угадай Санту» (ADR-43): до раскрытия получатель тайно называет, кто, по его мнению, его Санта.
// Догадку видит только он сам; правильность — у всех в момент раскрытия (вкладка «Раскрытие» и экран вечеринки).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GuessState } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { t } from '../i18n';

export const useGuess = (groupId: string, enabled: boolean, poll = false) =>
  useQuery({
    queryKey: ['guess', groupId],
    queryFn: () => api<GuessState>(`/groups/${groupId}/guess`),
    enabled,
    refetchInterval: poll ? 6_000 : false,
  });

export function GuessCard({ groupId }: { groupId: string }) {
  const q = useGuess(groupId, true);
  const qc = useQueryClient();
  const save = useAct((userId: string | null) => api<GuessState>(`/groups/${groupId}/guess`, { method: 'PUT', body: { userId } }), {
    silent: true,
    onSuccess: (data) => qc.setQueryData(['guess', groupId], data),
  });
  const s = q.data;
  if (!s || !s.open || s.options.length === 0) return null;
  const pick = save.isPending ? (save.variables ?? s.mine) : s.mine;
  return (
    <section className="card guess-card" aria-labelledby="guess-title">
      <p className="eyebrow">
        <Icon name="sparkle" size={14} /> {t('Игра до раскрытия')}
      </p>
      <h2 id="guess-title">{t('Угадайте своего Санту')}</h2>
      <p className="muted">
        {t('Кто, по-вашему, дарит вам подарок? Ваш выбор видите только вы. Угадали или нет — станет ясно в момент раскрытия, а лучших сыщиков покажет режим вечеринки.')}
      </p>
      <div className="guess-grid" role="radiogroup" aria-label={t('Кто ваш Санта?')}>
        {s.options.map((o) => {
          const on = pick === o.userId;
          return (
            <button
              key={o.userId}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={o.name}
              className={`guess-opt${on ? ' on' : ''}`}
              disabled={save.isPending}
              onClick={() => save.mutate(on ? null : o.userId)}
            >
              <Avatar id={o.avatar} size={48} />
              <span>{o.name}</span>
              {on && (
                <span className="guess-mark" aria-hidden="true">
                  <Icon name="check" size={14} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="guess-foot">
        {pick ? t('Догадка сохранена — её можно поменять до раскрытия.') : t('Нажмите на того, на кого думаете.')}{' '}
        <span className="muted">{t('Уже гадают: {n} из {total}', { n: s.guessed, total: s.total })}</span>
      </p>
    </section>
  );
}
