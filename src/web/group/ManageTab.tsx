import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { GroupDetail } from '../../shared/api';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { amountInput, dateInput, dateRu, dateTimeRu, isoToDateTime, localInputToIso, plural } from '../lib/format';
import { DatePicker, TimePicker } from '../components/DatePicker';
import { RevealTimeField, revealIso, sameReveal, type RevealTimeState } from '../components/RevealTimeField';
import { Switch } from '../components/Ui';
import { Icon } from '../components/Icon';
import { ConfirmSheet, Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { Exclusions } from './Exclusions';
import { DrawBlock } from './DrawBlock';
import { ProgressBlock } from './ProgressBlock';
import { t } from '../i18n';


function EditGroup({ detail, open, onClose }: { detail: GroupDetail; open: boolean; onClose: () => void }) {
  const g = detail.group;
  const drawn = g.status !== 'open';
  const [name, setName] = useState(g.name);
  const [budget, setBudget] = useState(String(g.budget));
  const [drawDate, setDrawDate] = useState(isoToDateTime(g.drawAt).date);
  const [drawTime, setDrawTime] = useState(isoToDateTime(g.drawAt).time);
  const [exchangeDate, setExchangeDate] = useState(g.exchangeDate);
  const [autoDraw, setAutoDraw] = useState(g.autoDraw);
  const initReveal = (): RevealTimeState => ({ custom: g.revealAtCustom, ...(({ date, time }) => ({ date, time }))(isoToDateTime(g.revealAt)) });
  const [reveal, setReveal] = useState<RevealTimeState>(initReveal);
  useEffect(() => {
    if (open) {
      setName(g.name);
      setBudget(String(g.budget));
      setDrawDate(isoToDateTime(g.drawAt).date);
      setDrawTime(isoToDateTime(g.drawAt).time);
      setExchangeDate(g.exchangeDate);
      setAutoDraw(g.autoDraw);
      setReveal(initReveal());
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps -- форму сбрасываем только при открытии, а не при каждом обновлении группы
  const save = useAct(
    () =>
      api(`/groups/${g.id}`, {
        method: 'PATCH',
        // После жеребьёвки сервер разрешает менять только дату вручения.
        body: {
          ...(drawn ? { exchangeDate } : { name: name.trim(), budget: Number(budget) || 0, exchangeDate, drawAt: localInputToIso(`${drawDate}T${drawTime}`), autoDraw }),
          // время раскрытия шлём, только если его меняли (null — вернуть «12:00 дня вручения»)
          ...(sameReveal(reveal, initReveal()) ? {} : { revealAt: revealIso(reveal) }),
        },
      }),
    { invalidate: [['group', g.id], ['groups']], onSuccess: onClose },
  );
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Параметры группы')}
      footer={
        <button className="btn btn-primary btn-block" disabled={!name.trim() || !exchangeDate || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? t('Сохраняем…') : t('Сохранить')}
        </button>
      }
    >
      <div className="stack-sm">
        <label className="field">
          <span>{t('Название')}</span>
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('Бюджет, ₸')}</span>
          <input className="input" inputMode="numeric" value={budget} onChange={(e) => setBudget(amountInput(e.target.value, budget))} />
          {/* 0 и пустое поле сервер понимает как «без лимита» — говорим об этом, а не сохраняем молча */}
          {!(Number(budget) > 0) && <small className="muted">{t('Пусто или 0 — без лимита бюджета')}</small>}
        </label>
        <div className="field">
          <span>{t('Дата вручения')}</span>
          <DatePicker value={exchangeDate} onChange={setExchangeDate} min={drawn ? dateInput(new Date()) : drawDate} label={t('Дата вручения')} />
        </div>
        {g.status !== 'revealed' && <RevealTimeField value={reveal} onChange={setReveal} exchangeDate={exchangeDate} minDate={drawn ? dateInput(new Date()) : drawDate} drawLocal={drawn ? undefined : `${drawDate}T${drawTime}`} />}
        {!drawn && (
          <>
            <div className="field">
              <span>{t('Дата жеребьёвки')}</span>
              <DatePicker
                value={drawDate}
                onChange={(v) => {
                  setDrawDate(v);
                  if (exchangeDate < v) setExchangeDate(v);
                }}
                label={t('Дата жеребьёвки')}
              />
            </div>
            <div className="field">
              <span>{t('Время жеребьёвки')}</span>
              <TimePicker value={drawTime} onChange={setDrawTime} label={t('Время жеребьёвки')} minTime={drawDate === dateInput(new Date()) ? new Date().toTimeString().slice(0, 5) : undefined} />
            </div>
            <Switch checked={autoDraw} onChange={setAutoDraw} label={t('Автожеребьёвка')} hint={t('Пройдёт сама в назначенное время')} />
          </>
        )}
      </div>
    </Sheet>
  );
}

export function ManageTab({ detail }: { detail: GroupDetail }) {
  const g = detail.group;
  const nav = useNavigate();
  const toast = useToast();
  const open = g.status === 'open';
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const [undo, setUndo] = useState(false);
  const goneCount = detail.members.filter((m) => m.gone).length;
  const qc = useQueryClient();
  const cancel = useAct(() => api<GroupDetail>(`/groups/${g.id}/draw/cancel`, { method: 'POST' }), {
    invalidate: [['group', g.id], ['groups']],
    onSuccess: () => {
      // получателя больше нет: убираем из кеша, а не перезапрашиваем (перезапрос до обновления группы даёт 404)
      qc.removeQueries({ queryKey: ['recipient', g.id] });
      setUndo(false);
      toast(t('Жеребьёвка отменена — группа снова открыта'));
    },
  });

  const remind = useAct(() => api(`/groups/${g.id}/remind`, { method: 'POST' }), {
    onSuccess: () => toast(t('Напомнили всем')),
    errors: { rate_limited: t('Напоминали совсем недавно — повторить можно через 10 минут') },
  });
  const remove = useAct(() => api(`/groups/${g.id}`, { method: 'DELETE' }), {
    invalidate: [['groups']],
    onSuccess: () => nav('/'),
  });

  return (
    <div className="stack">
      <section className="card stack-sm">
        <div className="card-head">
          <h2>{t('Параметры')}</h2>
          <button className="btn btn-ghost-paper btn-sm" onClick={() => setEdit(true)}>
            <Icon name="edit" size={16} /> {t('Изменить')}
          </button>
        </div>
        <ul className="facts">
          <li>
            <span>{t('Вручение')}</span>
            <strong>{dateRu(g.exchangeDate)}</strong>
          </li>
          <li>
            <span>{t('Раскрытие')}</span>
            <strong>{dateTimeRu(g.revealAt, g.tz)}</strong>
          </li>
          <li>
            <span>{t('Автожеребьёвка')}</span>
            <strong>{g.autoDraw ? t('включена') : t('выключена')}</strong>
          </li>
        </ul>
      </section>

      {open && <Exclusions detail={detail} />}
      {open && <DrawBlock detail={detail} />}

      {!open && (
        <ProgressBlock
          id={g.id}
          bots={detail.members.filter((m) => m.isBot && !m.gone).length}
          remind={
            g.status === 'drawn' ? (
              <div className="progress-remind">
                <button className="btn btn-gold btn-sm" onClick={() => remind.mutate()} disabled={remind.isPending}>
                  <Icon name="bell" size={16} /> {t('Напомнить всем')}
                </button>
                <small>{t('Отправим всем участникам напоминание о дате вручения и подарках.')}</small>
              </div>
            ) : null
          }
        />
      )}

      {g.status === 'drawn' && (
        <section className={`card stack-sm ${goneCount ? 'card-alert' : ''}`}>
          <h2>{t('Провести жеребьёвку заново')}</h2>
          {goneCount > 0 ? (
            <p className="notice notice-warn">
              {goneCount === 1
                ? t('Один участник удалил аккаунт — кто-то остался без Санты. Отмените жеребьёвку и проведите её снова без ушедших.')
                : t('Удалили аккаунт: {goneCount} {unit} — кто-то остался без Санты. Отмените жеребьёвку и проведите её снова без ушедших.', { goneCount, unit: plural(goneCount, 'участник', 'участника', 'участников') })}
            </p>
          ) : (
            <p className="muted">{t('Если кто-то ушёл или нужно добавить человека — отмените жеребьёвку. Группа снова откроется для вступления.')}</p>
          )}
          <button className="btn btn-ghost-paper btn-block" onClick={() => setUndo(true)}>
            {t('Отменить жеребьёвку')}
          </button>
        </section>
      )}

      {(open || g.status === 'revealed') && (
        <div className="danger-zone">
          <button className="btn btn-link-danger" onClick={() => setDel(true)}>
            {t('Удалить группу')}
          </button>
        </div>
      )}
      <EditGroup detail={detail} open={edit} onClose={() => setEdit(false)} />
      <ConfirmSheet
        open={undo}
        onClose={() => setUndo(false)}
        title={t('Отменить жеребьёвку?')}
        confirmLabel={t('Отменить жеребьёвку')}
        danger
        busy={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      >
        <p>{t('Текущие пары, анонимные чаты и отметки «купил» и «получил» удалятся. Ушедшие участники уйдут из группы. Всем придёт уведомление, что будут новые пары.')}</p>
        <p>{t('Вы по-прежнему не узнаете, кто кому дарил.')}</p>
      </ConfirmSheet>
      <ConfirmSheet
        open={del}
        onClose={() => setDel(false)}
        title={t('Удалить группу?')}
        confirmLabel={t('Удалить')}
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
      >
        <p>{t('Группа «{name}» исчезнет у всех участников вместе с вишлистами. Это нельзя отменить.', { name: g.name })}</p>
      </ConfirmSheet>
    </div>
  );
}
