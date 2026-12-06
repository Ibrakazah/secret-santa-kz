import { InviteList } from './InviteList';
import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useNavigate } from 'react-router-dom';
import type { GroupDetail, Member } from '../../shared/api';
import { api } from '../lib/api';
import { useAct, useMe } from '../lib/hooks';
import { copyText, dateTimeRu, plural } from '../lib/format';
import { shareInTelegram } from '../lib/telegram';
import { Avatar } from '../components/Avatar';
import { ApiError } from '../lib/api';
import { Icon } from '../components/Icon';
import { ConfirmSheet, Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { BotsBlock } from './Bots';
import { useDrawAction } from './DrawBlock';

import { t } from '../i18n';
/** Знак-подарок в центре QR (data-URI, чтобы не тянуть файл). */
const QR_GIFT =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect width="28" height="28" rx="6" fill="#fff"/><rect x="5" y="12" width="18" height="11" rx="2" fill="#b3263f"/><rect x="4" y="8" width="20" height="5" rx="2" fill="#f2c14e"/><rect x="12.5" y="8" width="3" height="15" fill="#f2c14e"/><path d="M14 8C11 3 8 4.500 9.500 7M14 8c3-5 6-3.500 4.500-1" stroke="#f2c14e" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
  );

function QrStamp({ link, size }: { link: string; size: number }) {
  return (
    <div className="qr" aria-label={t('QR-код приглашения')} role="img">
      {/* имя у обёртки role="img"; у самого svg библиотека ставит свой role="img" без имени — прячем его */}
      <QRCodeSVG
        aria-hidden="true"
        value={link}
        size={size}
        level="H"
        marginSize={0}
        fgColor="#1b2b27"
        bgColor="#ffffff"
        imageSettings={{ src: QR_GIFT, height: 28, width: 28, excavate: true }}
      />
    </div>
  );
}

function InviteBlock({ code, name, groupId, canReset }: { code: string; name: string; groupId: string; canReset: boolean }) {
  const toast = useToast();
  const [confirmReset, setConfirmReset] = useState(false);
  const reset = useAct(() => api(`/groups/${groupId}/invite/reset`, { method: 'POST' }), {
    invalidate: [['group', groupId]],
    onSuccess: () => {
      setConfirmReset(false);
      toast(t('Новый код готов — старая ссылка больше не работает'));
    },
  });
  const link = `${location.origin}/j/${code}`;
  const share = async () => {
    if (shareInTelegram(link, t('Присоединяйтесь к группе «{name}» — тайный обмен подарками', { name }))) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: t('Тайный Санта'), text: t('Присоединяйтесь к группе «{name}» — тайный обмен подарками', { name }), url: link });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    }
    toast((await copyText(link)) ? t('Ссылка скопирована') : t('Не удалось скопировать — выделите ссылку вручную'));
  };
  const [qrOpen, setQrOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  // код скопирован — буквы пробегают волной: видно, что нажатие сработало, даже если тост ушёл за край
  const [codeWave, setCodeWave] = useState(0);
  const copyLink = async () => {
    const ok = await copyText(link);
    toast(ok ? t('Ссылка скопирована') : t('Не удалось скопировать — выделите ссылку вручную'));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };
  return (
    <section className="card postcard invite-block">
      <h2>{t('Пригласить')}</h2>
      <p className="muted">{t('Отправьте ссылку, покажите QR или назовите код.')}</p>
      <div className="invite-main">
        <div className="qr-inline">
          <QrStamp link={link} size={132} />
        </div>
        <div className="code-box">
          <span className="eyebrow">{t('Код группы')}</span>
          <button
            className="big-code"
            // имя начинается с видимого кода целиком (WCAG 2.5.3: голосовое «нажми J5S3YX» должно сработать)
            aria-label={t('Код {code}. Нажмите, чтобы скопировать', { code })}
            onClick={async () => {
              const ok = await copyText(code);
              toast(ok ? t('Код скопирован') : t('Не удалось скопировать'));
              if (ok) setCodeWave((n) => n + 1);
            }}
          >
            <span key={codeWave} className={codeWave ? 'code-wave' : undefined} aria-hidden="true">
              {code.split('').map((ch, i) => (
                <span key={i} style={{ ['--i' as string]: i }}>
                  {ch}
                </span>
              ))}
            </span>
          </button>
        </div>
      </div>
      <div className="link-field">
        <Icon name="link" size={18} />
        <span className="link-field-text" aria-label={t('Ссылка-приглашение: {link}', { link })}>…/j/{code}</span>
        <button className="icon-btn dark" aria-label={t('Копировать ссылку')} onClick={copyLink}>
          <Icon name={copied ? 'check' : 'copy'} size={20} />
        </button>
      </div>
      <div className="row-btns invite-actions">
        <button className="btn btn-ghost-paper qr-open" onClick={() => setQrOpen(true)}>
          <Icon name="qr" size={18} /> {t('Показать QR')}
        </button>
        <button className="btn btn-primary" onClick={share}>
          <Icon name="share" size={18} /> {t('Поделиться')}
        </button>
      </div>
      <Sheet open={qrOpen} onClose={() => setQrOpen(false)} title={t('QR-код приглашения')}>
        <div className="qr-sheet">
          <QrStamp link={link} size={200} />
          <p className="muted">{t('Покажите этот код — достаточно навести камеру.')}</p>
        </div>
      </Sheet>
      {canReset && (
        <button className="btn btn-link" onClick={() => setConfirmReset(true)}>
          {t('Код попал не туда? Выпустить новый')}
        </button>
      )}
      <ConfirmSheet
        open={confirmReset}
        title={t('Выпустить новый код?')}
        confirmLabel={t('Выпустить')}
        busy={reset.isPending}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => reset.mutate()}
      >
        <p>{t('Старые код и ссылка перестанут работать. Те, кто уже в группе, останутся в ней.')}</p>
      </ConfirmSheet>
    </section>
  );
}

function MemberMenu({ member, onRemove }: { member: Member; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="member-menu" ref={ref}>
      <button className="icon-btn dark" aria-label={t('Действия: {name}', { name: member.name })} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="more" size={20} />
      </button>
      {open && (
        <div className="member-menu-pop">
          <button
            className="btn-link-danger"
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
          >
            {t('Убрать из группы')}
          </button>
        </div>
      )}
    </div>
  );
}

function GoneAvatar({ size }: { size: number }) {
  return (
    <svg className="avatar avatar-gone" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style={{ width: size, height: size }}>
      <circle cx="50" cy="50" r="50" fill="#cdbf9f" />
      <circle cx="50" cy="38" r="16" fill="#f6f9fd" fillOpacity=".7" />
      <path d="M20 88Q22 60 50 60Q78 60 80 88Q65 100 50 100Q35 100 20 88Z" fill="#f6f9fd" fillOpacity=".7" />
    </svg>
  );
}

export function PeopleTab({ detail }: { detail: GroupDetail }) {
  const { group, members, me } = detail;
  const { data: myself } = useMe();
  const nav = useNavigate();
  const toast = useToast();
  const open = group.status === 'open';
  const [target, setTarget] = useState<Member | null>(null);
  const [leave, setLeave] = useState(false);
  const [find, setFind] = useState('');
  const alive = members.filter((m) => !m.gone).length;
  // «Пробная группа» (я и боты): импорт списка для офиса там только мешает. Пустая настоящая группа (ботов нет) блок сохраняет.
  const trial = members.some((m) => m.isBot) && members.every((m) => m.isBot || m.userId === myself?.id);

  const kick = useAct((userId: string) => api(`/groups/${group.id}/members/${userId}`, { method: 'DELETE' }), {
    invalidate: [['group', group.id], ['exclusions', group.id], ['groups']],
    onSuccess: () => {
      setTarget(null);
      setLeave(false);
    },
  });
  const leaveGroup = useAct(() => api(`/groups/${group.id}/members/${myself?.id}`, { method: 'DELETE' }), {
    invalidate: [['groups']],
    onSuccess: () => nav('/'),
  });
  // Жеребьёвка запускается прямо отсюда; при отказе (исключения, мало людей) ведём в «Управление», где причина видна подробно.
  const drawAction = useDrawAction(detail, (e) => {
    if (e instanceof ApiError && (e.code === 'draw_impossible' || e.code === 'too_few_members')) {
      toast(t('С такими исключениями жеребьёвка невозможна — проверьте «Управление»'), 'error');
      nav(`/g/${group.id}/manage`);
    } else {
      toast(e instanceof ApiError ? e.message : t('Не получилось'), 'error');
    }
  });

  return (
    <div className="stack">
      {open && (
        <section className="card people-summary">
          <p className="people-summary-line">
            <strong>
              {alive} {plural(alive, 'участник', 'участника', 'участников')}
            </strong>
            <span aria-hidden="true"> · </span>
            <span>{t('Жеребьёвка {when}', { when: dateTimeRu(group.drawAt, group.tz) })}</span>
          </p>
          {me.isOrganizer && (
            <>
              <button className="btn btn-gold btn-lg" onClick={() => drawAction.setConfirm(true)} disabled={alive < 3}>
                <Icon name="dice" size={20} /> {t('Провести жеребьёвку')}
              </button>
              {alive < 3 && <small className="muted">{t('Нужно минимум 3 участника — позовите ещё {n}.', { n: 3 - alive })}</small>}
            </>
          )}
        </section>
      )}
      {open && <InviteBlock code={group.inviteCode} name={group.name} groupId={group.id} canReset={me.isOrganizer} />}
      {me.isOrganizer && !myself?.isDemo && !trial && <InviteList groupId={group.id} groupName={group.name} open={open} />}
      <section className="card">
        <h2>{t('Участники · {n}', { n: members.length })}</h2>
        {members.length > 12 && (
          <input className="input people-search" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Найти участника')} aria-label={t('Поиск участника')} />
        )}
        <ul className="people">
          {members.filter((m) => !find.trim() || (!m.gone && m.name.toLowerCase().includes(find.trim().toLowerCase()))).map((m) => (
            <li key={m.userId}>
              {m.gone ? <GoneAvatar size={46} /> : <Avatar id={m.avatar} size={46} />}
              <div className="people-name">
                <strong>
                  {m.gone ? t('Участник вышел') : m.name}
                  {m.isOrganizer && !m.gone && (
                    <span className="crown" title={t('Организатор')}>
                      <Icon name="crown" size={16} />
                      <span className="sr-only">{t('Организатор')}</span>
                    </span>
                  )}
                </strong>
                {m.userId === myself?.id && <small>{t('это вы')}</small>}
              </div>
              {m.isBot && <span className="chip chip-bot">{t('бот')}</span>}
              {open && me.isOrganizer && !m.isOrganizer && !m.isBot && !m.gone && <MemberMenu member={m} onRemove={() => setTarget(m)} />}
            </li>
          ))}
        </ul>
        {open && alive < 3 && !me.isOrganizer && (
          <p className="notice notice-info">{t('Для жеребьёвки нужно минимум 3 участника — позовите ещё {n}.', { n: 3 - alive })}</p>
        )}
        {open && !me.isOrganizer && (
          <button className="btn btn-link-danger" onClick={() => setLeave(true)}>
            {t('Выйти из группы')}
          </button>
        )}
      </section>

      {open && me.isOrganizer && <BotsBlock detail={detail} />}
      {drawAction.sheet}

      <ConfirmSheet
        open={!!target}
        onClose={() => setTarget(null)}
        title={t('Убрать из группы?')}
        confirmLabel={t('Убрать')}
        danger
        busy={kick.isPending}
        onConfirm={() => target && kick.mutate(target.userId)}
      >
        <p>{t('{name} больше не будет участвовать в обмене. Его вишлист удалится, а исключения с ним — тоже.', { name: target?.name ?? '' })}</p>
      </ConfirmSheet>
      <ConfirmSheet
        open={leave}
        onClose={() => setLeave(false)}
        title={t('Выйти из группы?')}
        confirmLabel={t('Выйти из группы')}
        danger
        busy={leaveGroup.isPending}
        onConfirm={() => leaveGroup.mutate()}
      >
        <p>{t('Ваш вишлист в этой группе удалится. Вернуться можно по тому же приглашению, пока не прошла жеребьёвка.')}</p>
      </ConfirmSheet>
    </div>
  );
}
