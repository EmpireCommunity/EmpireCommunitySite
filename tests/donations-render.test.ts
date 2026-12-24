import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { adjustmentRow, adjustmentRows, donationRow, donationRows, expenseRow, expenseRows, fieldValues, monthFields, newestFirst } from '../src/lib/donations-render.ts';
import type { PanelDocument, PanelElement, PanelLabels } from '../src/lib/donations-render.ts';
import { parseSnapshot } from '../src/lib/donations-snapshot.ts';

// A stand-in for the browser document: it records what is made and THROWS on every other way of putting text or markup
// into the page, so a render that used innerHTML (or any string of markup) fails the test, whatever the data holds.
class FakeElement implements PanelElement {
  readonly children: FakeElement[] = [];
  readonly attributes: Record<string, string> = {};
  className = '';
  textContent: string | null = null;
  readonly tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  append(...children: PanelElement[]): void {
    this.children.push(...(children as FakeElement[]));
  }
  set innerHTML(_value: string) {
    throw new Error('innerHTML is forbidden');
  }
  set outerHTML(_value: string) {
    throw new Error('outerHTML is forbidden');
  }
  insertAdjacentHTML(): void {
    throw new Error('insertAdjacentHTML is forbidden');
  }
}
const doc: PanelDocument = { createElement: (tag) => new FakeElement(tag) };

const labels: PanelLabels = {
  anonymous: 'anônimo', received: 'Entrada', spent: 'Saída', person: 'Pessoa', owner: 'Dono', corrected: 'corrigido',
  seq: 'nº {seq}', monthPeriod: '{month} de {year}, de {from} a {to}',
  categories: { hosting: 'Hospedagem', domain: 'Domínio', power: 'Energia', hardware: 'Hardware', software: 'Software', fees: 'Taxas', withdrawal: 'Retirada', other: 'Outros' },
};
const snapshot = parseSnapshot(JSON.parse(readFileSync(new URL('./fixtures/transparency-snapshot.json', import.meta.url), 'utf-8')));
assert.ok(snapshot?.schema === 2);

test('critical: the posted-fee day and the net exist only under schema 4 (Design Site IA 18.2)', () => {
  const four = fieldValues({
    ...snapshot, schema: 4,
    received: { ...snapshot.received, feesCents: 5000, feesThrough: '2026-12-03', netCents: 22500 },
    balance: { calculatedCents: 18500, reconciledOn: '2026-12-01', reconciledBy: 'report' },
  }, 'pt-BR');
  const plain = (text: string | undefined): string | undefined => text?.replace(/\s/g, ' ');
  assert.equal(four.feesThrough, '03/12/2026');
  assert.equal(plain(four.sumNet), 'R$ 225,00');
  assert.equal(plain(four.sumFees), '− R$ 50,00');
  assert.equal(four.reconciledOn, '01/12/2026', 'the check day, never the fee day');
  const two = fieldValues(snapshot, 'pt-BR');
  assert.deepEqual([two.feesThrough, two.sumNet], ['', '']);
});

function walk(element: FakeElement, visit: (element: FakeElement) => void): void {
  visit(element);
  for (const child of element.children) walk(child, visit);
}
const all = (element: FakeElement): FakeElement[] => {
  const found: FakeElement[] = [];
  walk(element, (e) => found.push(e));
  return found;
};

const ALLOWED_TAGS = new Set(['tr', 'td', 'span']);

test('rows hold only tr, td and span, set no attribute from data and put every string in textContent', () => {
  const rows = [
    ...donationRows(doc, snapshot, 'pt-BR', labels),
    ...expenseRows(doc, snapshot, 'pt-BR', 'pt-br', labels),
  ] as FakeElement[];
  assert.equal(rows.length, 9);
  for (const row of rows) {
    for (const element of all(row)) {
      assert.ok(ALLOWED_TAGS.has(element.tag), element.tag);
      for (const name of Object.keys(element.attributes)) assert.equal(name, 'dir', 'only dir=auto is ever set');
    }
  }
});

// The validator already refuses these (donations-snapshot.test.ts); this proves the render does not rely on that.
test('a hostile name reaches the page as text only, in a direction-isolated, clipped cell', () => {
  const hostile = [
    '<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '"><svg/onload=alert(1)>', '&lt;b&gt;', '\u202Eevil\u202C', 'javascript:alert(1)',
    'مرحبا 123', 'x'.repeat(500), '</td></tr><tr><td>fake donation',
  ];
  for (const name of hostile) {
    const row = donationRow(doc, { seq: 9, date: '2026-12-03', cents: 2500, name }, 'pt-BR', labels) as FakeElement;
    assert.equal(row.children.length, 4, 'one cell per column: a name cannot add a cell or a row');
    assert.equal(row.children[0]?.children[0]?.textContent, 'nº 9');
    const nameCell = row.children[2];
    const span = nameCell?.children[0];
    assert.equal(span?.textContent, name, 'the name is the text, untouched');
    assert.equal(span?.attributes.dir, 'auto');
    assert.match(span?.className ?? '', /\bdonor-name\b/);
    assert.deepEqual(Object.keys(span?.attributes ?? {}), ['dir']);
    assert.equal(span?.children.length, 0, 'no child element built from the name');
  }
});

test('anonymous is the page label, never an invented name, and carries no dir', () => {
  const row = donationRow(doc, { seq: 9, date: '2026-12-03', cents: 2500, name: null }, 'pt-BR', labels) as FakeElement;
  assert.equal(row.children[0]?.children[0]?.textContent, 'nº 9', 'an anonymous row still shows its number');
  const span = row.children[2]?.children[0];
  assert.equal(span?.textContent, 'anônimo');
  assert.deepEqual(span?.attributes, {});
});

test('the month fields name the open month and its first and last business day, in both locales (site-data 10.1)', () => {
  const rows = { ...snapshot, generatedAt: '2026-12-08T12:00:00Z', received: { ...snapshot.received, count: 1 }, donations: [{ seq: 1, date: '2026-12-01', cents: 2500, name: null }] };
  const pt = monthFields(rows, 'pt-BR', labels.monthPeriod);
  assert.equal(pt?.month.replace(/\s/g, ' '), 'R$ 25,00');
  assert.equal(pt?.monthPeriod, 'dezembro de 2026, de 30/11 a 30/12');
  assert.equal(monthFields(rows, 'en-US', '{month} {year}, from {from} to {to}')?.monthPeriod, 'December 2026, from Nov 30 to Dec 30', 'a day never splits from its month');
  assert.equal(monthFields({ ...rows, received: { ...rows.received, count: 2 } }, 'pt-BR', labels.monthPeriod), undefined);
});

test('amounts carry their direction in words and in the sign, not in colour alone', () => {
  const income = donationRow(doc, snapshot.donations[0]!, 'pt-BR', labels) as FakeElement;
  const [word, amount] = income.children[3]?.children[0]?.children ?? [];
  assert.equal(word?.textContent, 'Entrada ');
  assert.match(word?.className ?? '', /sr-only/);
  assert.equal((amount?.textContent ?? '').replace(/\s/g, ' '), '+ R$ 25,00');
  const spend = expenseRow(doc, snapshot.out[0]!, 'pt-BR', 'pt-br', labels) as FakeElement;
  const [spentWord, spentAmount] = spend.children[4]?.children[0]?.children ?? [];
  assert.equal(spentWord?.textContent, 'Saída ');
  assert.equal((spentAmount?.textContent ?? '').replace(/\s/g, ' '), '− R$ 40,00');
});

test('expense rows translate the category and the person and owner labels and pick the page language of the justification', () => {
  const base = snapshot.out[0]!;
  const text = (payee: string, locale: 'pt-br' | 'en-us'): string[] =>
    (expenseRow(doc, { ...base, payee, justification: { 'pt-br': '<b>pt</b>', 'en-us': '<i>en</i>' } }, 'en-US', locale, labels) as FakeElement).children.map((c) => c.children[0]?.textContent ?? '');
  assert.deepEqual(text('Acme Ltd', 'pt-br').slice(1, 4), ['Domínio', 'Acme Ltd', '<b>pt</b>']);
  const row = expenseRow(doc, { ...base, payee: '\u202Eevil Ltd', justification: { 'pt-br': '\u0645\u0631\u062D\u0628\u0627', 'en-us': 'x' } }, 'pt-BR', 'pt-br', labels) as FakeElement;
  for (const index of [2, 3]) {
    const span = row.children[index]?.children[0];
    assert.match(span?.className ?? '', /\btext-isolate\b/, 'owner text is direction-isolated');
    assert.deepEqual(span?.attributes, { dir: 'auto' });
  }
  assert.equal(text('person', 'en-us')[2], 'Pessoa');
  assert.equal(text('owner', 'en-us')[2], 'Dono');
  assert.equal(text('Acme Ltd', 'en-us')[3], '<i>en</i>');
});

test('an adjustment row shows its sign and the reason of the page language', () => {
  const minus = adjustmentRow(doc, { date: '2026-12-01', cents: -500, reason: { 'pt-br': 'Correção', 'en-us': 'Correction' } }, 'pt-BR', 'pt-br', labels) as FakeElement;
  assert.equal(minus.children[1]?.children[0]?.textContent, 'Correção');
  assert.match(minus.children[1]?.children[0]?.className ?? '', /\btext-isolate\b/);
  assert.deepEqual(minus.children[1]?.children[0]?.attributes, { dir: 'auto' });
  assert.equal((minus.children[2]?.children[0]?.children[1]?.textContent ?? '').replace(/\s/g, ' '), '− R$ 5,00');
});

// A contribution the owner records gets the next number when it is recorded, so a late entry can carry a high number and an old
// day (Design Site IA 16). The cut of 100 stays by number in the service; only the render orders by day.
test('latest contributions are shown by day, newest first, ties by number, whatever order the service sends them in', () => {
  const row = (seq: number, date: string) => ({ seq, date, cents: 1000, name: null });
  const donations = [row(5, '2026-12-03'), row(6, '2026-12-01'), row(7, '2026-12-03'), row(8, '2026-12-07'), row(9, '2026-11-20')];
  const view = { ...snapshot, donations };
  const numbers = (rows: FakeElement[]): string[] => rows.map((each) => each.children[0]?.children[0]?.textContent ?? '');
  const shown = numbers(donationRows(doc, view, 'pt-BR', labels) as FakeElement[]);
  assert.deepEqual(shown, ['nº 8', 'nº 7', 'nº 5', 'nº 6', 'nº 9'], 'a number can run out of sequence now');
  assert.deepEqual(numbers(donationRows(doc, { ...view, donations: [...donations].reverse() }, 'pt-BR', labels) as FakeElement[]), shown, 'the same either way');
  assert.deepEqual(donations.map((each) => each.seq), [5, 6, 7, 8, 9], 'the snapshot itself is not reordered');
});

test('the document is never asked for anything but createElement, and every row is built fresh', () => {
  const made: string[] = [];
  const spy: PanelDocument = { createElement: (tag) => (made.push(tag), new FakeElement(tag)) };
  donationRows(spy, snapshot, 'pt-BR', labels);
  assert.ok(made.length > 0 && made.every((tag) => ALLOWED_TAGS.has(tag)));
});

test('field values are plain formatted strings for the totals, the balance lines and the build time', () => {
  const fields = fieldValues(snapshot, 'pt-BR');
  const flat = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.replace(/\s/g, ' ')]));
  assert.equal(flat.total, 'R$ 275,00');
  assert.equal(flat.count, '8');
  assert.equal(flat.balance, 'R$ 231,85');
  assert.equal(flat.sumReceived, '+ R$ 275,00');
  assert.equal(flat.sumFees, '− R$ 3,15');
  assert.equal(flat.sumOut, '− R$ 40,00');
  assert.equal(flat.sumAdjustments, 'R$ 0,00');
  assert.ok(flat.generatedAt?.includes('04/12/2026'));
  assert.equal(flat.reconciledOn, '01/12/2026');
});

test('expenses and adjustments are shown newest day first whatever order the service sends them in', () => {
  const dates = (rows: { date: string }[]): string[] => rows.map((row) => row.date);
  const asc = [{ date: '2026-11-01' }, { date: '2026-12-01' }, { date: '2026-12-01' }, { date: '2026-10-01' }];
  const sorted = newestFirst(asc.map((row, index) => ({ ...row, index })));
  assert.deepEqual(dates(sorted), ['2026-12-01', '2026-12-01', '2026-11-01', '2026-10-01']);
  assert.deepEqual(sorted.map((row) => row.index), [2, 1, 0, 3], 'among one day the later entry comes first');
  assert.deepEqual(dates(newestFirst([...asc].reverse())), dates(sorted), 'the same either way');
  const base = snapshot.out[0]!;
  const out = [{ ...base, date: '2026-12-02', cents: 100 }, { ...base, date: '2026-12-09', cents: 200 }, { ...base, date: '2026-12-05', cents: 300 }];
  const adjust = (date: string) => ({ date, cents: 1, reason: { 'pt-br': 'a', 'en-us': 'a' } });
  const view = { ...snapshot, out, adjustments: [adjust('2026-12-01'), adjust('2026-12-04')] };
  const firstDates = (rows: FakeElement[]): string[] => rows.map((row) => row.children[0]?.children[0]?.textContent ?? '');
  assert.deepEqual(firstDates(expenseRows(doc, view, 'en-US', 'en-us', labels) as FakeElement[]), ['12/09/2026', '12/05/2026', '12/02/2026']);
  assert.deepEqual(firstDates(adjustmentRows(doc, view, 'en-US', 'en-us', labels) as FakeElement[]), ['12/04/2026', '12/01/2026']);
});

test('a zero-cent adjustment is shown as a plain zero, with a plus sign', () => {
  const row = adjustmentRow(doc, { date: '2026-12-01', cents: 0, reason: { 'pt-br': 'Conferido', 'en-us': 'Checked' } }, 'pt-BR', 'pt-br', labels) as FakeElement;
  assert.equal((row.children[2]?.children[0]?.children[1]?.textContent ?? '').replace(/\s/g, ' '), '+ R$ 0,00');
});

test('a corrected row carries the page word beside the isolated owner text, never inside it (contract 6.13)', () => {
  const base = snapshot.out[0]!;
  const corrected = expenseRow(doc, { ...base, corrected: true }, 'pt-BR', 'pt-br', labels) as FakeElement;
  const cellOf = corrected.children[3]!;
  assert.equal(cellOf.children.length, 2);
  assert.equal(cellOf.children[0]?.className.includes('text-isolate'), true);
  assert.equal(cellOf.children[0]?.textContent, base.justification['pt-br']);
  assert.equal(cellOf.children[1]?.textContent, 'corrigido');
  assert.deepEqual(cellOf.children[1]?.attributes, {}, 'the marker sets no attribute');
  const plain = expenseRow(doc, base, 'pt-BR', 'pt-br', labels) as FakeElement;
  assert.equal(plain.children[3]?.children.length, 1, 'no marker on an ordinary row');
  const adjustment = adjustmentRow(doc, { date: '2026-12-01', cents: -500, reason: { 'pt-br': 'Correção', 'en-us': 'Correction' }, corrected: true }, 'pt-BR', 'pt-br', labels) as FakeElement;
  assert.equal(adjustment.children[1]?.children[1]?.textContent, 'corrigido');
});

test('the withdrawn counts are formatted for the page language', () => {
  const view = { ...snapshot, voided: { out: 1200, adjustments: 0 } };
  assert.equal(fieldValues(view, 'pt-BR').voidedOut, '1.200');
  assert.equal(fieldValues(view, 'en-US').voidedOut, '1,200');
  assert.equal(fieldValues(view, 'en-US').voidedAdjustments, '0');
});

test('critical: each box field of schema 5 shows its own figure and its own period (site-data 10.2)', () => {
  const five = fieldValues({
    ...snapshot, schema: 5,
    received: { ...snapshot.received, feesCents: 5000, feesThrough: '2027-02-03', netCents: 22500 },
    balance: { calculatedCents: 18500, reconciledOn: '2027-02-01', reconciledBy: 'report' },
    boxes: {
      costHelp: { month: '2027-02', targetCents: 50000, creditedCents: 450, missingCents: 49550, previous: { month: '2027-01', creditedCents: 53000, excessCents: 3000 } },
      projectFund: { givenCents: 1100, pendingCents: 7500, fromCostHelpCents: 3200 },
    },
  }, 'pt-BR');
  const expected: Record<string, string> = {
    boxFrom: '01/02/2027', boxTo: '28/02/2027', costCredited: 'R$ 4,50', costTarget: 'R$ 500,00', costMissing: 'R$ 495,50',
    previousFrom: '01/01/2027', previousTo: '31/01/2027', previousCredited: 'R$ 530,00', previousExcess: 'R$ 30,00',
    projectGiven: 'R$ 11,00', projectFromCost: 'R$ 32,00', projectPending: 'R$ 75,00', sumNet: 'R$ 225,00', feesThrough: '03/02/2027',
  };
  for (const [name, value] of Object.entries(expected)) assert.equal(five[name]?.replace(/\s/g, ' '), value, name);
});
