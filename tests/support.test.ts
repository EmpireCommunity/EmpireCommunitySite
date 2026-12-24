import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { assertReceivedByToday, assertSupportersAllowed, deriveTotals, formatBrl } from '../src/lib/support-rules.ts';
import { SupportSchema } from '../src/schemas/support.ts';

const both = (text: string) => ({ 'pt-br': text, 'en-us': text });
const part = { id: 'ram', name: both('RAM'), category: 'memory', quantity: 2, unitPriceCents: 50_000, status: 'purchased', acquiredOn: '2026-11-01' };
const support = {
  schemaVersion: 1,
  verified: { on: '2026-11-10', by: 'owner' },
  donations: { status: 'not-open' },
  goal: { id: 'xeon-server', title: both('Meta'), description: both('Texto'), targetCents: 300_000 },
  parts: [part],
};

describe('support schema (D-28)', () => {
  test('accepts the contract shape, with or without parts', () => {
    assert.equal(SupportSchema.safeParse(support).success, true);
    assert.equal(SupportSchema.safeParse({ ...support, parts: [] }).success, true);
    assert.equal(SupportSchema.safeParse({ ...support, donations: { status: 'open' } }).success, true, 'open is a valid state (P2-09)');
    assert.equal(SupportSchema.safeParse({ ...support, donations: { status: 'open', openPhases: [] } }).success, true, 'no phase 3 path open');
    assert.equal(SupportSchema.safeParse({ ...support, donations: { status: 'open', openPhases: ['a'] } }).success, true, 'path A (P3-SITE-A)');
    const portalUrl = 'https://billing.stripe.com/p/login/aB3';
    const parses = (donations: Record<string, unknown>) => SupportSchema.safeParse({ ...support, donations: { status: 'open', ...donations } }).success;
    assert.equal(parses({ openPhases: ['a', 'b'], portalUrl }), true, 'monthly (MS-2)');
    assert.equal(parses({ openPhases: ['a'], portalUrl }), true, 'the portal link is kept without b');
    assert.equal(parses({ openPhases: ['a', 'b'] }), false, 'b needs the portal link');
    assert.equal(parses({ openPhases: ['b'], portalUrl }), false, 'b needs a');
    assert.equal(parses({ openPhases: ['a', 'c'] }), false, 'c waits for b (D-150)');
    assert.equal(parses({ openPhases: ['a', 'b', 'c'], portalUrl }), false, 'c waits for its own release');
    for (const bad of [
      'https://billing.stripe.com/p/login/test_aB3', 'https://billing.stripe.com/p/login/aB3?x=1', 'https://billing.stripe.com/p/login/aB3#x',
      'https://billing.stripe.com/p/login/', `https://billing.stripe.com/p/login/${'a'.repeat(101)}`, 'https://billing.stripe.com.example/p/login/aB3',
      'http://billing.stripe.com/p/login/aB3',
    ]) assert.equal(parses({ openPhases: ['a'], portalUrl: bad }), false, bad);
    assert.equal(SupportSchema.safeParse({ ...support, donations: { status: 'open', openPhases: ['c'] } }).success, false, 'C needs A');
  });

  const rejected: [string, unknown][] = [
    ['a status that is neither not-open nor open', { ...support, donations: { status: 'opening' } }],
    ['an open status with a payment field', { ...support, donations: { status: 'open', gateway: 'x' } }],
    ['a Pix field', { ...support, pix: 'key' }],
    ['a payment field inside donations', { ...support, donations: { status: 'not-open', gateway: 'x' } }],
    ['a phase 3 path that is not built on the site', { ...support, donations: { status: 'open', openPhases: ['b'] } }],
    ['path A listed twice', { ...support, donations: { status: 'open', openPhases: ['a', 'a'] } }],
    ['path A while not open', { ...support, donations: { status: 'not-open', openPhases: ['a'] } }],
    ['no verified block', { ...support, verified: undefined }],
    ['a part without a Portuguese or English name', { ...support, parts: [{ ...part, name: { 'pt-br': 'RAM' } }] }],
    ['a purchased part without acquiredOn', { ...support, parts: [{ ...part, acquiredOn: undefined }] }],
    ['a needed part with acquiredOn', { ...support, parts: [{ ...part, status: 'needed' }] }],
    ['a fractional price', { ...support, parts: [{ ...part, unitPriceCents: 10.5 }] }],
    ['a zero goal', { ...support, goal: { ...support.goal, targetCents: 0 } }],
    ['duplicate part ids', { ...support, parts: [part, part] }],
  ];
  for (const [label, input] of rejected) {
    test(`rejects ${label}`, () => assert.equal(SupportSchema.safeParse(input).success, false));
  }
});

const consent = { given: true, isAdult: true, recordedOn: '2026-12-09', evidenceRef: 'ref-001', scope: ['nickname'], historyNoticeGiven: true, reviewOn: '2027-12-09' };
const received = { id: 'hdd', name: both('HD'), quantity: 2 };
const named = { ...received, supporter: { nickname: 'Exemplo', consent } };
const withReceived = (entry: unknown) => SupportSchema.safeParse({ ...support, receivedParts: [entry] }).success;

describe('parts received from supporters (PLAN-INKIND)', () => {
  test('accepts an entry with or without date and supporter', () => {
    for (const entry of [received, { ...received, receivedOn: '2026-12-01' }, named]) assert.equal(withReceived(entry), true);
  });

  const rejected: [string, unknown][] = [
    ['a price', { ...received, unitPriceCents: 100 }],
    ['an amount', { ...received, amountCents: 100 }],
    ['no quantity', { ...received, quantity: 0 }],
    ['a supporter without consent', { ...received, supporter: { nickname: 'Exemplo' } }],
    ['a consent that does not cover the nickname', { ...received, supporter: { nickname: 'Exemplo', consent: { ...consent, scope: ['name'] } } }],
    ['a consent that was not given', { ...received, supporter: { nickname: 'Exemplo', consent: { ...consent, given: false } } }],
    ['a supporter with another personal field', { ...received, supporter: { nickname: 'Exemplo', consent, name: 'x' } }],
  ];
  for (const [label, entry] of rejected) {
    test(`rejects ${label}`, () => assert.equal(withReceived(entry), false));
  }
  test('rejects duplicate ids', () => assert.equal(SupportSchema.safeParse({ ...support, receivedParts: [received, received] }).success, false));
  test('rejects a consent scope wider than the nickname', () => {
    assert.equal(withReceived({ ...received, supporter: { nickname: 'Exemplo', consent: { ...consent, scope: ['nickname', 'name'] } } }), false);
  });

  test('receivedOn is not after the build day in São Paulo', () => {
    const list = SupportSchema.parse({ ...support, receivedParts: [{ ...received, receivedOn: '2026-12-09' }] }).receivedParts;
    assert.doesNotThrow(() => assertReceivedByToday(list, new Date('2026-12-10T02:00:00Z')), 'still the 9th in São Paulo');
    assert.throws(() => assertReceivedByToday(list, new Date('2026-12-09T02:00:00Z')), /hdd/);
  });

  test('critical: no supporter name is built while the Privacy Policy is below 3.1 in either locale', () => {
    const list = SupportSchema.parse({ ...support, receivedParts: [named] }).receivedParts;
    assert.doesNotThrow(() => assertSupportersAllowed(list, ['3.1', '3.1']));
    assert.doesNotThrow(() => assertSupportersAllowed(list, ['4.0', '3.10']));
    for (const versions of [['3.0', '3.0'], ['3.1', '3.0'], ['2.9', '2.9'], ['3.1', undefined], []]) {
      assert.throws(() => assertSupportersAllowed(list, versions), /hdd/, JSON.stringify(versions));
    }
    assert.doesNotThrow(() => assertSupportersAllowed(SupportSchema.parse({ ...support, receivedParts: [received] }).receivedParts, ['3.0', '3.0']), 'no name, no gate');
    assert.doesNotThrow(() => assertSupportersAllowed(undefined, []));
  });
});

describe('support totals', () => {
  const parts = [
    { ...part, status: 'purchased' as const },
    { ...part, id: 'cpu', unitPriceCents: 100_000, quantity: 1, status: 'donated' as const },
    { ...part, id: 'psu', unitPriceCents: 90_000, quantity: 1, status: 'needed' as const, acquiredOn: undefined },
  ];

  test('counts only parts already bought or donated, as quantity x unit price', () => {
    assert.deepEqual(deriveTotals(parts as never, 300_000), { securedCents: 200_000, remainingCents: 100_000, progress: 200_000 / 300_000 });
  });

  test('caps at the goal and reaches zero remaining', () => {
    assert.deepEqual(deriveTotals(parts as never, 150_000), { securedCents: 200_000, remainingCents: 0, progress: 1 });
  });

  test('is zero with no parts', () => {
    assert.deepEqual(deriveTotals([], 300_000), { securedCents: 0, remainingCents: 300_000, progress: 0 });
  });
});

test('formats BRL as a currency per locale, with cents only when present', () => {
  // Intl writes a no-break space after "R$" in pt-BR.
  assert.equal(formatBrl(300_000, 'pt-br'), 'R$\u00a03.000');
  assert.equal(formatBrl(300_000, 'en-us'), 'R$3,000');
  assert.equal(formatBrl(123_450, 'pt-br'), 'R$\u00a01.234,50');
  assert.equal(formatBrl(123_450, 'en-us'), 'R$1,234.50');
});
