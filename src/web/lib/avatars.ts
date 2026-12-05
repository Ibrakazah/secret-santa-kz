import type { Avatar } from '../../shared/api';

import { t } from '../i18n';
export const AVATAR_IDS: readonly Avatar[] = [
  'santa', 'elf', 'reindeer', 'snowman', 'penguin', 'bear',
  'fox', 'owl', 'gingerbread', 'star', 'tree', 'gift',
];

export const AVATAR_LABELS: Record<Avatar, string> = {
  santa: t('Дед Мороз'),
  elf: t('Эльф'),
  reindeer: t('Олень'),
  snowman: t('Снеговик'),
  penguin: t('Пингвин'),
  bear: t('Медведь'),
  fox: t('Лиса'),
  owl: t('Сова'),
  gingerbread: t('Пряник'),
  star: t('Звезда'),
  tree: t('Ёлка'),
  gift: t('Подарок'),
};
