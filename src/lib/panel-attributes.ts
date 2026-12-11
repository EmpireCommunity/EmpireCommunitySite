// The page-owned words the snapshot script puts into rows, as `data-label-*` attributes on a `data-donations-panel` root
// (donations-panel-controller.ts reads every one; a missing label means nothing renders). The three views share them.
import { t } from '../i18n/index.ts';
import type { MessageKey } from '../i18n/index.ts';
import { EXPENSE_CATEGORIES } from './donations-snapshot.ts';
import type { Locale } from './routes.ts';

export function panelAttributes(locale: Locale): Record<string, string> {
  const text = (key: string): string => t(locale, `donations.panel.${key}` as MessageKey);
  return {
    'data-label-anonymous': text('anonymous'),
    'data-label-received': text('dir.in'),
    'data-label-spent': text('dir.out'),
    'data-label-person': text('payee.person'),
    'data-label-owner': text('payee.owner'),
    'data-label-corrected': text('corrected'),
    'data-label-seq': text('seq'),
    'data-label-month-period': t(locale, 'transparency.fig.month.period'),
    ...Object.fromEntries(EXPENSE_CATEGORIES.map((category) => [`data-label-category-${category}`, text(`category.${category}`)])),
  };
}
