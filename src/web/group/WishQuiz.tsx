import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Wishlist } from '../../shared/api';
import { CATEGORIES, mergeList, recommend, type GiftKind } from '../../shared/gifts';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { Sheet } from '../components/Sheet';
import { GiftCard } from '../components/GiftCard';
import { CatalogFeed } from '../components/CatalogCards';
import type { CatalogItem } from '../../shared/api';
import { Icon } from '../components/Icon';

const DONT = ['сладкое', 'алкоголь', 'косметику', 'парфюм', 'свечи', 'одежду', 'кружки', 'игрушки', 'носки', 'книги'];
const CLOTHES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const STEPS = ['Интересы', 'Формат', 'Не дарить', 'Размеры', 'Готово'];

/**
 * Опросник «Заполнить вишлист за минуту»: интересы → вещи или впечатления → что не дарить → размеры.
 * В конце — идеи из каталога под бюджет группы; отмеченные уходят в вишлист, «не дарить» и размеры дописываются к уже заполненным.
 */
export function WishQuiz({ open, onClose, groupId, budget, currency, wishlist, onDone }: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  budget: number;
  currency: string;
  wishlist: Wishlist;
  onDone: () => void;
}) {
  const [step, setStep] = useState(0);
  const [interests, setInterests] = useState<string[]>([]);
  const [kind, setKind] = useState<GiftKind | 'any'>('any');
  const [dont, setDont] = useState<string[]>([]);
  const [dontOther, setDontOther] = useState('');
  const [clothes, setClothes] = useState('');
  const [shoes, setShoes] = useState('');
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  // карточки из общего каталога, отмеченные в конце опросника (id → карточка, чтобы сохранить без повторного запроса)
  const [catSel, setCatSel] = useState<Map<string, CatalogItem>>(new Map());
  const qc = useQueryClient();

  const dontText = mergeList(wishlist.dontGift, [...dont, ...dontOther.split(',')]);
  const ideas = useMemo(
    () => recommend({ interests, budget, currency, dontGift: dontText, kind, limit: 8 }),
    [interests, budget, currency, dontText, kind],
  );
  // по умолчанию отмечаем 4 идеи по очереди из разных категорий, а не первые подряд
  const sel = chosen ?? (() => {
    const picked: string[] = [];
    const pool = ideas.some((i) => i.match) ? ideas.filter((i) => i.match) : ideas;
    for (let round = 0; picked.length < 4 && round < 4; round++) {
      const seen = new Set<string>();
      for (const i of pool) {
        if (picked.length >= 4) break;
        if (seen.has(i.category.id) || picked.includes(i.id)) continue;
        if (ideas.filter((x) => x.category.id === i.category.id && picked.includes(x.id)).length > round) continue;
        seen.add(i.category.id);
        picked.push(i.id);
      }
    }
    return new Set(picked);
  })();

  const reset = () => {
    setStep(0);
    setChosen(null);
    setCatSel(new Map());
  };
  const close = () => {
    onClose();
    reset();
  };

  const save = useAct(
    async () => {
      const titles = new Set(wishlist.items.map((i) => i.title.toLowerCase()));
      for (const r of ideas.filter((i) => sel.has(i.id) && !titles.has(i.title.toLowerCase()))) {
        await api(`/groups/${groupId}/wishlist/items`, { body: { title: r.title, comment: r.why, price: r.priceMax, currency } });
      }
      for (const it of catSel.values()) {
        if (titles.has(it.title.toLowerCase())) continue;
        await api(`/groups/${groupId}/wishlist/items`, { body: { title: it.title.slice(0, 120), url: it.url, imageUrl: it.imageUrl, price: it.price, currency: it.currency } });
      }
      const sizes = mergeList(wishlist.sizes, [clothes && `одежда ${clothes}`, shoes && `обувь ${shoes}`].filter(Boolean) as string[]);
      if (dontText !== wishlist.dontGift || sizes !== wishlist.sizes) {
        const r = await api<Wishlist>(`/groups/${groupId}/wishlist/meta`, { method: 'PUT', body: { dontGift: dontText.slice(0, 1000), sizes: sizes.slice(0, 300) } });
        qc.setQueryData(['wishlist', groupId], r);
      }
    },
    {
      invalidate: [['wishlist', groupId]],
      onSuccess: () => {
        onDone();
        close();
      },
    },
  );

  const toggle = <T,>(list: T[], set: (v: T[]) => void, v: T) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const last = step === STEPS.length - 1;

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Вишлист за минуту"
      footer={
        <div className="row-btns">
          {step > 0 && (
            <button className="btn btn-ghost-paper" onClick={() => setStep(step - 1)} disabled={save.isPending}>
              Назад
            </button>
          )}
          {last ? (
            <button className="btn btn-primary" onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? 'Сохраняем…' : sel.size + catSel.size ? `В вишлист: ${sel.size + catSel.size}` : 'Сохранить ответы'}
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => setStep(step + 1)}>
              {step === 0 && !interests.length ? 'Дальше без интересов' : 'Дальше'}
            </button>
          )}
        </div>
      }
    >
      <div className="quiz">
        <ol className="quiz-steps" aria-label={`Шаг ${step + 1} из ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
              <span>{s}</span>
            </li>
          ))}
        </ol>

        {step === 0 && (
          <section className="stack-sm">
            <h3>Чем вы увлекаетесь?</h3>
            <p className="muted small">Отметьте всё, что откликается, — Санта увидит идеи под ваши интересы.</p>
            <div className="pick-grid">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`pick ${interests.includes(c.id) ? 'on' : ''}`}
                  style={{ ['--tint' as string]: c.tint }}
                  aria-pressed={interests.includes(c.id)}
                  onClick={() => toggle(interests, setInterests, c.id)}
                >
                  <span aria-hidden="true">{c.emoji}</span> {c.title}
                </button>
              ))}
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="stack-sm">
            <h3>Что вам приятнее получить?</h3>
            <div className="choice-list">
              {([
                ['thing', '🎁', 'Вещь', 'Что-то, чем буду пользоваться'],
                ['experience', '🎟️', 'Впечатление', 'Мастер-класс, концерт, спа'],
                ['any', '✨', 'И то и другое', 'Удивите меня'],
              ] as const).map(([k, e, t, d]) => (
                <button key={k} type="button" className={`choice ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  <span className="choice-emoji" aria-hidden="true">{e}</span>
                  <span className="choice-text">
                    <strong>{t}</strong>
                    <small>{d}</small>
                  </span>
                  {kind === k && <Icon name="check" />}
                </button>
              ))}
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="stack-sm">
            <h3>Что точно не дарить?</h3>
            <p className="muted small">Аллергии, то, чего и так много, то, что не любите.</p>
            <div className="pick-grid">
              {DONT.map((d) => (
                <button key={d} type="button" className={`pick pick-no ${dont.includes(d) ? 'on' : ''}`} aria-pressed={dont.includes(d)} onClick={() => toggle(dont, setDont, d)}>
                  {dont.includes(d) ? '✕ ' : ''}{d}
                </button>
              ))}
            </div>
            <label className="field">
              <span>Своё (через запятую)</span>
              <input className="input" value={dontOther} maxLength={200} onChange={(e) => setDontOther(e.target.value)} placeholder="Например, орехи — аллергия" />
            </label>
          </section>
        )}

        {step === 3 && (
          <section className="stack-sm">
            <h3>Размеры</h3>
            <p className="muted small">Если подарят одежду или обувь — чтобы не гадать.</p>
            <div className="field">
              <span>Одежда</span>
              <div className="seg seg-fill" role="group" aria-label="Размер одежды">
                {CLOTHES.map((s) => (
                  <button key={s} type="button" className={clothes === s ? 'sel' : ''} onClick={() => setClothes(clothes === s ? '' : s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              <span>Обувь</span>
              <input className="input" inputMode="numeric" maxLength={4} value={shoes} onChange={(e) => setShoes(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Например, 39" />
            </label>
          </section>
        )}

        {last && (
          <section className="stack-sm">
            <h3>Вот что можно попросить</h3>
            <p className="muted small">Под бюджет группы{interests.length ? ' и ваши интересы' : ''}. Отметьте, что добавить, — потом всё можно поправить.</p>
            {ideas.length === 0 && <p className="notice notice-warn">Под эти ответы в каталоге ничего не нашлось — ответы всё равно сохраним.</p>}
            <ul className="quiz-ideas">
              {ideas.map((r) => {
                const on = sel.has(r.id);
                return (
                  <li key={r.id}>
                    <label className={`quiz-idea ${on ? 'on' : ''}`}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const s = new Set(sel);
                          if (on) s.delete(r.id);
                          else s.add(r.id);
                          setChosen(s);
                        }}
                      />
                      <GiftCard r={r} currency={currency} compact />
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="stack-sm quiz-catalog">
              <h3>Из каталога</h3>
              <p className="muted small">Настоящие товары со ссылкой и ценой — их проверили кураторы.</p>
              <CatalogFeed
                tags={interests}
                budget={budget}
                currency={currency}
                dontGift={dontText}
                limit={6}
                compact
                hideWhenEmpty
                renderAction={(it) => {
                  const on = catSel.has(it.id);
                  return (
                    <button
                      type="button"
                      className={`btn btn-sm ${on ? 'btn-gold' : 'btn-primary'}`}
                      aria-pressed={on}
                      aria-label={on ? `Убрать из вишлиста: ${it.title}` : `Добавить в вишлист: ${it.title}`}
                      onClick={() =>
                        setCatSel((m) => {
                          const n = new Map(m);
                          if (on) n.delete(it.id);
                          else n.set(it.id, it);
                          return n;
                        })
                      }
                    >
                      {on ? <><Icon name="check" size={16} /> Выбрано</> : <><Icon name="plus" size={16} /> В вишлист</>}
                    </button>
                  );
                }}
              />
            </div>
            {(dont.length > 0 || dontOther || clothes || shoes) && (
              <p className="notice notice-info small">
                Также сохраним: {[dont.length || dontOther ? 'что не дарить' : '', clothes || shoes ? 'размеры' : ''].filter(Boolean).join(' и ')}.
              </p>
            )}
          </section>
        )}
      </div>
    </Sheet>
  );
}
