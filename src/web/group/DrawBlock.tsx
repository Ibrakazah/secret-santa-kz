import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DrawCheck, GroupDetail } from '../../shared/api';
import { api, ApiError } from '../lib/api';
import { useAct } from '../lib/hooks';
import { ConfirmSheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { startDrawShuffle } from '../components/DrawShuffle';
import { t } from '../i18n';

type Blockers = { userId: string; name: string }[];

/** Запуск жеребьёвки с подтверждением. Используется и в «Управлении», и на вкладке «Участники». */
export function useDrawAction(detail: GroupDetail, onFail: (e: unknown) => void) {
  const id = detail.group.id;
  const toast = useToast();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const n = detail.members.filter((m) => !m.gone).length;
  // при открытии подтверждения — сухой прогон: предупреждение organizer_hint должно дойти до того, кто жмёт кнопку
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!confirm) return;
    let alive = true;
    api<DrawCheck>(`/groups/${id}/draw/check`, { method: 'POST' })
      .then((r) => alive && setHint(r.ok && r.warning === 'organizer_hint'))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [confirm, id]);
  const draw = useAct(() => api<GroupDetail>(`/groups/${id}/draw`, { method: 'POST' }), {
    invalidate: [['group', id], ['groups']],
    silent: true,
    errors: { already_drawn: t('Жеребьёвка уже прошла') },
    onSuccess: () => {
      setConfirm(false);
      // тасовка конвертов поверх экрана, тост — после неё (слой живёт в оболочке и переживает перерисовку вкладки)
      startDrawShuffle(
        detail.members.filter((m) => !m.gone).map((m) => m.avatar),
        () => {
          // после тасовки сразу к снежному шару: следующий шаг всегда «узнать, кому дарю»
          toast(t('Пары готовы — встряхните шар'));
          nav(`/g/${id}/give`);
        },
      );
    },
    onError: (e) => {
      setConfirm(false);
      onFail(e);
    },
  });
  const sheet = (
    <ConfirmSheet open={confirm} onClose={() => setConfirm(false)} title={t('Провести жеребьёвку?')} confirmLabel={t('Провести')} busy={draw.isPending} onConfirm={() => draw.mutate()}>
      <p>{t('Пары определятся прямо сейчас. После жеребьёвки в группу уже не вступить; отменить её можно до раскрытия во вкладке «Управление», но тогда все пары и чаты удалятся.')}</p>
      {n === 3 && <p className="notice notice-warn">{t('В группе из 3 человек пары легко вычислить — лучше 4 и больше.')}</p>}
      {hint && n > 3 && (
        <p className="notice notice-warn">
          {t('С такими исключениями вы, зная своего получателя, сможете догадаться о части чужих пар. Чтобы сохранить тайну, позовите ещё людей или уберите часть исключений.')}
        </p>
      )}
      {detail.members.some((m) => m.isBot && !m.gone) && (
        <p className="notice notice-warn">
          {t('В группе есть боты ({n}). Они участвуют наравне со всеми: кому-то из людей Сантой может выпасть бот, а кто-то будет дарить боту. Для настоящего обмена подарками уберите ботов во вкладке «Участники».', { n: detail.members.filter((m) => m.isBot && !m.gone).length })}
        </p>
      )}
    </ConfirmSheet>
  );
  return { confirm, setConfirm, draw, sheet };
}

export function DrawBlock({ detail }: { detail: GroupDetail }) {
  const id = detail.group.id;
  const toast = useToast();
  const [res, setRes] = useState<DrawCheck | null>(null);
  const [failBlockers, setFailBlockers] = useState<Blockers | null>(null);
  const n = detail.members.filter((m) => !m.gone).length;

  useEffect(() => {
    const reset = () => {
      setRes(null);
      setFailBlockers(null);
    };
    window.addEventListener('santa:exclusions-changed', reset);
    return () => window.removeEventListener('santa:exclusions-changed', reset);
  }, []);
  useEffect(() => {
    setRes(null);
  }, [n]);

  const check = useAct(() => api<DrawCheck>(`/groups/${id}/draw/check`, { method: 'POST' }), {
    onSuccess: (r) => {
      setRes(r);
      setFailBlockers(null);
    },
  });
  const action = useDrawAction(detail, (e) => {
    if (e instanceof ApiError && e.code === 'draw_impossible') {
      const b = (e.details as { blockers?: Blockers } | undefined)?.blockers;
      setFailBlockers(b ?? []);
      setRes(null);
    } else if (e instanceof ApiError && e.code === 'too_few_members') {
      setRes({ ok: false, reason: 'too_few', blockers: [] });
    } else {
      toast(e instanceof ApiError ? e.message : t('Не получилось'), 'error');
    }
  });

  return (
    <section className="card stack-sm">
      <h2>{t('Жеребьёвка')}</h2>
      <p className="muted">
        {t('Каждый подарит одному и получит от одного. Результат увидит только сам даритель — даже вы не узнаете чужие пары.')}
      </p>

      {res?.ok && !res.warning && <p className="notice notice-ok">{t('Всё в порядке: жеребьёвка возможна.')}</p>}
      {res?.ok && res.warning === 'small_group' && (
        <p className="notice notice-warn">
          <strong>{t('Жеребьёвка возможна, но…')}</strong> {t('в группе из 3 пары легко вычислить, лучше 4+.')}
        </p>
      )}
      {res?.ok && res.warning === 'organizer_hint' && (
        <p className="notice notice-warn">
          <strong>{t('Жеребьёвка возможна, но…')}</strong> {t('с такими исключениями и таким числом людей вы, зная своего получателя, сможете догадаться о части чужих пар. Чтобы сохранить тайну, позовите ещё людей или уберите часть исключений.')}
        </p>
      )}
      {/* итог «Проверить без запуска» появляется без перехода — объявляем его скринридеру (отказы ниже — role="alert") */}
      <span className="sr-only" role="status">
        {/* на время повторной проверки — пусто, чтобы тот же итог объявился снова */}
        {check.isPending || !res?.ok
          ? ''
          : res.warning === 'small_group'
            ? `${t('Жеребьёвка возможна, но…')} ${t('в группе из 3 пары легко вычислить, лучше 4+.')}`
            : res.warning === 'organizer_hint'
              ? `${t('Жеребьёвка возможна, но…')} ${t('с такими исключениями и таким числом людей вы, зная своего получателя, сможете догадаться о части чужих пар. Чтобы сохранить тайну, позовите ещё людей или уберите часть исключений.')}`
              : t('Всё в порядке: жеребьёвка возможна.')}
      </span>
      {res && !res.ok && (
        <div className="notice notice-no" role="alert">
          {res.reason === 'too_few' ? (
            <strong>{t('Нужно минимум 3 участника.')}</strong>
          ) : (
            <>
              <strong>
                {res.reason === 'too_constrained'
                  ? t('Исключений так много, что пары почти предопределены — по ним можно было бы вычислить, кто кому дарит.')
                  : t('С такими исключениями жеребьёвка невозможна.')}
              </strong>
              {res.blockers.length > 0 && (
                <p>
                  {t('Не хватает вариантов для:')} <b>{res.blockers.map((b) => b.name).join(', ')}</b>. {t('Уберите часть исключений или позовите ещё людей.')}
                </p>
              )}
            </>
          )}
        </div>
      )}
      {failBlockers && (
        <div className="notice notice-no" role="alert">
          <strong>{t('Жеребьёвка невозможна.')}</strong>
          {failBlockers.length > 0 && <p>{t('Не хватает вариантов для:')} <b>{failBlockers.map((b) => b.name).join(', ')}</b>.</p>}
        </div>
      )}

      <div className="row-btns">
        <button className="btn btn-ghost-paper" onClick={() => check.mutate()} disabled={check.isPending} title={t('Проверить, что пары с учётом исключений возможны, — без запуска жеребьёвки')}>
          {check.isPending ? t('Проверяем…') : t('Проверить без запуска')}
        </button>
        <button className="btn btn-primary" onClick={() => action.setConfirm(true)} disabled={n < 3}>
          {t('Провести жеребьёвку')}
        </button>
      </div>
      {n < 3 && <small className="muted">{t('Осталось: минимум 3 участника — позовите ещё {n}.', { n: 3 - n })}</small>}
      {action.sheet}
    </section>
  );
}
