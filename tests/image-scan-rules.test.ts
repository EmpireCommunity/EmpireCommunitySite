import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clean, evaluate, failed } from '../scripts/lib/image-scan-rules.ts';

const today = '2026-12-08';
const match = (id: string, severity: string, fix: string[], name = 'libfoo') => ({
  vulnerability: { id, severity, fix: { state: fix.length > 0 ? 'fixed' : 'not-fixed', versions: fix } },
  artifact: { name, version: '1.0.0' },
});
const report = (...matches: unknown[]) => ({ matches, distro: { name: 'alpine' }, descriptor: { db: { status: { built: `${today}T06:00:00Z` } } } });
const ignore = (...entries: unknown[]) => ({ ignore: entries });
const triaged = (...entries: unknown[]) => ({ triaged: entries });
const entry = (expires: string) => ({ id: 'CVE-2026-1111', package: 'libfoo', reason: 'Not run by this image; fix is upstream', expires });
const triage = (review: string, pkg = 'libfoo') => ({ id: 'CVE-2026-1111', package: pkg, ref: 'B-IMG4-T', review });
const fails = (scan: unknown, ig: unknown = ignore(), tr: unknown = triaged()) => failed(evaluate(scan, ig, tr, today));

test('only High or Critical findings gate', () => {
  assert.equal(fails(report(match('CVE-2026-1111', 'High', ['2.0']))), true);
  assert.equal(fails(report(match('CVE-2026-1111', 'Critical', []))), true);
  assert.equal(fails(report(match('CVE-2026-1111', 'Medium', ['2.0']))), false);
});

test('a fixed finding is accepted only by a live ignore entry for that package', () => {
  const scan = report(match('CVE-2026-1111', 'High', ['2.0']));
  assert.equal(fails(scan, ignore(entry(today))), false);
  assert.equal(fails(scan, ignore(entry('2026-12-07'))), true);
  assert.equal(fails(report(match('CVE-2026-1111', 'High', ['2.0'], 'other')), ignore(entry(today))), true);
});

test('an unfixed finding needs a triage entry that is not past its review', () => {
  const scan = report(match('CVE-2026-1111', 'High', []));
  assert.equal(fails(scan, ignore(), triaged(triage(today))), false);
  assert.equal(fails(scan, ignore(), triaged(triage('2026-12-07'))), true);
  assert.equal(fails(scan, ignore(), triaged(triage(today, 'other'))), true);
});

test('the scan fails closed on its own inputs', () => {
  assert.equal(fails(report(), {}), true);
  assert.equal(fails({ ...report(), ignoredMatches: [{}] }), true);
  assert.equal(fails({ ...report(), descriptor: {} }), true);
  assert.throws(() => evaluate({ matches: [], distro: {} }, ignore(), triaged(), today));
});

test('report values cannot start a workflow command', () => {
  assert.equal(clean('a|b\n::add-mask::x`'), 'a b ::add-mask::x');
});
