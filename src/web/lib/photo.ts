import { t } from '../i18n';
// Фото подарка к благодарности (ADR-35): перекодируем на устройстве в JPEG ≤ 1024 px по длинной стороне.
// Перерисовка через canvas выбрасывает EXIF целиком (геометку, модель телефона, время съёмки) — на сервер уходят только пиксели.

export const PHOTO_MAX_SIDE = 1024;
/** Цель для клиента; сервер принимает до 300 КБ. */
export const PHOTO_TARGET_BYTES = 250 * 1024;

export type PreparedPhoto = { base64: string; bytes: number; previewUrl: string };

async function decode(file: File): Promise<{ src: CanvasImageSource; w: number; h: number; close: () => void }> {
  // createImageBitmap учитывает поворот из EXIF (imageOrientation: 'from-image'), поэтому фото не ляжет на бок.
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* старый браузер или формат — пробуем через <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    try {
      await img.decode();
    } catch {
      // браузер не умеет этот формат (чаще всего HEIC с iPhone в Chrome на компьютере) — сообщение браузера английское
      throw new Error(t('Не получилось открыть фото. Попробуйте JPG или PNG — на iPhone можно сделать скриншот снимка'));
    }
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas: HTMLCanvasElement, q: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));

async function blobToBase64(blob: Blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Любая картинка → JPEG ≤ 1024 px и ≤ ~250 КБ. Если не влезает с качеством 0.8, снижаем качество, затем размер. */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (!file.type.startsWith('image/') && file.type !== '') throw new Error(t('Это не картинка'));
  const img = await decode(file);
  try {
    if (!img.w || !img.h) throw new Error(t('Не удалось прочитать фото'));
    let side = PHOTO_MAX_SIDE;
    for (let attempt = 0; attempt < 4; attempt++) {
      const k = Math.min(1, side / Math.max(img.w, img.h));
      const w = Math.max(1, Math.round(img.w * k));
      const h = Math.max(1, Math.round(img.h * k));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error(t('Браузер не умеет обрабатывать фото'));
      ctx.fillStyle = '#fff'; // прозрачный PNG иначе станет чёрным
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img.src, 0, 0, w, h);
      for (const q of [0.8, 0.7, 0.6]) {
        const blob = await toBlob(canvas, q);
        if (!blob) throw new Error(t('Не удалось сжать фото'));
        if (blob.size <= PHOTO_TARGET_BYTES) {
          return { base64: await blobToBase64(blob), bytes: blob.size, previewUrl: URL.createObjectURL(blob) };
        }
      }
      side = Math.round(side * 0.75);
    }
    throw new Error(t('Фото слишком детальное, выберите другое'));
  } finally {
    img.close();
  }
}
