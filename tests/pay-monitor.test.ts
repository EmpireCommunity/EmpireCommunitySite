import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { PINNED_HEADERS, pageFacts, pageFindings, parseBaseline, reachProblem, type Answer, type Baseline } from '../scripts/pay-monitor/lib.ts';
import { BODY_CAP, compare, get, NetworkError, reach } from '../scripts/pay-monitor/monitor.ts';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const headers = Object.fromEntries(PINNED_HEADERS.map((name) => [name, name === 'content-security-policy-report-only' ? null : `value of ${name}`]));
const sent = Object.fromEntries(Object.entries(headers).filter((entry): entry is [string, string] => entry[1] !== null));
const baseline: Baseline = { targets: [{ id: 'stripe-pt-br', path: '/pt-br/probe/stripe', accept: [{ status: 200, headers, bodySha256: HASH_A, scripts: [{ src: '/assets/page.js', integrity: 'sha384-x' }], inline: 0, assets: { '/assets/page.js': HASH_B } }] }] };
const page: Answer = { status: 200, headers: sent, bodySha256: HASH_A, scripts: [{ src: '/assets/page.js', integrity: 'sha384-x' }], inline: 0 };
const asset: Answer = { status: 200, headers: {}, bodySha256: HASH_B, scripts: [], inline: 0 };
const observe = (over: Partial<Answer> = {}, script: Answer = asset) => ({ id: 'stripe-pt-br', page: { ...page, ...over }, assets: { '/assets/page.js': script } });
const target = baseline.targets[0]!;

test('the committed baseline is empty, and an empty baseline never passes', () => {
  assert.throws(() => parseBaseline('{"targets":[]}'), /invalid baseline/);
  const run = spawnSync(process.execPath, ['scripts/pay-monitor/monitor.ts', 'check'], { encoding: 'utf8' });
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
  loose((copy) => { delete copy.targets[0]!.accept[0]!.scripts; });
  loose((copy) => { copy.targets[0]!.accept[0]!.inline = 1; });
  loose((copy) => { copy.targets[0]!.path = '//evil.example/x'; });
  loose((copy) => { copy.targets[0]!.id = 'x\n::set-output'; });
  loose((copy) => { copy.targets[0]!.accept = []; });
  loose((copy) => { copy.targets.push(copy.targets[0]!); });
});

test('a matching page passes; each change is a fixed finding without any value of the answer', () => {
  assert.deepEqual(pageFindings(target, observe()), []);
  assert.deepEqual(pageFindings(target, observe({ bodySha256: HASH_B })), ['stripe-pt-br body']);
  assert.deepEqual(pageFindings(target, observe({ status: 404 })), ['stripe-pt-br status']);
  assert.deepEqual(pageFindings(target, observe({ scripts: [...page.scripts, { src: 'https://evil.example/x.js', integrity: null }] })), ['stripe-pt-br scripts']);
  assert.deepEqual(pageFindings(target, observe({ inline: 1 })), ['stripe-pt-br inline']);
  for (const status of ['EXPIRED', 'HIT', 'MISS']) assert.deepEqual(pageFindings(target, observe({ headers: { ...sent, 'cf-cache-status': status } })), ['stripe-pt-br cached']);
  for (const status of ['DYNAMIC', 'BYPASS']) assert.deepEqual(pageFindings(target, observe({ headers: { ...sent, 'cf-cache-status': status } })), []);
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

test('the extractor lists plain script files and counts everything else as inline', () => {
  const facts = (html: string) => pageFacts(Buffer.from(html));
  assert.deepEqual(facts('<script src="/a.js" integrity="sha384-x" defer></script><SCRIPT></SCRIPT>'), { scripts: [{ src: '/a.js', integrity: 'sha384-x' }], inline: 1 });
  assert.deepEqual(facts('<script src="https://js.stripe.com/v3/"></script>'), { scripts: [{ src: 'https://js.stripe.com/v3/', integrity: null }], inline: 0 });
  for (const html of ['<script>x()</script>', '<script src="/a.js">x()</script>', "<script src='/a.js'></script>", '<script src="/a.js" src="/b.js"></script>',
    '<!-- <script> -->', '<img src="x" onerror="x()">', '<a href="javascript:x()">y</a>', '<svg/onload=x()>', '<script src="/a.js"', '\u0000']) {
    assert.ok(facts(html).inline > 0, html);
  }
  assert.equal(pageFacts(Buffer.from([0xff, 0xfe, 0x3c, 0x00])).inline, 1);
});

test('challenges, server errors and failed fetches are transient; nothing observed is never a pass (PC-R4, PC-R5)', async () => {
  assert.equal(reachProblem({ ...page, status: 403 }), 'edge-challenge');
  assert.equal(reachProblem({ ...page, headers: { 'cf-mitigated': 'challenge' } }), 'edge-challenge');
  assert.equal(reachProblem({ ...page, status: 502 }), 'unreachable');
  assert.equal(reachProblem({ ...page, status: 404 }), undefined);
  const down = await reach(baseline, async () => { throw new NetworkError(); });
  assert.deepEqual(down, { transient: ['stripe-pt-br'], findings: ['unreachable stripe-pt-br'], observations: [] });
  assert.deepEqual(compare(baseline, down), []);
  assert.deepEqual(compare(baseline, { transient: [], observations: [] }), ['stripe-pt-br not-observed']);
  const fine = await reach(baseline, async (url) => (url.endsWith('.js') ? asset : page));
  assert.deepEqual(fine.findings, []);
  assert.deepEqual(compare(baseline, fine), []);
});

test('an error of the monitor is a page change, never a transient kind', async () => {
  const broken = await reach(baseline, async () => { throw new TypeError('bug'); });
  assert.deepEqual(broken.findings, []);
  assert.deepEqual(compare(baseline, broken), ['stripe-pt-br monitor-error']);
});

test('one challenged target does not hide a change on another', async () => {
  const two: Baseline = { targets: [target, { ...target, id: 'mp-pt-br', path: '/pt-br/probe/mp' }] };
  const reached = await reach(two, async (url) => {
    if (url.endsWith('/probe/stripe')) return { ...page, status: 403 };
    return url.endsWith('.js') ? asset : { ...page, bodySha256: HASH_B };
  });
  assert.deepEqual(reached.findings, ['edge-challenge stripe-pt-br']);
  assert.deepEqual(compare(two, reached), ['mp-pt-br body']);
});

test('an oversized body is observed and judged as a page change; a refused connection is transient', async () => {
  const server = createServer((_request, response) => { response.end(Buffer.alloc(BODY_CAP + 1, 0x61)); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const big = await get(url);
  assert.equal(big.oversized, true);
  const reached = await reach(baseline, async () => big);
  assert.deepEqual(reached.findings, []);
  assert.deepEqual(compare(baseline, reached), ['stripe-pt-br oversized']);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await assert.rejects(get(url), NetworkError);
});
