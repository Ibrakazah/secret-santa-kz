import { CATEGORIES } from '../../shared/gifts';
import { CategoryGlyph } from './GiftCard';
import { ANSWER_MAX, interestQuestions, type AnswerValue, type InterestAnswers, type InterestDetails, type InterestQuestion } from '../../shared/quiz';

import { t } from '../i18n';
const CAT = new Map(CATEGORIES.map((c) => [c.id, c] as const));

/** Заголовки блоков уточнений: вопрос человеческим языком вместо названия категории. */
const HEADINGS: Record<string, string> = {
  music: t('Что слушаете?'),
  coffee: t('Как пьёте кофе и чай?'),
  books: t('Что читаете?'),
  games: t('Во что играете?'),
  sport: t('Каким спортом занимаетесь?'),
  art: t('Чем творите?'),
  photo: t('Что и чем снимаете?'),
  travel: t('Как путешествуете?'),
  home: t('Какой уют вам по душе?'),
  tech: t('Какая у вас техника?'),
  food: t('Что любите поесть?'),
  plants: t('Какие растения у вас живут?'),
  beauty: t('Как отдыхаете и заботитесь о себе?'),
};
/*
 * Подписи вопросов в shared/quiz.ts — в третьем лице («Как заваривает»): так их читает Санта в ответах получателя (RecipientTags).
 * Форму же человек заполняет о себе, а заголовки блоков обращаются к нему на «вы» — поэтому в форме свои подписи.
 * Ключ — «интерес.вопрос»; нет в карте — подпись из quiz.ts.
 */
const FORM_LABELS: Record<string, string> = {
  'music.genres': t('Какие жанры вам нравятся'),
  'music.format': t('Что вам приятнее получить'),
  'music.owned': t('Что у вас уже есть'),
  'coffee.brew': t('Как завариваете'),
  'coffee.taste': t('Что любите'),
  'coffee.owned': t('Что у вас уже есть'),
  'books.medium': t('Как читаете'),
  'games.platform': t('На чём играете'),
  'sport.kind': t('Каким спортом занимаетесь'),
  'art.craft': t('Чем занимаетесь'),
  'art.wants': t('Чего не хватает или что хотите попробовать'),
  'photo.camera': t('Чем снимаете'),
  'photo.style': t('Что снимаете'),
  'photo.prints': t('Печатаете ли снимки'),
  'travel.style': t('Как путешествуете'),
  'travel.dream': t('Куда мечтаете поехать'),
  'home.style': t('Какой уют вам нравится'),
  'home.room': t('Что хотите обновить'),
  'home.winter': t('Что вам по душе зимой'),
  'tech.devices': t('Чем пользуетесь'),
  'tech.like': t('Что вам нравится'),
  'tech.owned': t('Что у вас уже есть'),
  'food.likes': t('Что любите'),
  'food.cooking': t('Как у вас с готовкой'),
  'beauty.relax': t('Как отдыхаете'),
  'beauty.scent': t('Какие ароматы вам нравятся'),
};
const formLabel = (interestId: string, q: InterestQuestion) => FORM_LABELS[`${interestId}.${q.id}`] ?? t(q.label);

const headingOf = (interestId: string) => HEADINGS[interestId] ?? (CAT.get(interestId) ? t(CAT.get(interestId)!.title) : t('Расскажите подробнее'));

/** Интересы, по которым есть уточняющие вопросы. */
export const interestsWithQuestions = (interests: string[]) => interests.filter((i) => interestQuestions(i).length > 0);

/** Сколько вопросов блока отвечено. */
export const answeredCount = (a: InterestAnswers | undefined) => Object.values(a ?? {}).filter((v) => (Array.isArray(v) ? v.length > 0 : !!v)).length;

function Question({ q, label, value, onChange }: { q: InterestQuestion; label: string; value: AnswerValue | undefined; onChange: (v: AnswerValue | undefined) => void }) {
  if (q.type === 'text') {
    const s = typeof value === 'string' ? value : '';
    return (
      <label className="field gq-q">
        <span>{label}</span>
        <input
          className="input"
          value={s}
          maxLength={ANSWER_MAX}
          placeholder={q.placeholder ? t(q.placeholder) : undefined}
          onChange={(e) => onChange(e.target.value ? e.target.value : undefined)}
          enterKeyHint="next"
        />
      </label>
    );
  }
  const multi = q.type === 'chips';
  const picked = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const toggle = (id: string) => {
    if (multi) {
      const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
      onChange(next.length ? next : undefined);
    } else onChange(picked[0] === id ? undefined : id);
  };
  return (
    <div className="field gq-q" role="group" aria-label={label}>
      <span>{label}{multi && <small className="gq-hint"> {t('— можно несколько')}</small>}</span>
      <div className="pick-grid">
        {q.options!.map((o) => (
          <button key={o.id} type="button" className={`pick gq-pick ${picked.includes(o.id) ? 'on' : ''}`} aria-pressed={picked.includes(o.id)} onClick={() => toggle(o.id)}>
            {t(o.label)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Вопросы одного интереса. Компонент объявлен на верхнем уровне, поэтому поля не пересоздаются при вводе и фокус не теряется. */
function InterestQuestions({ interestId, answers, onChange }: { interestId: string; answers: InterestAnswers | undefined; onChange: (next: InterestAnswers) => void }) {
  return (
    <div className="gq-list">
      {interestQuestions(interestId).map((q) => (
        <Question
          key={q.id}
          q={q}
          label={formLabel(interestId, q)}
          value={answers?.[q.id]}
          onChange={(v) => {
            const next = { ...(answers ?? {}) };
            if (v === undefined) delete next[q.id];
            else next[q.id] = v;
            onChange(next);
          }}
        />
      ))}
    </div>
  );
}

/** Сворачиваемые блоки уточнений по всем выбранным интересам. */
export function InterestDetailsForm({ interests, details, onChange, openId, onOpen }: {
  interests: string[];
  details: InterestDetails;
  onChange: (interestId: string, next: InterestAnswers) => void;
  openId: string | null;
  onOpen: (id: string | null) => void;
}) {
  return (
    <div className="gq">
      {interests.map((id) => {
        const c = CAT.get(id);
        const n = answeredCount(details[id]);
        const open = openId === id;
        return (
          <section key={id} className={`gq-block ${open ? 'open' : ''}`} style={{ ['--tint' as string]: c?.tint ?? 'var(--cran)' }}>
            <button type="button" className="gq-head" aria-expanded={open} onClick={() => onOpen(open ? null : id)}>
              <span className="gq-emoji" aria-hidden="true"><CategoryGlyph id={id} title={c?.title ?? id} size={28} /></span>
              <span className="gq-head-text">
                <strong>{headingOf(id)}</strong>
                <small>{c ? t(c.title) : ''}{n ? ` · ${t('отвечено: {n}', { n })}` : ` · ${t('можно пропустить')}`}</small>
              </span>
              <span className="gq-chev" aria-hidden="true">{open ? '−' : '+'}</span>
            </button>
            {open && <InterestQuestions interestId={id} answers={details[id]} onChange={(next) => onChange(id, next)} />}
          </section>
        );
      })}
    </div>
  );
}

/** Ответы получателя тегами — для его Санты: «Музыка: Queen · Винил · Рок». */
export function RecipientTags({ details }: { details: InterestDetails }) {
  const blocks = Object.entries(details)
    .map(([id, answers]) => {
      const rows = interestQuestions(id)
        .map((q) => {
          const v = answers?.[q.id];
          if (v === undefined) return null;
          const tags = (Array.isArray(v) ? v : [v]).map((x) => (q.type === 'text' ? x : t(q.options?.find((o) => o.id === x)?.label ?? x))).filter(Boolean);
          return tags.length ? { q, tags } : null;
        })
        .filter((x): x is { q: InterestQuestion; tags: string[] } => !!x);
      return { id, rows };
    })
    .filter((b) => b.rows.length > 0);
  if (!blocks.length) return null;
  return (
    <div className="gtags">
      {blocks.map((b) => {
        const c = CAT.get(b.id);
        return (
          <div key={b.id} className="gtags-block" style={{ ['--tint' as string]: c?.tint ?? 'var(--cran)' }}>
            <h3 className="gtags-title"><CategoryGlyph id={b.id} title={c?.title ?? b.id} size={18} />{c ? t(c.title) : b.id}</h3>
            {b.rows.map(({ q, tags }) => (
              <div key={q.id} className="gtags-row">
                <small>{t(q.label)}</small>
                <ul>
                  {tags.map((t, i) => (
                    <li key={i} className={`gtag ${q.type === 'text' ? 'gtag-text' : ''}`}>{t}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
