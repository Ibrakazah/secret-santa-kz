import { useEffect, useState } from 'react';
import type { Avatar } from '../../shared/api';
import { Sheet } from './Sheet';
import { Icon } from './Icon';
import { useToast } from './Toast';

import { t } from '../i18n';
// Открытка-история 9:16 после раскрытия: «Мой Тайный Санта — …», «А я дарил(а) — …» и моя благодарность.
// Рисуется в браузере на canvas: на сервер ничего не уходит, имена видят только те, с кем пользователь поделится сам.

type Person = { name: string; avatar: Avatar };
export type StoryInput = { group: string; year: string; santa: Person | null; gifted: Person | null; thanks: string | null };

const W = 1080;
const H = 1920;
const SITE = 'secret-santa-kz.vercel.app';

const loadImg = (src: string) =>
  new Promise<HTMLImageElement | null>((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });

/** Перенос по словам в пределах ширины; лишние строки обрезаются многоточием. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number, max: number) {
  const out: string[] = [];
  let cur = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(next).width <= width || !cur) cur = next;
    else {
      out.push(cur);
      cur = word;
    }
  }
  if (cur) out.push(cur);
  if (out.length > max) {
    const cut = out.slice(0, max);
    let last = cut[max - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    cut[max - 1] = `${last}…`;
    return cut;
  }
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Детерминированный «снег»: одна и та же открытка при каждом рисовании. */
function snow(ctx: CanvasRenderingContext2D) {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 140; i++) {
    const r = 1.5 + rnd() * 5;
    ctx.globalAlpha = 0.25 + rnd() * 0.55;
    ctx.fillStyle = '#f4f8ff';
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function garland(ctx: CanvasRenderingContext2D, y: number) {
  const colors = ['#e8504b', '#f2c14e', '#5bc0eb', '#7bd389', '#f28dc4'];
  ctx.strokeStyle = 'rgba(255,250,240,.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 10) ctx.lineTo(x, y + Math.sin(x / 70) * 18);
  ctx.stroke();
  for (let i = 0, x = 40; x < W; x += 90, i++) {
    const yy = y + Math.sin(x / 70) * 18 + 16;
    ctx.fillStyle = colors[i % colors.length];
    ctx.shadowColor = colors[i % colors.length];
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.ellipse(x, yy, 11, 15, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}

export async function drawStory(canvas: HTMLCanvasElement, s: StoryInput) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  await Promise.all([
    document.fonts?.load('800 80px Unbounded').catch(() => null),
    document.fonts?.load('700 40px Manrope').catch(() => null),
  ]);
  const display = '"Unbounded", "Manrope", system-ui, sans-serif';
  const body = '"Manrope", system-ui, sans-serif';

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#17346a');
  bg.addColorStop(0.55, '#10264d');
  bg.addColorStop(1, '#0a1630');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  snow(ctx);
  garland(ctx, 70);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f2c14e';
  ctx.font = `800 40px ${body}`;
  ctx.fillText(t('ТАЙНЫЙ САНТА · {year}', { year: s.year }), W / 2, 230);
  ctx.fillStyle = '#f4f8ff';
  ctx.font = `800 76px ${display}`;
  const title = lines(ctx, s.group, W - 160, 2);
  title.forEach((l, i) => ctx.fillText(l, W / 2, 310 + i * 92));

  // бумажная карточка
  const top = 310 + title.length * 92 + 10;
  // благодарность — моему Санте, поэтому стоит под его именем; высота карточки зависит от её длины
  ctx.font = `italic 700 38px ${body}`;
  const quote = s.thanks ? lines(ctx, `«${s.thanks}»`, W - 300, title.length > 1 ? 2 : 3) : [];
  const quoteH = quote.length ? 50 + quote.length * 46 : 0;
  const cardH = 1180 + quoteH;
  ctx.shadowColor = 'rgba(0,0,0,.35)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = '#f6f9fd';
  roundRect(ctx, 70, top, W - 140, cardH, 48);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  // почтовая кайма
  ctx.save();
  roundRect(ctx, 70, top, W - 140, cardH, 48);
  ctx.clip();
  for (let x = 40; x < W; x += 60) {
    ctx.fillStyle = (x / 60) % 2 < 1 ? '#b3263f' : '#2b5aa0';
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + 30, top);
    ctx.lineTo(x + 10, top + 18);
    ctx.lineTo(x - 20, top + 18);
    ctx.fill();
  }
  ctx.restore();

  const person = async (p: Person | null, label: string, y: number) => {
    ctx.fillStyle = '#4b5a73';
    ctx.font = `800 36px ${body}`;
    ctx.fillText(label.toUpperCase(), W / 2, y);
    const img = p ? await loadImg(`/avatars/${p.avatar}.svg`) : null;
    const cy = y + 180;
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, cy, 130, 0, Math.PI * 2);
    ctx.fillStyle = '#e6eef8';
    ctx.fill();
    ctx.clip();
    if (img) ctx.drawImage(img, W / 2 - 130, cy - 130, 260, 260);
    ctx.restore();
    ctx.strokeStyle = '#f2c14e';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(W / 2, cy, 135, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#16233d';
    ctx.font = `800 72px ${display}`;
    lines(ctx, p?.name ?? '—', W - 260, 1).forEach((l) => ctx.fillText(l, W / 2, y + 410));
  };
  await person(s.santa, t('Мой Тайный Санта'), top + 110);
  if (quote.length) {
    ctx.fillStyle = '#4b5a73';
    ctx.font = `800 28px ${body}`;
    ctx.fillText(t('Моё спасибо Санте').toUpperCase(), W / 2, top + 590);
    ctx.fillStyle = '#16233d';
    ctx.font = `italic 700 38px ${body}`;
    quote.forEach((l, i) => ctx.fillText(l, W / 2, top + 640 + i * 46));
  }
  // разделитель-подарок
  ctx.font = `72px ${body}`;
  ctx.fillText('🎁', W / 2, top + 640 + quoteH);
  await person(s.gifted, t('А я — Тайный Санта для'), top + 720 + quoteH);

  // длинное название и благодарность съедают место — тогда подпись только адресом
  if (top + cardH < H - 160) {
    ctx.fillStyle = '#f4f8ff';
    ctx.font = `700 40px ${body}`;
    ctx.fillText(t('Пары знал только Санта 🎄'), W / 2, H - 110);
  }
  ctx.fillStyle = '#f2c14e';
  ctx.font = `800 44px ${body}`;
  ctx.fillText(SITE, W / 2, H - 46);
}

export function StoryButton({ story }: { story: StoryInput }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open || file) return;
    let alive = true;
    const canvas = document.createElement('canvas');
    void drawStory(canvas, story).then(
      () =>
        canvas.toBlob(
          (b) => {
            if (!alive || !b) return;
            setFile(new File([b], 'secret-santa-story.png', { type: 'image/png' }));
            setUrl(URL.createObjectURL(b));
          },
          'image/png',
        ),
    );
    return () => {
      alive = false;
    };
  }, [open, file, story]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  const share = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: t('Тайный Санта') });
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast(t('Не получилось поделиться — сохраните картинку'), 'error');
    }
  };

  return (
    <>
      <button className="btn btn-gold btn-block story-btn" onClick={() => setOpen(true)}>
        <Icon name="share" size={18} /> {t('Открытка для сторис')}
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('Открытка для сторис')}
        footer={
          url ? (
            <div className="story-actions">
              {canShare && (
                <button className="btn btn-gold btn-block" onClick={share}>
                  <Icon name="share" size={18} /> {t('Поделиться')}
                </button>
              )}
              <a className={`btn btn-block ${canShare ? 'btn-ghost-paper' : 'btn-gold'}`} href={url} download="secret-santa-story.png">
                {t('Сохранить картинку')}
              </a>
            </div>
          ) : undefined
        }
      >
        {url ? (
          <img className="story-preview" src={url} alt={t('Открытка: мой Тайный Санта и кому я дарил')} />
        ) : (
          <p className="muted center-text" role="status">
            {t('Рисуем открытку…')}
          </p>
        )}
        <p className="muted small center-text">{t('Открытка рисуется на вашем устройстве и никуда не отправляется, пока вы сами ей не поделитесь.')}</p>
      </Sheet>
    </>
  );
}
