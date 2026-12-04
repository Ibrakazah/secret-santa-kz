import type { Avatar } from '../../shared/api';

export const AVATAR_IDS: readonly Avatar[] = [
  'santa', 'elf', 'reindeer', 'snowman', 'penguin', 'bear',
  'fox', 'owl', 'gingerbread', 'star', 'tree', 'gift',
];

export const AVATAR_LABELS: Record<Avatar, string> = {
  santa: 'Дед Мороз',
  elf: 'Эльф',
  reindeer: 'Олень',
  snowman: 'Снеговик',
  penguin: 'Пингвин',
  bear: 'Медведь',
  fox: 'Лиса',
  owl: 'Сова',
  gingerbread: 'Пряник',
  star: 'Звезда',
  tree: 'Ёлка',
  gift: 'Подарок',
};
