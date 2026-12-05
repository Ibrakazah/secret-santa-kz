import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Wishlist } from '../../shared/api';
import { CATEGORIES, mergeList, type GiftKind } from '../../shared/gifts';
import type { SuggestedIdea } from '../../shared/ideaTemplates';
import type { InterestAnswers, InterestDetails } from '../../shared/quiz';
import { api } from '../lib/api';
import { useAct } from '../lib/hooks';
import { Sheet } from '../components/Sheet';
import { QuizPicks } from '../components/QuizPicks';
import { fitsBudget, notBanned, useCatalogFeed } from '../lib/catalog';
import type { CatalogItem } from '../../shared/api';
import { Icon } from '../components/Icon';
import { CategoryGlyph } from '../components/GiftCard';
import { Illu, type IlluName } from '../components/Illustrations';
import { InterestDetailsForm, answeredCount, interestsWithQuestions } from '../components/GiftQuestions';
import { useIdeaSuggestions } from '../components/GiftSuggest';

import { t } from '../i18n';
const sortKeys = (d: InterestDetails): InterestDetails => Object.fromEntries(Object.keys(d).sort().map((k) => [k, d[k]]));
const DONT = [t('сладкое'), t('алкоголь'), t('косметику'), t('парфюм'), t('свечи'), t('одежду'), t('кружки'), t('игрушки'), t('носки'), t('книги')];
const CLOTHES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
type StepId = 'interests' | 'details' | 'kind' | 'dont' | 'sizes' | 'done';
const STEP_LABEL: Record<StepId, string> = { interests: t('Интересы'), details: t('Детали'), kind: t('Формат'), dont: t('Не дарить'), sizes: t('Размеры'), done: t('Подборка') };
const SCENE: Partial<Record<StepId, IlluName>> = { interests: 'quiz-1', kind: 'quiz-2', dont: 'quiz-3', sizes: 'quiz-4' };

/**
 * Опросник «Заполнить вишлист за минуту»: интересы → уточнения по каждому интересу → вещи или впечатления → что не дарить → размеры.
 * Шаг «Подробнее» пропускается, если интересов нет. В конце — конкретные идеи по ответам и товары из каталога под бюджет группы;
 * отмеченные уходят в вишлист, «не дарить» и размеры дописываются к уже заполненным, ответы уточнений сохраняются в interestDetails.
 */
export function WishQuiz({ open, onClose, groupId, budget, currency, wishlist, onDone }: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  budget: number;
  currency: string;
  wishlist: Wishlist;
  /** count — сколько желаний положили в вишлист */
  onDone: (count: number) => void;
}) {
  const [step, setStep] = useState(0);
  const [interests, setInterests] = useState<string[]>([]);
  const [details, setDetails] = useState<InterestDetails>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [kind, setKind] = useState<GiftKind | 'any'>('any');
  const [dont, setDont] = useState<string[]>([]);
  const [dontOther, setDontOther] = useState('');
  const [clothes, setClothes] = useState('');
  const [shoes, setShoes] = useState('');
  // выбранные конкретные идеи (id → идея, чтобы выбор не потерялся, если подборка обновится ответом сервера); null — выбор по умолчанию
  const [picked, setPicked] = useState<Map<string, SuggestedIdea> | null>(null);
  // карточки из общего каталога, отмеченные в конце опросника (id → карточка, чтобы сохранить без повторного запроса)
  const [catSel, setCatSel] = useState<Map<string, CatalogItem>>(new Map());
  const qc = useQueryClient();

  const detailInterests = interestsWithQuestions(interests);
  const stepIds: StepId[] = useMemo(
    () => ['interests', ...(detailInterests.length ? (['details'] as const) : []), 'kind', 'dont', 'sizes', 'done'],
    [detailInterests.length],
  );
  const stepId = stepIds[Math.min(step, stepIds.length - 1)];
  const lastStep = stepId === 'done';

  // при открытии подставляем то, что человек уже отвечал раньше
  const seeded = useRef(false);
  useEffect(() => {
    if (!open) {
      seeded.current = false;
      return;
    }
    if (seeded.current) return;
    seeded.current = true;
    const old = wishlist.interestDetails ?? {};
    const ids = Object.keys(old).filter((id) => CATEGORIES.some((c) => c.id === id));
    if (ids.length) {
      setInterests(ids);
      setDetails(old);
    }
  }, [open, wishlist.interestDetails]);

  const dontText = mergeList(wishlist.dontGift, [...dont, ...dontOther.split(',')]);
  const cleanDetails: InterestDetails = useMemo(() => Object.fromEntries(interests.map((id) => [id, details[id] ?? {}])), [interests, details]);
  const { ideas } = useIdeaSuggestions({ interests, details: cleanDetails, budget, currency, dontGift: dontText, kind, limit: 12, enabled: open && lastStep });
  const feed = useCatalogFeed({ tags: interests, budget, currency, limit: 12, enabled: open && lastStep });
  const products = useMemo(
    () => (feed.data?.pages.flatMap((p) => p.items) ?? []).filter((i) => fitsBudget(i, budget, currency) && notBanned(i, dontText)),
    [feed.data, budget, currency, dontText],
  );
  const catalogEmpty = !feed.isPending && !products.length && !feed.hasNextPage;
  // общие идеи по умолчанию не отмечаем; если каталог пуст — отмечаем 4 из разных интересов (конкретные первыми), чтобы не уйти с пустым вишлистом
  const selIdeas: SuggestedIdea[] = picked ? [...picked.values()] : (() => {
    const out: SuggestedIdea[] = [];
    if (!catalogEmpty) return out;
    for (let round = 0; out.length < 4 && round < 4; round++) {
      const seen = new Set<string>();
      for (const i of ideas) {
        if (out.length >= 4) break;
        if (seen.has(i.interest) || out.includes(i)) continue;
        if (out.filter((x) => x.interest === i.interest).length > round) continue;
        seen.add(i.interest);
        out.push(i);
      }
    }
    return out;
  })();
  const sel = new Set(selIdeas.map((i) => i.id));

  // Sheet перезапускает эффект (и возвращает фокус на диалог) при каждой смене onClose, поэтому close должен быть стабильным,
  // иначе после каждого введённого символа поле теряет фокус.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const close = useCallback(() => {
    onCloseRef.current();
    setStep(0);
    setPicked(null);
    setCatSel(new Map());
  }, []);

  const save = useAct(
    async () => {
      const titles = new Set(wishlist.items.map((i) => i.title.toLowerCase()));
      for (const r of selIdeas.filter((i) => !titles.has(i.title.toLowerCase()))) {
        await api(`/groups/${groupId}/wishlist/items`, { body: { title: r.title.slice(0, 120), comment: r.why, price: r.priceMax, currency: 'KZT' } });
      }
      for (const it of catSel.values()) {
        if (titles.has(it.title.toLowerCase())) continue;
        await api(`/groups/${groupId}/wishlist/items`, { body: { title: it.title.slice(0, 120), url: it.url, imageUrl: it.imageUrl, price: it.price, currency: it.currency } });
      }
      const sizes = mergeList(wishlist.sizes, [clothes && t('одежда {clothes}', { clothes }), shoes && t('обувь {shoes}', { shoes })].filter(Boolean) as string[]);
      const detailsChanged = JSON.stringify(sortKeys(cleanDetails)) !== JSON.stringify(sortKeys(wishlist.interestDetails ?? {}));
      if (dontText !== wishlist.dontGift || sizes !== wishlist.sizes || detailsChanged) {
        const r = await api<Wishlist>(`/groups/${groupId}/wishlist/meta`, {
          method: 'PUT',
          body: { dontGift: dontText.slice(0, 1000), sizes: sizes.slice(0, 300), ...(detailsChanged ? { interestDetails: cleanDetails } : {}) },
        });
        qc.setQueryData(['wishlist', groupId], r);
      }
    },
    {
      invalidate: [['wishlist', groupId]],
      onSuccess: () => {
        onDone(sel.size + catSel.size);
        close();
      },
    },
  );

  const toggle = <T,>(list: T[], set: (v: T[]) => void, v: T) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const last = lastStep;
  const go = (delta: number) => {
    const n = Math.max(0, Math.min(stepIds.length - 1, step + delta));
    // открываем первый блок уточнений, если текущий не из выбранных
    if (stepIds[n] === 'details' && (!openId || !detailInterests.includes(openId))) setOpenId(detailInterests[0] ?? null);
    setStep(n);
  };
  const answered = detailInterests.reduce((n, id) => n + answeredCount(details[id]), 0);

  return (
    <Sheet
      open={open}
      onClose={close}
      title={t('Вишлист за минуту')}
      footer={
        <div className="row-btns">
          {step > 0 && (
            <button className="btn btn-ghost-paper" onClick={() => go(-1)} disabled={save.isPending}>
              {t('Назад')}
            </button>
          )}
          {last ? (
            <button className="btn btn-primary" onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? t('Сохраняем…') : sel.size + catSel.size ? t('В вишлист: {n}', { n: sel.size + catSel.size }) : t('Сохранить ответы')}
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => go(1)}>
              {stepId === 'interests' && !interests.length ? t('Дальше без интересов') : stepId === 'details' && !answered ? t('Пропустить') : t('Дальше')}
            </button>
          )}
        </div>
      }
    >
      <div className="quiz">
        <ol className="quiz-steps" style={{ gridTemplateColumns: `repeat(${stepIds.length}, 1fr)` }} aria-label={t('Шаг {n} из {total}', { n: step + 1, total: stepIds.length })}>
          {stepIds.map((id, i) => (
            <li key={id} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
              <span>{STEP_LABEL[id]}</span>
            </li>
          ))}
        </ol>

        {SCENE[stepId] && (
          <div className="quiz-scene">
            <Illu name={SCENE[stepId]!} size={72} />
          </div>
        )}

        {stepId === 'interests' && (
          <section className="stack-sm">
            <h3>{t('Чем вы увлекаетесь?')}</h3>
            <p className="muted small">{t('Отметьте всё, что откликается, — Санта увидит идеи под ваши интересы.')}</p>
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
                  {interests.includes(c.id) ? <Icon name="check" size={14} /> : <span className="pick-dot" aria-hidden="true"><CategoryGlyph id={c.id} title={c.title} size={20} /></span>}
                  {t(c.title)}
                </button>
              ))}
            </div>
          </section>
        )}

        {stepId === 'details' && (
          <section className="stack-sm">
            <h3>{t('Расскажите подробнее')}</h3>
            <p className="muted small">{t('Пара ответов — и Санта подберёт не «что-нибудь для меломана», а конкретную вещь. Всё необязательно: можно пропустить любой вопрос.')}</p>
            <InterestDetailsForm
              interests={detailInterests}
              details={details}
              openId={openId}
              onOpen={setOpenId}
              onChange={(id, next: InterestAnswers) => setDetails((d) => ({ ...d, [id]: next }))}
            />
          </section>
        )}

        {stepId === 'kind' && (
          <section className="stack-sm">
            <h3>{t('Что вам приятнее получить?')}</h3>
            <div className="choice-list">
              {([
                ['thing', 'gift', t('Вещь'), t('Что-то, чем буду пользоваться')],
                ['experience', 'calendar', t('Впечатление'), t('Мастер-класс, концерт, спа')],
                ['any', 'sparkle', t('И то и другое'), t('Удивите меня')],
              ] as const).map(([k, e, t, d]) => (
                <button key={k} type="button" className={`choice ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  <span className="choice-emoji" aria-hidden="true"><Icon name={e} size={22} /></span>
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

        {stepId === 'dont' && (
          <section className="stack-sm">
            <h3>{t('Что точно не дарить?')}</h3>
            <p className="muted small">{t('Аллергии, то, чего и так много, то, что не любите.')}</p>
            <div className="pick-grid">
              {DONT.map((d) => (
                <button key={d} type="button" className={`pick pick-no ${dont.includes(d) ? 'on' : ''}`} aria-pressed={dont.includes(d)} onClick={() => toggle(dont, setDont, d)}>
                  {dont.includes(d) && <Icon name="x" size={14} />}
                  {d}
                </button>
              ))}
            </div>
            <label className="field">
              <span>{t('Своё (через запятую)')}</span>
              <input className="input" value={dontOther} maxLength={200} onChange={(e) => setDontOther(e.target.value)} placeholder={t('Например, орехи — аллергия')} />
            </label>
          </section>
        )}

        {stepId === 'sizes' && (
          <section className="stack-sm">
            <h3>{t('Размеры')}</h3>
            <p className="muted small">{t('Если подарят одежду или обувь — чтобы не гадать.')}</p>
            <div className="field">
              <span>{t('Одежда')}</span>
              <div className="seg seg-fill" role="group" aria-label={t('Размер одежды')}>
                {CLOTHES.map((s) => (
                  <button key={s} type="button" className={clothes === s ? 'sel' : ''} onClick={() => setClothes(clothes === s ? '' : s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              <span>{t('Обувь')}</span>
              <input className="input" inputMode="numeric" maxLength={4} value={shoes} onChange={(e) => setShoes(e.target.value.replace(/[^\d.,]/g, ''))} placeholder={t('Например, 39')} />
            </label>
          </section>
        )}

        {last && (
          <section className="stack-sm">
            <h3>{t('Подборка: что можно попросить')}</h3>
            <p className="muted small">
              {answered
                ? interests.length
                  ? t('Идеи по вашим ответам и настоящие товары под бюджет группы и интересы.')
                  : t('Идеи по вашим ответам и настоящие товары под бюджет группы.')
                : interests.length
                  ? t('Настоящие товары под бюджет группы и интересы.')
                  : t('Настоящие товары под бюджет группы.')}{' '}
              {t('Отметьте, что добавить, — потом всё можно поправить.')}
            </p>
            <QuizPicks
              interests={interests}
              currency={currency}
              products={products}
              loading={feed.isPending}
              failed={feed.isError}
              hasMore={!!feed.hasNextPage}
              loadingMore={feed.isFetchingNextPage}
              onMore={() => feed.fetchNextPage()}
              onRetry={() => feed.refetch()}
              selected={catSel}
              onToggle={(it) =>
                setCatSel((m) => {
                  const n = new Map(m);
                  if (n.has(it.id)) n.delete(it.id);
                  else n.set(it.id, it);
                  return n;
                })
              }
              ideas={ideas}
              ideaSel={sel}
              onToggleIdea={(idea) => {
                const m = new Map(selIdeas.map((x) => [x.id, x] as const));
                if (m.has(idea.id)) m.delete(idea.id);
                else m.set(idea.id, idea);
                setPicked(m);
              }}
            />
            {(dont.length > 0 || dontOther || clothes || shoes || answered > 0) && (
              <p className="notice notice-info small">
                {t('Также сохраним: {list}.', { list: [answered ? t('уточнения') : '', dont.length || dontOther ? t('что не дарить') : '', clothes || shoes ? t('размеры') : ''].filter(Boolean).join(', ') })}
              </p>
            )}
          </section>
        )}
      </div>
    </Sheet>
  );
}
