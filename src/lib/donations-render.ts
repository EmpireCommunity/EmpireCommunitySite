// Rows of the transparency panel (docs/contracts/donations.md section 6). Everything the snapshot supplies reaches the
// page through `textContent` on an element made with `createElement`: there is no `innerHTML`, no `insertAdjacentHTML`,
// no template string of markup, and no attribute is ever set from snapshot data. The display name is the one field a
// stranger writes, so its cell isolates direction (`dir="auto"` plus `unicode-bidi: isolate` in global.css) and clips
// what does not fit (`.donor-name`, fixed maximum width, T-56 V3). The owner's own text (payee, justification, reason)
// isolates its direction too (`.text-isolate`, `dir="auto"`), so a right-to-left line cannot reorder the cells around it. The document is a parameter, so the tests can run the
// same code against a stand-in that throws on any other way of writing text.
import { monthFigure } from './contribution-month.ts';
import { formatCents, formatDay, formatGeneratedAt, formatSigned } from './donations-snapshot.ts';
import type { Adjustment, Boxes, Donation, Expense, ExpenseCategory, Snapshot } from './donations-snapshot.ts';

/** The small part of a DOM element the panel uses. A real `HTMLElement` satisfies it. */
export interface PanelElement {
  textContent: string | null;
  className: string;
  setAttribute(name: string, value: string): void;
  append(...children: PanelElement[]): void;
}
export interface PanelDocument {
  createElement(tag: string): PanelElement;
}

/** Text the page owns (from the locale messages), passed in by the entry script from `data-label-*` attributes. */
export interface PanelLabels {
  anonymous: string;
  received: string;
  spent: string;
  person: string;
  owner: string;
  /** The small marker on a row that replaces an earlier one (contract 6.13). */
  corrected: string;
  /** The number cell of a contribution, with `{seq}` (site-data 10.1). */
  seq: string;
  /** The period line of the month figure, with `{month}`, `{year}`, `{from}` and `{to}`. */
  monthPeriod: string;
  categories: Readonly<Record<ExpenseCategory, string>>;
}

export type PanelLocale = 'pt-br' | 'en-us';

const CELL = 'py-12 pr-16 align-middle text-body-sm text-papel-suave max-md:py-0';
const AMOUNT = 'whitespace-nowrap py-12 text-right align-middle text-body-sm tabular-nums max-md:py-0 max-md:text-left';
const ROW = 'border-t border-pauta max-md:grid max-md:gap-y-4 max-md:py-12';

function make(doc: PanelDocument, tag: string, className: string, text?: string): PanelElement {
  const element = doc.createElement(tag);
  if (className !== '') element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function cell(doc: PanelDocument, className: string, ...children: PanelElement[]): PanelElement {
  const td = make(doc, 'td', className);
  td.append(...children);
  return td;
}

function textCell(doc: PanelDocument, className: string, text: string): PanelElement {
  return cell(doc, className, make(doc, 'span', '', text));
}

/** Text the owner wrote (a payee, a justification, a reason): its own direction, isolated like the donor name. */
function ownerTextCell(doc: PanelDocument, className: string, text: string, marker?: PanelElement): PanelElement {
  const span = make(doc, 'span', 'text-isolate', text);
  span.setAttribute('dir', 'auto');
  // The marker is a sibling of the isolated text, never inside it, so the owner's text cannot reorder it.
  return marker === undefined ? cell(doc, className, span) : cell(doc, className, span, marker);
}

/** The marker of a corrected row: a word in the page's language, written as text like everything else. */
function correctedMarker(doc: PanelDocument, corrected: true | undefined, labels: PanelLabels): PanelElement | undefined {
  return corrected === true ? make(doc, 'span', 'ml-8 whitespace-nowrap text-label text-papel-apagado', labels.corrected) : undefined;
}

/** An amount with its direction in words for assistive technology and its sign in the text: never colour alone. */
function amountCell(doc: PanelDocument, direction: 'in' | 'out', cents: number, lang: string, label: string): PanelElement {
  const tone = direction === 'in' ? 'text-livro-entrada' : 'text-livro-saida';
  const wrap = make(doc, 'span', tone);
  wrap.append(make(doc, 'span', 'sr-only', `${label} `), make(doc, 'span', '', formatSigned(cents, lang, direction)));
  return cell(doc, AMOUNT, wrap);
}

function nameCell(doc: PanelDocument, name: string | null, labels: PanelLabels): PanelElement {
  if (name === null) return cell(doc, CELL, make(doc, 'span', 'text-papel-apagado', labels.anonymous));
  const span = make(doc, 'span', 'donor-name', name);
  span.setAttribute('dir', 'auto');
  return cell(doc, `${CELL} text-papel`, span);
}

/** Below 768 px the number and the date share the first line; the name and the amount take a line each (Design Site IA 12.6). */
const DONATION_ROW = `${ROW} max-md:grid-cols-[auto_1fr] max-md:gap-x-12`;
const WIDE_CELL = 'max-md:col-span-2';

export function donationRow(doc: PanelDocument, donation: Donation, lang: string, labels: PanelLabels): PanelElement {
  const tr = make(doc, 'tr', DONATION_ROW);
  const name = nameCell(doc, donation.name, labels);
  const amount = amountCell(doc, 'in', donation.cents, lang, labels.received);
  name.className = `${name.className} ${WIDE_CELL}`;
  amount.className = `${amount.className} ${WIDE_CELL}`;
  tr.append(
    textCell(doc, `${CELL} whitespace-nowrap tabular-nums max-md:pr-0`, labels.seq.replace('{seq}', String(donation.seq))),
    textCell(doc, `${CELL} whitespace-nowrap tabular-nums`, formatDay(donation.date, lang)),
    name,
    amount,
  );
  return tr;
}

/** The payee is a company name, or the labels `person` and `owner` (contract section 6), which the page translates. */
function payeeText(payee: string, labels: PanelLabels): string {
  if (payee === 'person') return labels.person;
  if (payee === 'owner') return labels.owner;
  return payee;
}

export function expenseRow(doc: PanelDocument, expense: Expense, lang: string, locale: PanelLocale, labels: PanelLabels): PanelElement {
  const tr = make(doc, 'tr', ROW);
  tr.append(
    textCell(doc, `${CELL} whitespace-nowrap tabular-nums`, formatDay(expense.date, lang)),
    textCell(doc, CELL, labels.categories[expense.category]),
    ownerTextCell(doc, `${CELL} text-papel`, payeeText(expense.payee, labels)),
    ownerTextCell(doc, CELL, expense.justification[locale], correctedMarker(doc, expense.corrected, labels)),
    amountCell(doc, 'out', expense.cents, lang, labels.spent),
  );
  return tr;
}

export function adjustmentRow(doc: PanelDocument, adjustment: Adjustment, lang: string, locale: PanelLocale, labels: PanelLabels): PanelElement {
  const tr = make(doc, 'tr', ROW);
  const direction = adjustment.cents >= 0 ? 'in' : 'out';
  tr.append(
    textCell(doc, `${CELL} whitespace-nowrap tabular-nums`, formatDay(adjustment.date, lang)),
    ownerTextCell(doc, CELL, adjustment.reason[locale], correctedMarker(doc, adjustment.corrected, labels)),
    amountCell(doc, direction, adjustment.cents, lang, direction === 'in' ? labels.received : labels.spent),
  );
  return tr;
}

/**
 * Every listed row, newest day first and, among rows of one day, the higher number first (Design Site IA 16). The snapshot and its
 * cut of 100 stay in number order; a contribution the owner records later can carry a high number and an old day, so the numbers
 * shown may not run in sequence. The sort works on a copy.
 */
export function donationRows(doc: PanelDocument, snapshot: Snapshot, lang: string, labels: PanelLabels): PanelElement[] {
  return [...snapshot.donations]
    .sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq)
    .map((donation) => donationRow(doc, donation, lang, labels));
}

/**
 * Expenses and adjustments are published in full and the contract does not fix their order, so the panel sorts a copy:
 * newest day first, and among rows of one day the later entry first (the sort is stable, the index breaks ties).
 */
export function newestFirst<T extends { date: string }>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => b.row.date.localeCompare(a.row.date) || b.index - a.index)
    .map(({ row }) => row);
}

export function expenseRows(doc: PanelDocument, snapshot: Snapshot, lang: string, locale: PanelLocale, labels: PanelLabels): PanelElement[] {
  return newestFirst(snapshot.out).map((expense) => expenseRow(doc, expense, lang, locale, labels));
}

export function adjustmentRows(doc: PanelDocument, snapshot: Snapshot, lang: string, locale: PanelLocale, labels: PanelLabels): PanelElement[] {
  return newestFirst(snapshot.adjustments).map((adjustment) => adjustmentRow(doc, adjustment, lang, locale, labels));
}

/** The month figure and its period in words, or `undefined` when the published list cannot back one (site-data 10.1). */
export function monthFields(snapshot: Snapshot, lang: string, template: string): Record<'month' | 'monthPeriod', string> | undefined {
  const figure = monthFigure(snapshot);
  if (figure === undefined) return undefined;
  const format = (day: string, options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...options }).format(new Date(`${day}T00:00:00Z`));
  const short: Intl.DateTimeFormatOptions = lang.toLowerCase() === 'en-us' ? { month: 'short', day: 'numeric' } : { day: '2-digit', month: '2-digit' };
  const words: Record<string, string> = {
    month: format(`${figure.key}-01`, { month: 'long' }),
    year: figure.key.slice(0, 4),
    // "Nov 30" never splits across two lines (the template keeps the whole range together the same way).
    from: format(figure.startsOn, short).replaceAll(' ', ' '),
    to: format(figure.endsOn, short).replaceAll(' ', ' '),
  };
  return {
    month: formatCents(figure.raisedCents, lang),
    monthPeriod: template.replace(/\{(\w+)\}/g, (placeholder, name: string) => words[name] ?? placeholder),
  };
}

const sumCents = (rows: readonly { cents: number }[]): number => rows.reduce((total, row) => total + row.cents, 0);

/** First and last day of a calendar month (`YYYY-MM`), the period a box figure counts (site-data 10.2). */
function calendarMonth(month: string, lang: string): [string, string] {
  const [year = 0, number = 0] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return [formatDay(`${month}-01`, lang), formatDay(`${month}-${last}`, lang)];
}

/** The fields of the two boxes (schema 5). The contribution month of `contribution-month.ts` is never used here. */
function boxValues({ costHelp, projectFund }: Boxes, lang: string): Record<string, string> {
  const { month, previous } = costHelp;
  const [boxFrom, boxTo] = calendarMonth(month, lang);
  const [previousFrom, previousTo] = previous === null ? ['', ''] : calendarMonth(previous.month, lang);
  return {
    boxFrom,
    boxTo,
    costCredited: formatCents(costHelp.creditedCents, lang),
    costTarget: formatCents(costHelp.targetCents, lang),
    costMissing: formatCents(costHelp.missingCents, lang),
    previousFrom,
    previousTo,
    previousCredited: previous === null ? '' : formatCents(previous.creditedCents, lang),
    previousExcess: previous === null ? '' : formatCents(previous.excessCents, lang),
    projectGiven: formatCents(projectFund.givenCents, lang),
    projectFromCost: formatCents(projectFund.fromCostHelpCents, lang),
    projectPending: formatCents(projectFund.pendingCents, lang),
  };
}

/** The text of every `data-field` of the panel: plain strings, written with `textContent` by the entry script. */
export function fieldValues(snapshot: Snapshot, lang: string): Record<string, string> {
  const adjustments = sumCents(snapshot.adjustments);
  // Schemas 4 and 5 publish a net and the day the fees are posted through (site-data 1.6).
  const posted = snapshot.schema === 2 ? undefined : snapshot.received;
  return {
    ...(snapshot.schema === 5 ? boxValues(snapshot.boxes, lang) : {}),
    sumNet: posted === undefined ? '' : formatCents(posted.netCents, lang),
    feesThrough: posted === undefined ? '' : formatDay(posted.feesThrough, lang),
    total: formatCents(snapshot.received.totalCents, lang),
    count: new Intl.NumberFormat(lang).format(snapshot.received.count),
    balance: formatCents(snapshot.balance.calculatedCents, lang),
    sumReceived: formatSigned(snapshot.received.totalCents, lang, 'in'),
    sumFees: formatSigned(snapshot.received.feesCents, lang, 'out'),
    sumOut: formatSigned(sumCents(snapshot.out), lang, 'out'),
    sumAdjustments: adjustments === 0 ? formatCents(0, lang) : formatSigned(adjustments, lang, adjustments > 0 ? 'in' : 'out'),
    voidedOut: new Intl.NumberFormat(lang).format(snapshot.voided.out),
    voidedAdjustments: new Intl.NumberFormat(lang).format(snapshot.voided.adjustments),
    generatedAt: formatGeneratedAt(snapshot.generatedAt, lang),
    reconciledOn: snapshot.balance.reconciledOn === null ? '' : formatDay(snapshot.balance.reconciledOn, lang),
  };
}
