import { LOCALES, routePath } from '../src/lib/routes.ts';
import { discordChooser } from './lib/dist-checks.ts';
import { discordRedirect } from './lib/integrity-rules.ts';
import { INTEGRITY_PENDING } from './lib/integrity-pending.ts';
// HTTP header test (docs/contracts/routing-locale.md section 6). Runs against the built image in CI and against the
// public URL after a deploy.
// Usage: BASE_URL=http://127.0.0.1:18080 node scripts/http-test.ts      (add PUBLIC=1 for the proxy-layer headers)
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { DEFAULT_CSP, STRICT_CSP, SUPPORT_CSP, SUPPORT_CSP_PHASE_C, PERMISSIONS_POLICY, hstsProblem, htmlCharsetProblem } from './lib/security-headers.ts';
import { PENDING } from './lib/pending.ts';
import { isIntendedEdgeBlock } from './lib/edge-block.ts';
import { membersAnswerSide, workerMembersProblems } from './lib/members-headers.ts';

const base = (process.env.BASE_URL ?? '').replace(/\/$/, '');
const publicUrl = process.env.PUBLIC === '1';
if (base === '') {
  console.error('BASE_URL is required');
  process.exit(2);
}

const NO_CACHE = 'no-cache';
// The support policy the checked-out site data asks for: the two phase (c) hosts only while `donations.openPhases` holds `c`.
const supportData = parse(readFileSync('src/data/support.yaml', 'utf8')) as { donations?: { openPhases?: string[] } };
const supportPolicy = supportData.donations?.openPhases?.includes('c') === true ? SUPPORT_CSP_PHASE_C : SUPPORT_CSP;
// Values of the routing contract section 6 (snippets/security-headers.conf).
const COOP = 'same-origin';

const problems: string[] = [];
const fail = (where: string, message: string) => problems.push(`${where}: ${message}`);

type Expectation = { path: string; status: number[]; csp: string; cache: string | string[] };

/** `probed`: an answer already fetched for this path (its status and headers are checked, never its body). */
async function checkPath(expected: Expectation, init: RequestInit = {}, probed?: Response): Promise<Response> {
  const response = probed ?? await fetch(`${base}${expected.path}`, { redirect: 'manual', ...init });
  const where = `${init.method ?? 'GET'} ${expected.path}`;
  // The edge refuses a query on /data/members.json before the origin sees it: the header contract does not apply.
  if (isIntendedEdgeBlock({ publicUrl, path: expected.path, status: response.status, hasContractCsp: response.headers.get('content-security-policy') === expected.csp })) return response;
  if (!expected.status.includes(response.status)) fail(where, `status ${response.status}, expected ${expected.status.join(' or ')}`);
  if (response.headers.get('content-security-policy') !== expected.csp) fail(where, 'Content-Security-Policy differs from the contract');
  if (response.headers.get('permissions-policy') !== PERMISSIONS_POLICY) fail(where, 'Permissions-Policy differs from the contract');
  if (response.headers.get('cross-origin-opener-policy') !== COOP) fail(where, 'Cross-Origin-Opener-Policy differs from the contract');
  const cache = response.headers.get('cache-control');
  const acceptable = Array.isArray(expected.cache) ? expected.cache : [expected.cache];
  if (cache === null || !acceptable.includes(cache)) fail(where, `Cache-Control is ${cache}, expected ${acceptable.join(' or ')}`);
  const charsetProblem = htmlCharsetProblem(response);
  if (charsetProblem !== undefined) fail(where, charsetProblem);
  const server = response.headers.get('server');
  if (server !== null && /\d/.test(server)) fail(where, `Server header exposes a version: ${server}`);
  if (response.headers.get('set-cookie') !== null) fail(where, 'Set-Cookie present');
  if (publicUrl) {
    for (const header of ['x-content-type-options', 'referrer-policy']) {
      if (response.headers.get(header) === null) fail(where, `${header} missing at the public URL`);
    }
    // B-T23-HSTS: present is not enough, `max-age=0` switches HSTS off; the integrity monitor holds the same rule.
    const hsts = hstsProblem(response.headers.get('strict-transport-security'));
    if (hsts !== undefined) fail(where, `${hsts} at the public URL`);
  }
  return response;
}

const home = await checkPath({ path: '/pt-br/', status: [200], csp: DEFAULT_CSP, cache: NO_CACHE });
// The page with the form and the three strict pages without it. Slashless addresses are redirected,
// and the redirect already carries the policy of its page.
for (const [page, csp] of [['contribute/form', supportPolicy], ['contribute', STRICT_CSP], ['support', STRICT_CSP], ['transparency', STRICT_CSP], ['planning', STRICT_CSP]] as const) {
  await checkPath({ path: `/en-us/${page}/`, status: [200], csp, cache: NO_CACHE });
  await (await checkPath({ path: `/en-us/${page}`, status: [301], csp, cache: NO_CACHE })).arrayBuffer();
}
await checkPath({ path: '/no-such-page/', status: [404], csp: DEFAULT_CSP, cache: NO_CACHE });
await checkPath({ path: '/healthz', status: [200], csp: DEFAULT_CSP, cache: 'no-store' });
// members.json is served by the Worker in production; the origin fallback may not exist yet. Either way the headers
// are there: a 200 carries the location's cache value, and a 404 is served from the 404 page (no-cache).
const membersProbe = await fetch(`${base}/data/members.json`, { redirect: 'manual' });
const membersText = await membersProbe.text();
// Once the build generates the fallback (PENDING.membersFallback false) a 404 is a failure, not an allowed outcome.
const membersOk = membersProbe.status === 200;
let membersBody: unknown;
try { membersBody = JSON.parse(membersText); } catch { membersBody = undefined; }
if (publicUrl && membersOk && membersAnswerSide(membersBody) === 'worker') {
  // MEMBERS-HDR: at the public URL the Worker answers with its own header set (members-json section 1), not the origin's
  // page headers; it is checked on this very answer, so a later request cannot be answered by the other side.
  for (const problem of workerMembersProblems(membersProbe.status, membersProbe.headers)) fail('GET /data/members.json (Worker)', problem);
} else {
  // The origin fallback file (members-json section 4): the origin's headers and max-age=300, at the public URL too. The
  // probe's own answer is checked (Crivo and CodeRabbit on PR 50): a second request could be answered by the Worker.
  await checkPath({
    path: '/data/members.json',
    status: PENDING.membersFallback ? [membersOk ? 200 : 404] : [200],
    csp: DEFAULT_CSP,
    cache: membersOk ? 'public, max-age=300' : NO_CACHE,
  }, {}, membersProbe);
}

// A query string never reaches the file (members-json 2.9).
const members = await checkPath({ path: '/data/members.json?x=1', status: [404], csp: DEFAULT_CSP, cache: NO_CACHE });
await members.arrayBuffer();

// The method rule wins over the query rule: POST with a query string is 405, never 404 (routing-locale section 6).
await (await checkPath({ path: '/data/members.json?x=1', status: [405], csp: DEFAULT_CSP, cache: 'public, max-age=300' }, { method: 'POST', body: 'x' })).arrayBuffer();

const asset = /href="(\/_astro\/[^"]+)"/.exec(await home.text())?.[1];
if (asset === undefined) fail('GET /pt-br/', 'no /_astro/ asset referenced to test');
else await checkPath({ path: asset, status: [200], csp: DEFAULT_CSP, cache: 'public, max-age=31536000, immutable' });

const post = await checkPath({ path: '/pt-br/', status: [405], csp: DEFAULT_CSP, cache: NO_CACHE }, { method: 'POST', body: 'x' });
await post.arrayBuffer();

// The method rule covers every location, healthz included (routing-locale section 6).
const healthPost = await checkPath({ path: '/healthz', status: [405], csp: DEFAULT_CSP, cache: 'no-store' }, { method: 'POST', body: 'x' });
await healthPost.arrayBuffer();

// A locale URL without the trailing slash is redirected (relative Location), the slash form answers 200.
const slashless = await checkPath({ path: '/pt-br/projects', status: [301], csp: DEFAULT_CSP, cache: NO_CACHE });
await slashless.arrayBuffer();
if (slashless.status === 301 && slashless.headers.get('location') !== '/pt-br/projects/') {
  fail('GET /pt-br/projects', `Location is ${slashless.headers.get('location')}, expected /pt-br/projects/`);
}
const slashed = await fetch(`${base}/pt-br/projects/`, { redirect: 'manual' });
await slashed.arrayBuffer();
if (slashed.status !== 200) fail('GET /pt-br/projects/', `status ${slashed.status}, expected 200`);

// D-78: locale gates are static, query-blind pages. The public address is a chooser on the image and a country
// redirect at the edge. The root launch flag governs the latter until Guindaste applies R3/R4.
const hrefs = (html: string) => [...html.matchAll(/\bhref="([^"]*)"/g)].map((match) => match[1] ?? '').sort();
for (const locale of LOCALES) {
  const path = routePath(locale, 'discord');
  const bodies: string[] = [];
  for (const suffix of ['', '?utm_source=ci']) {
    const response = await checkPath({ path: path + suffix, status: [200], csp: DEFAULT_CSP, cache: NO_CACHE });
    if (response.headers.has('location')) fail(`GET ${path + suffix}`, 'Location header present');
    bodies.push(await response.text());
  }
  if (JSON.stringify(hrefs(bodies[0] ?? '')) !== JSON.stringify(hrefs(bodies[1] ?? ''))) fail(`GET ${path}`, 'query changes join targets');
  await (await checkPath({ path, status: [405], csp: DEFAULT_CSP, cache: NO_CACHE }, { method: 'POST', body: 'x' })).arrayBuffer();
}
if (publicUrl) {
  for (const path of ['/discord?utm_source=ci', '/discord/?utm_source=ci']) {
    const response = await fetch(`${base}${path}`, { redirect: 'manual' });
    await response.arrayBuffer();
    const issues = discordRedirect({ status: response.status, headers: response.headers, text: '' });
    for (const issue of issues) {
      if (INTEGRITY_PENDING.root) console.log(`::warning::GET ${path}: ${issue} (root target pending launch)`);
      else fail(`GET ${path}`, issue);
    }
  }
} else {
  for (const path of ['/discord', '/discord/', '/discord?utm_source=ci', '/discord/?utm_source=ci']) {
    const response = await checkPath({ path, status: [200], csp: DEFAULT_CSP, cache: NO_CACHE });
    if (response.headers.has('location')) fail(`GET ${path}`, 'origin chooser must not redirect');
    for (const finding of discordChooser(await response.text(), path)) fail(`GET ${path}`, finding.message);
  }
  for (const path of ['/discord', '/discord/']) {
    await (await checkPath({ path, status: [405], csp: DEFAULT_CSP, cache: NO_CACHE }, { method: 'POST', body: 'x' })).arrayBuffer();
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.log(`::error::${problem}`);
  console.log(`http-test: ${problems.length} problem(s).`);
  process.exit(1);
}
console.log('http-test: all header checks passed.');
