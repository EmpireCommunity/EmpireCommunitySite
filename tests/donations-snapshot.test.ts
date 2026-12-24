import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  MAX_LISTED_DONATIONS, balanceHolds, formatCents, formatDay, formatGeneratedAt, formatSigned, hasData, isDisplayName, parseSnapshot,
} from '../src/lib/donations-snapshot.ts';

// A snapshot shaped like the contract's (donations contract section 6, schema 2), with synthetic values only.
const fixture: Record<string, unknown> = JSON.parse(readFileSync(new URL('./fixtures/transparency-snapshot.json', import.meta.url), 'utf-8'));
const clone = (): Record<string, any> => structuredClone(fixture); // eslint-disable-line @typescript-eslint/no-explicit-any
const withEdit = (edit: (snapshot: Record<string, any>) => void): unknown => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const snapshot = clone();
  edit(snapshot);
  return snapshot;
};

// The latest 100 donations of a history of `count` donations (500 cents each), with the given grand total.
const hundred = (count: number, totalCents: number): Record<string, unknown> => ({
  received: { totalCents, count, feesCents: 315 },
  donations: Array.from({ length: 100 }, (_, i) => ({ seq: count - i, date: '2026-12-01', cents: 500, name: null })),
  balance: { calculatedCents: totalCents - 315 - 4000, reconciledOn: '2026-12-01' },
});

test('the contract-shaped fixture is accepted and keeps every field', () => {
  const snapshot = parseSnapshot(fixture);
  assert.ok(snapshot);
  assert.equal(snapshot.received.count, 8);
  assert.equal(snapshot.donations.length, 8);
  assert.equal(snapshot.donations[0]?.name, null);
  assert.equal(snapshot.donations[1]?.name, 'Example A');
  assert.equal(snapshot.out[0]?.justification['en-us'], 'Yearly domain renewal.');
  assert.ok(balanceHolds(snapshot));
  assert.ok(hasData(snapshot));
});

test('the last second of a real day is a valid generatedAt', () => {
  assert.ok(parseSnapshot(withEdit((s) => { s.generatedAt = '2026-12-31T23:59:59.999Z'; })));
  assert.ok(parseSnapshot(withEdit((s) => { s.generatedAt = '2028-02-29T00:00:00Z'; })), 'a leap day');
});

test('critical: regression: audit.head is null exactly when there are no audit entries, under both schemas (site-data 1.8)', () => {
  const audit = (head: string | null, entries: number) => (s: Record<string, any>): void => { s.audit = { head, entries }; }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const hex = '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0';
  assert.equal(parseSnapshot(withEdit(audit(null, 0)))?.audit.head, null, 'schema 2');
  assert.equal(parseSnapshot(schema4(audit(null, 0)))?.audit.head, null, 'schema 4');
  assert.equal(parseSnapshot(withEdit(audit(null, 1))), undefined, 'no head with an entry');
  assert.equal(parseSnapshot(withEdit(audit(hex, 0))), undefined, 'a head with no entry');
  assert.equal(parseSnapshot(schema4(audit(null, 1))), undefined, 'schema 4: no head with an entry');
  assert.equal(parseSnapshot(schema4(audit(hex, 0))), undefined, 'schema 4: a head with no entry');
});

test('an empty but valid snapshot has no data to show', () => {
  const empty = withEdit((s) => {
    s.received = { totalCents: 0, count: 0, feesCents: 0 };
    s.donations = [];
    s.out = [];
    s.balance = { calculatedCents: 0, reconciledOn: null };
    s.voided = { out: 0, adjustments: 0 };
  });
  const snapshot = parseSnapshot(empty);
  assert.ok(snapshot);
  assert.equal(hasData(snapshot), false);
  const voidedOnly = parseSnapshot(withEdit((s) => {
    s.received = { totalCents: 0, count: 0, feesCents: 0 };
    s.donations = [];
    s.out = [];
    s.balance = { calculatedCents: 0, reconciledOn: null };
    s.voided = { out: 0, adjustments: 2 };
  }));
  assert.ok(voidedOnly);
  assert.equal(hasData(voidedOnly), true, 'a withdrawn row is public trace, so the section stays');
});

test('anything that is not exactly the schema is refused whole (fail closed)', () => {
  const bad: [string, unknown][] = [
    ['not an object', 'x'], ['null', null], ['an array', []],
    ['schema 1', withEdit((s) => { s.schema = 1; })],
    ['schema as a string', withEdit((s) => { s.schema = '2'; })],
    ['an extra top-level key', withEdit((s) => { s.extra = 1; })],
    ['a missing section', withEdit((s) => { delete s.audit; })],
    ['a missing voided object', withEdit((s) => { delete s.voided; })],
    ['voided with a missing key', withEdit((s) => { delete s.voided.adjustments; })],
    ['voided with an extra key', withEdit((s) => { s.voided.other = 0; })],
    ['a negative voided count', withEdit((s) => { s.voided.out = -1; })],
    ['a fractional voided count', withEdit((s) => { s.voided.adjustments = 0.5; })],
    ['a voided count as a string', withEdit((s) => { s.voided.out = '1'; })],
    ['an extra key in a donation', withEdit((s) => { s.donations[0].method = 'pix'; })],
    ['a payer field in a donation', withEdit((s) => { s.donations[0].payer = 'x'; })],
    ['a time of day in a donation date', withEdit((s) => { s.donations[0].date = '2026-12-03T10:00:00Z'; })],
    ['an impossible day', withEdit((s) => { s.donations[0].date = '2026-02-30'; })],
    ['generatedAt without a zone', withEdit((s) => { s.generatedAt = '2026-12-04T06:30:00'; })],
    ['generatedAt on an impossible day', withEdit((s) => { s.generatedAt = '2026-02-30T06:30:00.000Z'; })],
    ['generatedAt in a month 13', withEdit((s) => { s.generatedAt = '2026-13-01T06:30:00Z'; })],
    ['generatedAt at hour 24', withEdit((s) => { s.generatedAt = '2026-12-04T24:00:00Z'; })],
    ['generatedAt at minute 60', withEdit((s) => { s.generatedAt = '2026-12-04T06:60:00Z'; })],
    ['cents as a float', withEdit((s) => { s.donations[0].cents = 25.5; })],
    ['cents as a string', withEdit((s) => { s.donations[0].cents = '2500'; })],
    ['zero cents in a donation', withEdit((s) => { s.donations[0].cents = 0; })],
    ['a negative donation', withEdit((s) => { s.donations[0].cents = -2500; })],
    ['an unsafe integer', withEdit((s) => { s.received.totalCents = 2 ** 60; })],
    ['an unknown expense category', withEdit((s) => { s.out[0].category = 'party'; })],
    ['a justification missing one language', withEdit((s) => { delete s.out[0].justification['en-us']; })],
    ['a control character in a payee', withEdit((s) => { s.out[0].payee = 'Acme\nLtd'; })],
    ['a bidi override in a justification', withEdit((s) => { s.out[0].justification['pt-br'] = 'a\u202Eb'; })],
    ['a source label that is not a plain word', withEdit((s) => { s.sources.received = 'Mercado Pago <b>'; })],
    ['a source that is not text', withEdit((s) => { s.sources.received = 5; })],
    ['owner-declared sections attributed elsewhere', withEdit((s) => { s.sources.out = 'calculated'; })],
    ['the balance not marked as calculated', withEdit((s) => { s.sources.balance = 'owner'; })],
    ['a non-hex audit head', withEdit((s) => { s.audit.head = 'zz'.repeat(20); })],
    ['more than the latest 100 donations', withEdit((s) => {
      s.donations = Array.from({ length: MAX_LISTED_DONATIONS + 1 }, (_, i) => ({ seq: 200 - i, date: '2026-12-01', cents: 500, name: null }));
      s.received = { totalCents: 500 * 101, count: 101, feesCents: 0 };
      s.balance.calculatedCents = 500 * 101 - 4000;
    })],
  ];
  for (const [label, input] of bad) assert.equal(parseSnapshot(input), undefined, label);
});

test('figures that do not add up are refused: balance identity, listed totals, seq order, count', () => {
  const bad: [string, unknown][] = [
    ['balance off by a cent', withEdit((s) => { s.balance.calculatedCents += 1; })],
    ['fees not in the balance', withEdit((s) => { s.received.feesCents += 5; })],
    ['an expense not in the balance', withEdit((s) => { s.out[0].cents += 5; })],
    ['total different from the listed sum when the list is the whole history', withEdit((s) => { s.received.totalCents += 100; s.balance.calculatedCents += 100; })],
    ['count lower than the listed rows', withEdit((s) => { s.received.count = 7; })],
    ['count above the rows when nothing was truncated', withEdit((s) => { s.received.count = 5; s.donations = s.donations.slice(0, 3); s.received.totalCents = 13500; s.balance.calculatedCents = 13500 - 315 - 4000; })],
    ['a count with an empty list', withEdit((s) => { s.donations = []; })],
    ['seq repeated', withEdit((s) => { s.donations[1].seq = 8; })],
    ['seq not newest first', withEdit((s) => { s.donations.reverse(); })],
    ['a total below the listed donations when the list is only part of the history', withEdit((s) => { Object.assign(s, hundred(120, 1)); })],
    ['more history than 100 rows but a short list', withEdit((s) => { s.received = { totalCents: 99000, count: 120, feesCents: 315 }; s.balance.calculatedCents = 99000 - 315 - 4000; })],
  ];
  for (const [label, input] of bad) assert.equal(parseSnapshot(input), undefined, label);
  const adjusted = withEdit((s) => {
    s.adjustments = [{ date: '2026-12-01', cents: -500, reason: { 'pt-br': 'Correção.', 'en-us': 'Correction.' } }];
    s.balance.calculatedCents = 27500 - 315 - 4000 - 500;
  });
  assert.ok(parseSnapshot(adjusted), 'a signed adjustment that keeps the identity is accepted');
  const zero = withEdit((s) => { s.adjustments = [{ date: '2026-12-01', cents: 0, reason: { 'pt-br': 'Conferido.', 'en-us': 'Checked.' } }]; });
  assert.ok(parseSnapshot(zero), 'a zero-cent adjustment does not hide the panel');
  assert.equal(parseSnapshot(withEdit((s) => { s.adjustments = [{ date: '2026-12-01', cents: 0.5, reason: { 'pt-br': 'a', 'en-us': 'a' } }]; })), undefined, 'cents stay integers');
});

test('voided is required, also on an empty history, and kept as parsed', () => {
  assert.deepEqual(parseSnapshot(withEdit(() => {}))?.voided, { out: 1, adjustments: 0 });
  assert.deepEqual(parseSnapshot(withEdit((s) => { s.voided = { out: 0, adjustments: 0 }; }))?.voided, { out: 0, adjustments: 0 });
});

test('the optional corrected marker (contract 6.13) is accepted only as true on out and adjustments rows, and the text limit is 280', () => {
  const marked = parseSnapshot(withEdit((s) => {
    s.out[0].corrected = true;
    s.adjustments = [{ date: '2026-12-01', cents: 0, reason: { 'pt-br': 'a', 'en-us': 'a' }, corrected: true }];
  }));
  assert.ok(marked, 'a corrected row is accepted');
  assert.equal(marked.out[0]?.corrected, true);
  assert.equal(marked.adjustments[0]?.corrected, true);
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].corrected = false; })), undefined, 'false is not a contract value');
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].corrected = 'true'; })), undefined, 'a string is not a boolean');
  assert.equal(parseSnapshot(withEdit((s) => { s.donations[0].corrected = true; })), undefined, 'a donation row has no marker');
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].justification['pt-br'] = 'a'.repeat(281); })), undefined, 'a justification over 280 characters');
  assert.ok(parseSnapshot(withEdit((s) => { s.out[0].justification['pt-br'] = 'a'.repeat(280); })), 'exactly 280 is fine');
});

test('owner text is counted in graphemes, not UTF-16 units, and refuses every format character', () => {
  const emoji = '\u{1F600}'; // one grapheme, 2 UTF-16 units
  assert.ok(parseSnapshot(withEdit((s) => { s.out[0].justification['pt-br'] = emoji.repeat(280); })), '280 clusters of 2 units');
  assert.ok(parseSnapshot(withEdit((s) => { s.out[0].justification['en-us'] = 'e\u0301'.repeat(200); })), '200 accented letters of 2 units');
  assert.ok(parseSnapshot(withEdit((s) => { s.out[0].payee = 'e\u0301'.repeat(80); })), 'payee: 80 clusters');
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].payee = 'e\u0301'.repeat(81); })), undefined, 'payee: 81 clusters');
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].justification['pt-br'] = emoji.repeat(281); })), undefined, '281 clusters');
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].justification['pt-br'] = 'a\u202Eb'; })), undefined, 'a bidi override');
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].justification['pt-br'] = 'a\u200Bb'; })), undefined, 'a zero-width space');
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].justification['pt-br'] = '\u{1F468}\u200D\u{1F469}'; })), undefined, 'a zero-width joiner, as in the builder');
  assert.equal(parseSnapshot(withEdit((s) => { s.out[0].payee = 'a\u200Cb'; })), undefined, 'a zero-width non-joiner');
});

test('a gap in seq (a refund) is fine and a list longer than it shows (count above the rows) is fine', () => {
  const gap = withEdit((s) => {
    s.donations = s.donations.filter((d: { seq: number }) => d.seq !== 5);
    s.received = { totalCents: 27500 - 5000, count: 7, feesCents: 315 };
    s.balance.calculatedCents = 27500 - 5000 - 315 - 4000;
  });
  assert.ok(parseSnapshot(gap));
  assert.ok(parseSnapshot(withEdit((s) => { Object.assign(s, hundred(120, 60000)); })), 'the latest 100 rows of a longer history');
  assert.ok(parseSnapshot(withEdit((s) => { Object.assign(s, hundred(100, 50000)); })), 'exactly 100 rows, all of the history');
});

// Display names: the one field a stranger writes. Each of these is refused by the read side too (contract section 2).
test('hostile or disallowed display names fail validation, on any donation row', () => {
  const hostile = [
    '<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '"><svg/onload=alert(1)>', "';DROP TABLE donations;--",
    '\u202Eevil', 'a\u202Db', 'zero\u200Bwidth', 'a\u2066b\u2069', 'line\nbreak', 'tab\there', ' leading', 'trailing ', '   ', '',
    '@admin', 'name.with.dot', 'a:b', 'a/b', 'https://x', 'emoji \u{1F600}', 'a'.repeat(21), '\uD800', 'x\u0000y',
    '\u2028', 'a\u2029b',
    'P\u0430ypal', 'Ivan \u0418\u0432\u0430\u043D', 'a\u03B1', '\u0561b', '\u13A0b', '\u3055\u304F\u3089\u6851', '\u30AB\u3042', 'x\u00B2', '\u00BD', 'Maria \u216B', 'a\u2460', '12345', '11 9 8765 4321', 'a1b2c3d4e5',
  ];
  for (const name of hostile) {
    assert.equal(isDisplayName(name), false, JSON.stringify(name));
    assert.equal(parseSnapshot(withEdit((s) => { s.donations[1].name = name; })), undefined, JSON.stringify(name));
  }
  assert.equal(parseSnapshot(withEdit((s) => { s.donations[1].name = 5; })), undefined, 'a number is not a name');
});

test('allowed display names pass: any script, digits, the allowed punctuation and graphemes counted not code units', () => {
  const ok = ['\u0440\u0456\u0445', '\u03B1\u03B2\u03B3', '\u3055\u304F\u3089', '\u30AB\u30BF\u30AB\u30CA', '\u6851\u6821', 'Jo\u00E3o 10 Silva', 'Ana 2026 \u00C7a', 'Jos\u00E9 \u00C9mile', '1234', 'Ana 2026', '\u0661\u0662\u0663', 'Maria', 'João 10', 'Ana-Clara', "O'Neil", 'a_b', 'Привет', '李小龍', 'مرحبا', 'x\u0301'.repeat(20), 'x'.repeat(20), 'x\u0301\u0302'];
  for (const name of ok) assert.equal(isDisplayName(name), true, name);
  // A letter of the Common script (a modifier letter) is ignored like a digit or a space, so it neither breaks nor joins a script (CodeRabbit).
  assert.equal(isDisplayName("O\u02B9Neil"), true, 'Latin letters around a Common modifier letter');
  assert.equal(isDisplayName('\u02B9\u02B9'), true, 'letters of no one script');
  assert.equal(isDisplayName('O\u02B9\u043D'), false, 'a Common letter does not hide a Latin and Cyrillic mix');
  assert.equal(isDisplayName('x'.repeat(21)), false);
  assert.equal(isDisplayName('x\u0301'.repeat(21)), false);
  assert.equal(isDisplayName('x\u0301\u0302\u0303'), false, 'three combining marks in one grapheme (contract G2)');
  assert.equal(isDisplayName('x' + '\u0301'.repeat(160)), false, 'a stack of marks is refused by the marks rule, not by a code-unit cap');
});

test('a donor name must equal its own NFKC form, as the service publishes it (Sentinela S10)', () => {
  assert.equal(isDisplayName('Jo\u00E3o'), true, 'composed');
  assert.equal(isDisplayName('Jo\u0061\u0303o'), false, 'the same name decomposed: not the form the service publishes');
  assert.equal(isDisplayName('\u0065\u0301'), false, 'e and a combining acute');
  assert.equal(isDisplayName('\uFF21na'), false, 'a fullwidth letter, which NFKC folds to a plain one');
  assert.equal(isDisplayName('\u1112\u1161\u11AB'), false, 'Hangul jamo, which NFKC composes');
  assert.equal(isDisplayName('x\u0301'), true, 'a mark with no composed form is already NFKC');
  assert.equal(parseSnapshot(withEdit((s) => { s.donations[1].name = 'Jo\u0061\u0303o'; })), undefined, 'one decomposed name refuses the whole snapshot');
  assert.ok(parseSnapshot(withEdit((s) => { s.donations[1].name = 'Jo\u00E3o'; })));
});

test('without Intl.Segmenter (older browsers) names are still counted by base character, marks joined to the one before', () => {
  const original = Intl.Segmenter;
  Reflect.deleteProperty(Intl, 'Segmenter');
  try {
    assert.equal(typeof Intl.Segmenter, 'undefined');
    assert.equal(isDisplayName('x\u0301'.repeat(20)), true, '20 base characters with a mark each');
    assert.equal(isDisplayName('x\u0301'.repeat(21)), false);
    assert.equal(isDisplayName('x\u0301\u0302\u0303'), false);
  } finally {
    Reflect.defineProperty(Intl, 'Segmenter', { value: original, configurable: true, writable: true });
  }
  assert.equal(typeof Intl.Segmenter, 'function');
});

// Schema 4 (donations contract 6.40 section 6, site-data 1.6): the same history with the fee total rounded down to R$ 50, the
// day the fees are posted through, the net, and who checked the balance. `generatedAt` is 2026-12-04 in São Paulo.
const schema4 = (edit: (snapshot: Record<string, any>) => void = () => {}): unknown => withEdit((s) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  s.schema = 4;
  s.received = { totalCents: 27500, count: 8, feesCents: 5000, feesThrough: '2026-12-03', netCents: 22500 };
  s.balance = { calculatedCents: 18500, reconciledOn: '2026-12-01', reconciledBy: 'report' };
  edit(s);
});
/** A fee figure with the net and the balance that follow from it, so only the figure itself can be wrong. */
const withFees = (s: Record<string, any>, feesCents: number): void => { // eslint-disable-line @typescript-eslint/no-explicit-any
  Object.assign(s.received, { feesCents, netCents: 27500 - feesCents });
  s.balance.calculatedCents = 27500 - feesCents - 4000;
};

test('critical: schema 4 is accepted with every field, and schema 2 still is', () => {
  const parsed = parseSnapshot(schema4());
  assert.ok(parsed?.schema === 4);
  assert.deepEqual(parsed.received, { totalCents: 27500, count: 8, feesCents: 5000, feesThrough: '2026-12-03', netCents: 22500 });
  assert.deepEqual(parsed.balance, { calculatedCents: 18500, reconciledOn: '2026-12-01', reconciledBy: 'report' });
  assert.ok(balanceHolds(parsed));
  assert.equal(parseSnapshot(fixture)?.schema, 2);
  const accepted: [string, unknown][] = [
    ['checked by the owner', schema4((s) => { s.balance.reconciledBy = 'owner'; })],
    ['never checked', schema4((s) => { Object.assign(s.balance, { reconciledOn: null, reconciledBy: null }); })],
    ['no fee posted yet', schema4((s) => { withFees(s, 0); })],
    ['two steps of fees', schema4((s) => { withFees(s, 10000); })],
    ['fees posted through the São Paulo day of generatedAt', schema4((s) => { s.generatedAt = '2026-12-04T02:00:00Z'; })],
    ['a net below zero after refunds', schema4((s) => { withFees(s, 30000); })],
  ];
  for (const [label, input] of accepted) assert.ok(parseSnapshot(input), label);
});

test('critical: schema 4 refuses the whole snapshot on any broken check or shape (site-data 1.6)', () => {
  const bad: [string, unknown][] = [
    ['fees that are no multiple of R$ 50', schema4((s) => { withFees(s, 3000); })],
    ['negative fees', schema4((s) => { withFees(s, -5000); })],
    ['a net that is not total minus fees', schema4((s) => { s.received.netCents += 1; })],
    ['a net as a string', schema4((s) => { s.received.netCents = '22500'; })],
    ['a balance off by a cent', schema4((s) => { s.balance.calculatedCents += 1; })],
    // 02:00 UTC on 04 is still 03 in São Paulo.
    ['fees posted through a day after generatedAt in São Paulo', schema4((s) => { s.generatedAt = '2026-12-04T02:00:00Z'; s.received.feesThrough = '2026-12-04'; })],
    ['an impossible feesThrough', schema4((s) => { s.received.feesThrough = '2026-11-31'; })],
    ['no feesThrough', schema4((s) => { delete s.received.feesThrough; })],
    ['no net', schema4((s) => { delete s.received.netCents; })],
    ['an owner-recorded count', schema4((s) => { s.received.recordedCount = 1; })],
    ['an owner-recorded sum', schema4((s) => { s.received.recordedCents = 500; })],
    ['no reconciledBy', schema4((s) => { delete s.balance.reconciledBy; })],
    ['an unknown checker', schema4((s) => { s.balance.reconciledBy = 'bank'; })],
    ['a checker with no date', schema4((s) => { s.balance.reconciledOn = null; })],
    ['a date with no checker', schema4((s) => { s.balance.reconciledBy = null; })],
    ['schema 4 keys under schema 2', schema4((s) => { s.schema = 2; })],
    ['schema 2 keys under schema 4', withEdit((s) => { s.schema = 4; })],
    ['schema 3, never published', schema4((s) => { s.schema = 3; })],
    ['schema 5 without boxes', schema4((s) => { s.schema = 5; })],
    ['an extra key in balance', schema4((s) => { s.balance.checkedBy = 'owner'; })],
    ['schema 4 as a string', schema4((s) => { s.schema = '4'; })],
  ];
  for (const [label, input] of bad) assert.equal(parseSnapshot(input), undefined, label);
});

// Schema 5 (donations contract phase 3, MO-8; site-data 10.2): schema 4 plus the two boxes of the monthly contributions.
const schema5 = (edit: (snapshot: Record<string, any>) => void = () => {}): unknown => schema4((s) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  s.schema = 5;
  s.sources.received = 'gateways';
  s.boxes = {
    costHelp: { month: '2026-12', targetCents: 1000, creditedCents: 450, missingCents: 550, previous: { month: '2026-11', creditedCents: 3000, excessCents: 2000 } },
    projectFund: { givenCents: 10000, pendingCents: 7500, fromCostHelpCents: 2000 },
  };
  edit(s);
});

test('critical: schema 5 is accepted with a previous month and without one, across the turn of the year, beside 2 and 4', () => {
  const parsed = parseSnapshot(schema5());
  assert.ok(parsed?.schema === 5);
  assert.deepEqual(parsed.boxes.costHelp.previous, { month: '2026-11', creditedCents: 3000, excessCents: 2000 });
  assert.deepEqual(parsed.boxes.projectFund, { givenCents: 10000, pendingCents: 7500, fromCostHelpCents: 2000 });
  const january = parseSnapshot(schema5((s) => {
    s.generatedAt = '2027-01-05T06:00:00Z';
    s.received.feesThrough = '2027-01-04';
    Object.assign(s.boxes.costHelp, { month: '2027-01', previous: { month: '2026-12', creditedCents: 3000, excessCents: 2000 } });
  }));
  assert.ok(january?.schema === 5 && january.boxes.costHelp.month === '2027-01');
  const accepted: [string, unknown][] = [
    ['no previous month', schema5((s) => { s.boxes.costHelp.previous = null; s.boxes.projectFund.fromCostHelpCents = 0; })],
    ['more promised than was ever received', schema5((s) => { s.boxes.projectFund.pendingCents = 9_999_900; })],
    ['a previous month under another target', schema5((s) => { s.boxes.costHelp.previous.excessCents = 500; })],
    ['the target passed', schema5((s) => { Object.assign(s.boxes.costHelp, { creditedCents: 1200, missingCents: 0 }); })],
    ['schema 4', schema4()],
    ['schema 2', fixture],
  ];
  for (const [label, input] of accepted) assert.ok(parseSnapshot(input), label);
});

test('critical: schema 5 refuses the whole snapshot on any one broken check or shape (site-data 10.2)', () => {
  const cost = (patch: Record<string, unknown>) => schema5((s) => { Object.assign(s.boxes.costHelp, patch); });
  const fund = (patch: Record<string, unknown>) => schema5((s) => { Object.assign(s.boxes.projectFund, patch); });
  const previous = (patch: Record<string, unknown>) => schema5((s) => { Object.assign(s.boxes.costHelp.previous, patch); });
  const bad: [string, unknown][] = [
    ['no boxes', schema5((s) => { delete s.boxes; })],
    ['boxes under schema 4', schema5((s) => { s.schema = 4; })],
    ['another source label', schema5((s) => { s.sources.received = 'gateway'; })],
    ['an extra key in boxes', schema5((s) => { s.boxes.other = 0; })],
    ['no promised figure', schema5((s) => { delete s.boxes.projectFund.pendingCents; })],
    ['a negative promised figure', fund({ pendingCents: -1 })],
    ['a promised figure as a string', fund({ pendingCents: '7500' })],
    ['a projected figure on Cost Help', cost({ pendingCents: 0 })],
    ['a projected figure beside the boxes', schema5((s) => { s.boxes.pendingCents = 0; })],
    ['a kind on a contribution row', schema5((s) => { s.donations[0].kind = 'monthly'; })],
    ['a month that is not that of feesThrough', cost({ month: '2026-11' })],
    ['no target', cost({ targetCents: 0, missingCents: 0 })],
    ['a fraction of a cent', cost({ creditedCents: 450.5, missingCents: 549.5 })],
    ['a negative figure', cost({ creditedCents: -1, missingCents: 1001 })],
    ['a missing figure that does not follow', cost({ missingCents: 551 })],
    ['a previous month that is not the one just before', previous({ month: '2026-10' })],
    ['an excess above what that month credited', schema5((s) => { s.boxes.costHelp.previous.excessCents = 3001; s.boxes.projectFund.fromCostHelpCents = 3001; })],
    ['an extra key in previous', previous({ note: '' })],
    ['less passed to the fund than the last excess', fund({ fromCostHelpCents: 1999 })],
    ['boxes above what was received', fund({ givenCents: 27500 - 450 - 3000 + 1 })],
    ['a fee figure schema 4 would refuse', schema5((s) => { withFees(s, 3000); })],
    ['schema 3', schema5((s) => { s.schema = 3; })],
    ['schema 6', schema5((s) => { s.schema = 6; })],
  ];
  for (const [label, input] of bad) assert.equal(parseSnapshot(input), undefined, label);
});

test('money, day and time formatting follow the page language and never read the clock', () => {
  assert.equal(formatCents(538499, 'pt-BR').replace(/\s/g, ' '), 'R$ 5.384,99');
  assert.equal(formatCents(538499, 'en-US'), 'R$5,384.99');
  assert.equal(formatSigned(2500, 'pt-BR', 'in').replace(/\s/g, ' '), '+ R$ 25,00');
  assert.equal(formatSigned(4000, 'en-US', 'out'), '− R$40.00');
  assert.equal(formatDay('2026-12-03', 'pt-BR'), '03/12/2026');
  assert.equal(formatDay('2026-12-03', 'en-US'), '12/03/2026');
  const sampa = formatGeneratedAt('2026-12-04T06:30:00.000Z', 'pt-BR');
  assert.ok(sampa.includes('04/12/2026') && sampa.includes('03:30'), sampa);
});

test('critical: schema 5 refuses a box figure that is not whole cents of at least zero, one field at a time', () => {
  const bad: [string, unknown][] = [
    ['previous credited with a fraction of a cent', schema5((s) => { s.boxes.costHelp.previous.creditedCents = 3000.5; })],
    ['previous excess below zero', schema5((s) => { s.boxes.costHelp.previous.excessCents = -1; })],
    ['given below zero', schema5((s) => { s.boxes.projectFund.givenCents = -1; })],
    ['passed from Cost Help with a fraction of a cent', schema5((s) => { s.boxes.projectFund.fromCostHelpCents = 2000.5; })],
  ];
  for (const [label, input] of bad) assert.equal(parseSnapshot(input), undefined, label);
});

test('critical: schema 5 accepts the equal cases: the contract example of an empty month, and boxes holding all that was received', () => {
  const empty = schema5((s) => {
    Object.assign(s.boxes.costHelp, { creditedCents: 0, missingCents: 1000, previous: { month: '2026-11', creditedCents: 0, excessCents: 0 } });
    Object.assign(s.boxes.projectFund, { givenCents: 0, pendingCents: 0, fromCostHelpCents: 0 });
  });
  assert.ok(parseSnapshot(empty), 'previous month with nothing');
  const whole = schema5((s) => { s.boxes.projectFund.givenCents = s.received.totalCents - 450 - 3000; });
  assert.ok(parseSnapshot(whole), 'the boxes sum to the total');
});
