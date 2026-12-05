import { Fragment, type ReactNode } from 'react';
import { t } from './index';

/**
 * Как t(), но подстановки — React-узлы: tr('Для {name}', { name: <strong>Аня</strong> }).
 * Нужен там, где внутри фразы стоит элемент, а порядок слов в переводе может меняться.
 */
export function tr(ru: string, vars: Record<string, ReactNode>): ReactNode {
  return t(ru)
    .split(/(\{\w+\})/)
    .map((part, i) => {
      const m = /^\{(\w+)\}$/.exec(part);
      if (m && m[1] in vars) return <Fragment key={i}>{vars[m[1]]}</Fragment>;
      return part;
    });
}
