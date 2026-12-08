import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { PINNED_HEADERS, pageFindings, parseBaseline, reachProblem, type Answer, type Baseline } from '../scripts/pay-monitor/lib.ts';
import { compare, reach } from '../scripts/pay-monitor/monitor.ts';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const headers = Object.fromEntries(PINNED_HEADERS.map((name) => [name, name === 'content-security-policy-report-only' ? null : `value of ${name}`]));
const sent = Object.fromEntries(Object.entries(headers).filter((entry): entry is [string, string] => entry[1] !== null));
const baseline: Baseline = { targets: [{ id: 'stripe-pt-br', path: '/pt-br/probe/stripe', accept: [{ status: 200, headers, bodySha256: HASH_A, assets: { '/assets/page.js': HASH_B } }] }] };
const page: Answer = { status: 200, headers: sent, bodySha256: HASH_A };
const asset: Answer = { status: 200, headers: {}, bodySha256: HASH_B };
const observe = (over: Partial<Answer> = {}, script: Answer = asset) => ({ id: 'stripe-pt-br', page: { ...page, ...over }, assets: { '/assets/page.js': script } });
const target = baseline.targets[0]!;

test('the committed baseline is empty, and an empty baseline never passes', () => {
  assert.throws(() => parseBaseline('{"targets":[]}'), /invalid baseline/);
  const run = spawnSync(process.execPath, ['scripts/pay-monitor/monitor.ts', 'reach', '/nonexistent'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /invalid or empty baseline/);
});

test('a 200 variant must pin every header and the body; ids and paths are closed shapes', () => {
  assert.deepEqual(parseBaseline(JSON.stringify(baseline)), baseline);
  const loose = (change: (copy: Baseline) => void) => {
    const copy = structuredClone(baseline);
    change(copy);
    assert.throws(() => parseBaseline(JSON.stringify(copy)), /invalid baseline/);
  };
  loose((copy) => { delete copy.targets[0]!.accept[0]!.headers!['referrer-policy']; });
  loose((copy) => { delete copy.targets[0]!.accept[0]!.bodySha256; });
  loose((copy) => { copy.targets[0]!.path = '//evil.example/x'; });
  loose((copy) => { copy.targets[0]!.id = 'x\n::set-output'; });
  loose((copy) => { copy.targets[0]!.accept = []; });
  loose((copy) => { copy.targets.push(copy.targets[0]!); });
});

test('a matching page passes; each change is a fixed finding without any value of the answer', () => {
  assert.deepEqual(pageFindings(target, observe()), []);
  assert.deepEqual(pageFindings(target, observe({ bodySha256: HASH_B })), ['stripe-pt-br body']);
  assert.deepEqual(pageFindings(target, observe({ status: 404 })), ['stripe-pt-br status']);
  assert.deepEqual(pageFindings(target, observe({ headers: { ...sent, 'referrer-policy': 'unsafe-url' } })), ['stripe-pt-br header referrer-policy']);
  assert.deepEqual(pageFindings(target, observe({ headers: { ...sent, 'content-security-policy-report-only': 'x' } })), ['stripe-pt-br header content-security-policy-report-only']);
  assert.deepEqual(pageFindings(target, observe({ headers: { ...sent, 'set-cookie': 'a=1', 'cf-cache-status': 'HIT' } })), ['stripe-pt-br cookie', 'stripe-pt-br cached']);
  assert.deepEqual(pageFindings(target, observe({}, { ...asset, bodySha256: HASH_A })), ['stripe-pt-br asset 1']);
});

test('a second accepted variant covers a release, and a closed page expects 404', () => {
  const both = { ...target, accept: [...target.accept, { ...target.accept[0]!, bodySha256: HASH_B }] };
  assert.deepEqual(pageFindings(both, observe({ bodySha256: HASH_B })), []);
  const closed = { ...target, accept: [{ status: 404 }] };
  assert.deepEqual(pageFindings(closed, observe({ status: 404 })), []);
  assert.deepEqual(pageFindings(closed, observe()), ['stripe-pt-br status']);
});

test('challenges, server errors and failed fetches are transient kinds; nothing observed is never a pass (PC-R4, PC-R5)', async () => {
  assert.equal(reachProblem({ ...page, status: 403 }), 'edge-challenge');
  assert.equal(reachProblem({ ...page, headers: { 'cf-mitigated': 'challenge' } }), 'edge-challenge');
  assert.equal(reachProblem({ ...page, status: 502 }), 'unreachable');
  assert.equal(reachProblem({ ...page, status: 404 }), undefined);
  const down = await reach(baseline, async () => { throw new Error('timeout'); });
  assert.deepEqual(down, { findings: ['unreachable stripe-pt-br'], observations: [] });
  assert.deepEqual(compare(baseline, []), ['stripe-pt-br not-observed']);
  const fine = await reach(baseline, async (url) => (url.endsWith('.js') ? asset : page));
  assert.deepEqual(fine.findings, []);
  assert.deepEqual(compare(baseline, fine.observations), []);
});
