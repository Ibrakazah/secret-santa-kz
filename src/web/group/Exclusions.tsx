import { useState } from 'react';
import type { ExclusionsBody, GroupDetail, Member } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useExclusions } from '../lib/hooks';
import { Avatar } from '../components/Avatar';
import { Spinner } from '../components/Ui';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { t } from '../i18n';

const keyOf = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function dedupe(pairs: [string, string][]) {
  const seen = new Set<string>();
  const out: [string, string][] = [];
  for (const [a, b] of pairs) {
    if (a === b) continue;
    const k = keyOf(a, b);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([a, b]);
  }
  return out;
}

export function Exclusions({ detail }: { detail: GroupDetail }) {
  const id = detail.group.id;
  const members = detail.members.filter((m) => !m.gone);
  const byId = new Map(detail.members.map((m) => [m.userId, m]));
  const q = useExclusions(id, true);
  const [mode, setMode] = useState<null | 'pair' | 'family'>(null);
  const [pairSel, setPairSel] = useState<[string, string]>(['', '']);
  const [famSel, setFamSel] = useState<string[]>([]);

  const put = useAct((pairs: [string, string][]) => api<ExclusionsBody>(`/groups/${id}/exclusions`, { method: 'PUT', body: { pairs } }), {
    onSuccess: (r) => {
      setMode(null);
      setPairSel(['', '']);
      setFamSel([]);
      // сбрасываем старый результат проверки
      window.dispatchEvent(new CustomEvent('santa:exclusions-changed'));
      q.refetch();
      void r;
    },
  });

  const current = (q.data?.pairs ?? []).filter(([a, b]) => byId.has(a) && byId.has(b));
  const add = (extra: [string, string][]) => put.mutate(dedupe([...(q.data?.pairs ?? []), ...extra]));
  const remove = (a: string, b: string) => put.mutate((q.data?.pairs ?? []).filter(([x, y]) => keyOf(x, y) !== keyOf(a, b)));

  const familyPairs = (ids: string[]) => {
    const out: [string, string][] = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.push([ids[i], ids[j]]);
    return out;
  };

  return (
    <section className="card stack-sm">
      <h2>{t('Кто кому не дарит')}</h2>
      <p className="muted">{t('Например, пары и семьи. Эти люди не вытянут друг друга.')}</p>
      {q.isPending ? (
        <Spinner />
      ) : current.length === 0 ? (
        <p className="notice notice-info">{t('Исключений нет — жеребьёвка пройдёт среди всех.')}</p>
      ) : (
        <ul className="pairs">
          {current.map(([a, b]) => (
            <li key={keyOf(a, b)}>
              <span className="pair-who">
                <Avatar id={byId.get(a)!.avatar} size={30} /> {byId.get(a)!.name}
              </span>
              <span aria-label={t('не дарят друг другу')}>↔</span>
              <span className="pair-who">
                <Avatar id={byId.get(b)!.avatar} size={30} /> {byId.get(b)!.name}
              </span>
              <button className="icon-btn dark" aria-label={t('Убрать исключение')} onClick={() => remove(a, b)} disabled={put.isPending}>
                <Icon name="x" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row-btns">
        <button className="btn btn-ghost-paper" onClick={() => setMode('pair')} disabled={members.length < 2}>
          {t('Добавить пару')}
        </button>
        <button className="btn btn-ghost-paper" onClick={() => setMode('family')} disabled={members.length < 3}>
          {t('Добавить семью')}
        </button>
      </div>

      <Sheet
        open={mode === 'pair'}
        onClose={() => setMode(null)}
        title={t('Добавить пару')}
        footer={
          <button
            className="btn btn-primary btn-block"
            disabled={!pairSel[0] || !pairSel[1] || pairSel[0] === pairSel[1] || put.isPending}
            onClick={() => add([[pairSel[0], pairSel[1]]])}
          >
            {t('Добавить')}
          </button>
        }
      >
        <div className="stack-sm">
          <p>{t('Выберите двоих, кто не должен дарить друг другу.')}</p>
          {[0, 1].map((i) => (
            <label key={i} className="field">
              <span>{i === 0 ? t('Первый') : t('Второй')}</span>
              <select
                className="input"
                value={pairSel[i]}
                onChange={(e) => {
                  const n: [string, string] = [...pairSel] as [string, string];
                  n[i] = e.target.value;
                  setPairSel(n);
                }}
              >
                <option value="">{t('— выберите —')}</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </Sheet>

      <Sheet
        open={mode === 'family'}
        onClose={() => setMode(null)}
        title={t('Добавить семью')}
        footer={
          <button
            className="btn btn-primary btn-block"
            disabled={famSel.length < 2 || put.isPending}
            onClick={() => add(familyPairs(famSel))}
          >
            {famSel.length >= 2 ? t('Добавить ({length} пар)', { length: familyPairs(famSel).length }) : t('Выберите минимум двоих')}
          </button>
        }
      >
        <div className="stack-sm">
          <p>{t('Отметьте всех членов семьи: никто из них не вытянет другого.')}</p>
          <ul className="check-list">
            {members.map((m: Member) => {
              const on = famSel.includes(m.userId);
              return (
                <li key={m.userId}>
                  <label className={`check-row ${on ? 'on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => setFamSel((s) => (on ? s.filter((x) => x !== m.userId) : [...s, m.userId]))}
                    />
                    <Avatar id={m.avatar} size={36} />
                    <span>{m.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      </Sheet>
    </section>
  );
}
