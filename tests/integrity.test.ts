import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formPageCsp } from '../scripts/lib/security-headers.ts';
import {
  SITE_ORIGIN, WORKER_CONFIG_URL, discordEntry, discordRedirect, discordRetryDelay, findingLevel, inviteLookup, inviteGuild, inviteLinks,
  liveMembers, memberAgreement, noPayment, publicDestination, publicHeaders, rewriting, donationsOpen, strictPage, rootRedirect, sitemapUrls, siteUrl,
  workerCopies, type PublicResponse,
} from '../scripts/lib/integrity-rules.ts';

const snapshot = (text = '', status = 200, headers: Record<string, string> = {}): PublicResponse => ({ text, status, headers: new Headers(headers) });
const now = Date.parse('2026-11-12T00:00:00Z');
const invite = 'approved-invite';
const guild = '1010657521775681556';
const entry = (code = invite) => `<html lang="en-US"><main><p>Read https://discord.com/terms</p><a href="https://discord.com/invite/${code}">Join</a></main></html>`;

test('launch flags downgrade pending rows only; the active decision remains blocking', () => {
  assert.equal(findingLevel(true), 'warning');
  assert.equal(findingLevel(false), 'error');
});

test('HTTP destinations are restricted to the site and the two approved public reads', () => {
  for (const url of [`${SITE_ORIGIN}/data/members.json`, `${SITE_ORIGIN}/?utm_source=ci`, `${SITE_ORIGIN}/discord?utm_source=ci`, `${SITE_ORIGIN}/discord/?utm_source=ci`, `${SITE_ORIGIN}/pt-br/discord/?utm_source=ci`, `${SITE_ORIGIN}/en-us/discord/?utm_source=ci`,
    WORKER_CONFIG_URL, `https://discord.com/api/v10/invites/${invite}?with_counts=true`]) assert.doesNotThrow(() => publicDestination(url));
  for (const url of ['https://example.com/', 'http://empirecommunity.org/', `${SITE_ORIGIN}/data/members.json?x=1`,
    `${SITE_ORIGIN}/d%61ta/members.json`, `${SITE_ORIGIN}/data/other.json`, `${SITE_ORIGIN}/pt-br/?x=1`,
    'https://discordXcom/api/v10/invites/abc?with_counts=true', 'https://discord.com/api/v10/invites/abc?token=x',
    WORKER_CONFIG_URL.replace('/main/', '/other/'), `${SITE_ORIGIN}/#fragment`, 'https://user:pass@empirecommunity.org/']) {
    assert.throws(() => publicDestination(url), Error, url);
  }
});

test('sitemap discovery permits bounded same-origin URLs only and never discovers data probes', () => {
  assert.deepEqual(sitemapUrls(`<urlset><url><loc>${SITE_ORIGIN}/pt-br/</loc></url><url><loc>${SITE_ORIGIN}/pt-br/</loc></url></urlset>`), [`${SITE_ORIGIN}/pt-br/`]);
  for (const input of ['<html></html>', '<urlset></urlset>', `<urlset>${'<loc>/pt-br/</loc>'.repeat(101)}</urlset>`,
    '<urlset><loc>https://example.com/</loc></urlset>', '<urlset><loc>/data/members.json?x=1</loc></urlset>']) assert.throws(() => sitemapUrls(input));
  for (const url of ['/data/members.json', '/%64ata/members.json', '/pt-br/?x=1', '//example.com/', '/pt-br/#a']) assert.throws(() => siteUrl(url));
});

test('Discord entry derives one consistent invite per language without comparing deployed copy to main', () => {
  const result = discordEntry(snapshot(entry('released-code')), 'en-us');
  assert.equal(result.code, 'released-code');
  assert.deepEqual(result.problems, []);
  const bad = [
    snapshot(entry(), 302, { location: '/elsewhere' }), snapshot(entry(), 200, { location: '/elsewhere' }),
    snapshot(entry().replace('en-US', 'pt-BR')), snapshot(entry().replace('href=', 'data-href=')),
    snapshot(`${entry()}<script src="/script.js"></script>`), snapshot(`${entry()}<meta http-equiv="refresh" content="0;url=/">`),
    snapshot(`${entry()}<a href="https://discord.gg/other">bad</a>`), snapshot(`${entry()}<a href="https://discord.com/invite/${invite}">extra</a>`),
    snapshot(entry().replace('href=', 'data-href=')), snapshot(entry().replace('https://discord.com/terms', '<a href="https://discord.com/terms">terms</a>')),
  ];
  for (const response of bad) assert.ok(discordEntry(response, 'en-us').problems.length > 0);
  assert.ok(inviteLinks('<a href="https://discord&#46;com/invite/stale-code">go</a>', invite, false).length > 0);
  assert.ok(inviteLinks('<a href="https://empirecommunity.org/discord">go</a>', invite, false, '/en-us/').length > 0);
});

test('Discord country redirect preserves the query under the root launch policy', () => {
  assert.deepEqual(discordRedirect(snapshot('', 302, { location: '/en-us/discord/?utm_source=ci' })), []);
  for (const [status, location] of [[301, '/en-us/discord/?utm_source=ci'], [302, '/pt-br/discord/?utm_source=ci'], [302, '/en-us/discord/'], [302, 'https://example.com/en-us/discord/?utm_source=ci']] as const) {
    assert.ok(discordRedirect(snapshot('', status, { location })).length > 0);
  }
});

// The monitor reads the support page with a real HTML parser, so its fixtures are whole documents (a fragment has no doctype).
const supportDocument = (main: string, head = '<meta charset="utf-8"><meta name="referrer" content="no-referrer">') =>
  `<!doctype html><html lang="en-US"><head>${head}<title>t</title></head><body><main>${main}</main></body></html>`;
const formTo = (action: string, amount = 'amount', locale = 'pt-br') => `<form method="post" action="${action}"><input type="hidden" name="locale" value="${locale}"><input name="${amount}" type="text" inputmode="decimal" required maxlength="14"><input name="display_name" type="text" maxlength="20"><button type="submit">Doar</button></form>`;
const openBlock = (form = formTo('/donations/api/v1/checkout'), inBlock = '') => `<div data-donations="open">${form}${inBlock}</div>`;

test('payment blocks are support-only; released wording may vary, payment markers never pass', () => {
  const block = supportDocument('<p data-donations="not-open">Donations are not open.</p>');
  assert.deepEqual(noPayment(block, true), []);
  assert.deepEqual(noPayment('contact@empirecommunity.org', false), []);
  for (const html of [
    '', supportDocument('<p data-donations="not-open">x</p><p data-donations="not-open">y</p>'),
    supportDocument('<p data-donations="not-open"><a href="/">go</a></p>'), supportDocument('<p data-donations="not-open"> </p>'),
    supportDocument('<p data-donations="not-open">Donations are not open.</p>', '<meta charset="utf-8">'),
    supportDocument('<p data-donations="not-open">Donations are not open.</p>', '<meta name="referrer" content="no-referrer">'),
  ]) assert.ok(noPayment(html, true).length > 0, html);
  assert.ok(noPayment(block, false).length > 0);
  for (const marker of ['data-pix', 'https://mpago.la/x', 'BR.GOV.BCB.PIX', 'someone@example.com',
    '123e4567-e89b-42d3-a456-426614174000', '123.456.789-09', '12.345.678/0001-95']) assert.ok(noPayment(marker, false).length > 0);
});

test('the live support page may carry the open block: one form to the donations service and nothing else (P2-09)', () => {
  assert.deepEqual(noPayment(supportDocument(openBlock()), true), []);
  for (const html of [
    supportDocument(openBlock(formTo('https://www.mercadopago.com.br/checkout/v1/redirect'))),
    supportDocument(openBlock(formTo('/donations/api/v1/other'))),
    supportDocument(openBlock(formTo('/donations/api/v1/checkout', 'amount_cents'))),
    supportDocument(openBlock(), '<meta name="referrer" content="no-referrer">'),
  ]) assert.ok(noPayment(html, true).length > 0, html);
  assert.ok(noPayment(supportDocument(openBlock()), false).length > 0, 'the block belongs to support only');
});

test('the live support page is scanned whole: a form attribute, an override or a named control outside the block fails, even behind a quoted greater-than (P2-09 m2)', () => {
  assert.deepEqual(noPayment(supportDocument(openBlock()), true, 'pt-br'), []);
  assert.ok(noPayment(supportDocument(openBlock()), true, 'en-us').length > 0, 'the pt-br form on the en-us path');
  for (const stray of ['<input name="amount" form="x">', '<a href="/x" formaction="https://x.test/">x</a>', '<input title="a>b" form="x">', '<a title="a>b" formaction="https://x.test/">x</a>', '<input name="display_name">']) {
    assert.ok(noPayment(supportDocument(openBlock() + stray), true, 'pt-br').length > 0, stray);
  }
  assert.ok(noPayment(supportDocument('<p data-donations="not-open">Donations are not open.</p><div data-donations-panel hidden></div>'), true, 'pt-br').length > 0, 'a panel marker while not open');
});

// Sentinela's proofs of concept against the monitor (P2-09 re-checks M1, M2, D1, D2, E1 to E3): each hides a control or an address
// from a hand-written scanner while a browser builds it; the monitor reads the tree a browser builds.
test('the live monitor refuses Sentinela\'s proofs of concept: quotes, a no-break space, svg script markup, a coded slash, a tab between the slashes', () => {
  const evil = '<button form=donation-form formaction=/x name=evil value=1>go</button>';
  const attacks: [string, string][] = [
    ['A: an unquoted value ending in a quote hides form, formaction and name', supportDocument(openBlock() + '<button form=donation-form formaction=/x name=evil value=a">go</button>')],
    ['B: the same hides a second form', supportDocument(openBlock() + '<form method=post action=//evil.example/ id=a"><input name=amount></form>')],
    ['C1: a second slash as a character reference', supportDocument(openBlock(undefined, '<a href="/&#47;evil.example/pay">x</a>'))],
    ['C2: a tab between the slashes', supportDocument(openBlock(undefined, '<a href="/\t/evil.example/pay">x</a>'))],
    ['D1: a no-break space after the tag name', supportDocument(openBlock() + `<p\u00a0x=">${evil}">`)],
    ['D2: a vertical tab after the tag name', supportDocument(openBlock() + `<p\u000Bx=">${evil}">`)],
    ['E1: an svg script with src and markup inside it', supportDocument(openBlock() + `<svg><script src="/_astro/x.js"><p>${evil}</p></script></svg>`)],
    ['E2: an svg script of type ld+json and markup inside it', supportDocument(openBlock() + `<svg><script type="application/ld+json"><p>${evil}</p></script></svg>`)],
    ['E3: an svg style and markup inside it', supportDocument(openBlock() + `<svg><style><p>${evil}</p></style></svg>`)],
    ['S6: an svg animation rewriting an address in the block', supportDocument(openBlock(undefined, '<svg><a href="/x"><animate attributeName="href" values="//evil.example/"/></a></svg>'))],
  ];
  assert.deepEqual(noPayment(supportDocument(openBlock()), true, 'pt-br'), [], 'the baseline passes');
  for (const [label, html] of attacks) assert.ok(noPayment(html, true, 'pt-br').length > 0, label);
});

test('support rewriting markers fail while ordinary HTML passes', () => {
  assert.deepEqual(rewriting('<p>Public support text.</p>'), []);
  for (const marker of ['data-cfemail', '/cdn-cgi/l/email-protection', 'rocket-loader', 'text/rocketscript', 'data-cf-beacon']) assert.ok(rewriting(marker).length > 0);
});

test('root requires a temporary non-Brazilian redirect with its query preserved', () => {
  assert.deepEqual(rootRedirect(snapshot('', 302, { location: '/en-us/?utm_source=ci' })), []);
  for (const [status, location] of [[301, '/en-us/?utm_source=ci'], [200, '/en-us/?utm_source=ci'], [302, '/en-us/'],
    [302, '/pt-br/?utm_source=ci'], [302, 'https://example.com/en-us/?utm_source=ci'], [302, 'http://[bad']] as const) {
    assert.ok(rootRedirect(snapshot('', status, { location })).length > 0);
  }
});

test('live member schema, source and three-day freshness boundary use injected time', () => {
  const body = (updatedAt: unknown, source: unknown = 'discord-invite', members: unknown = 888) => JSON.stringify({ schema: 1, discord: { members, updatedAt, source }, extra: true });
  assert.deepEqual(liveMembers(body('2026-11-09T00:00:00Z'), now), []);
  assert.deepEqual(liveMembers(body('2026-11-11T23:59:00+00:00', 'empirebot'), now), []);
  for (const text of ['null', 'not json', '{"schema":2}', body('2026-11-08T23:59:59Z'), body('2026-11-12T00:00:00Z', 'built-in'),
    body('2026-11-12T00:00:00Z', 'unknown'), body('2026-02-30T00:00:00Z'), body('2026-11-12'), body('2026-11-12T24:00:00Z'),
    body('2026-11-12T00:00:00Z', 'discord-invite', '888')]) assert.ok(liveMembers(text, now).length > 0, text);
});

test('public header invariants detect missing headers, CSP changes, cookies and version disclosure', () => {
  const headers = {
    'content-security-policy': "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self' https://www.mercadopago.com.br; frame-ancestors 'none'",
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()',
    'cross-origin-opener-policy': 'same-origin', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin', 'strict-transport-security': 'max-age=31536000',
  };
  assert.deepEqual(publicHeaders(snapshot('', 200, headers), true), []);
  for (const [key, value] of [['content-security-policy', "default-src * 'unsafe-inline'"], ['set-cookie', 'tracking=1'], ['server', 'nginx/1.2']]) {
    assert.ok(publicHeaders(snapshot('', 200, { ...headers, [key!]: value! }), true).length > 0);
  }
  for (const key of Object.keys(headers)) {
    const response = snapshot('', 200, headers);
    response.headers.delete(key);
    assert.ok(publicHeaders(response, true).length > 0, key);
  }
  assert.ok(publicHeaders(snapshot('', 200, headers), false).length > 0);
  // SITE-IA: a strict page without the form is refused the payment host, and passes only with form-action 'none'.
  const strict = { ...headers, 'content-security-policy': headers['content-security-policy'].replace("'self' https://www.mercadopago.com.br", "'none'") };
  assert.deepEqual(publicHeaders(snapshot('', 200, strict), false, true), []);
  assert.ok(publicHeaders(snapshot('', 200, headers), false, true).length > 0);
});

test('the support CSP carries the phase (c) hosts exactly while the live page carries the phase (c) form (donations contract G6)', () => {
  const policy = (hosts: string) => `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self' ${hosts}; frame-ancestors 'none'`;
  const closed = policy('https://www.mercadopago.com.br');
  const open = policy('https://www.mercadopago.com.br https://checkout.stripe.com https://pay.empirecommunity.org');
  const radios = ['pix', 'credit', 'debit', 'card_intl'].map((value) => `<input type="radio" name="method" value="${value}" required>`).join('');
  const international = supportDocument(openBlock(formTo('/donations/api/v1/checkout').replace('<button', `${radios}<button`)));
  const cspProblem = (html: string, csp: string) => publicHeaders(snapshot(html, 200, { 'content-security-policy': csp }), true).includes('Unexpected content-security-policy');
  assert.equal(cspProblem(international, open), false);
  assert.equal(cspProblem(international, closed), true, 'the phase (c) form without its hosts');
  assert.equal(cspProblem(supportDocument(openBlock()), closed), false);
  assert.equal(cspProblem(supportDocument(openBlock()), open), true, 'the hosts while phase (c) is closed');
  assert.equal(cspProblem(supportDocument('<p data-donations="not-open">x</p>'), open), true, 'the hosts while not open');
  // Phase (b), monthly: the Stripe hosted page only, and only while the live page carries the monthly forms.
  const monthlyPolicy = policy('https://www.mercadopago.com.br https://checkout.stripe.com');
  const monthly = supportDocument(openBlock(formTo('/donations/api/v1/checkout').replace('<button', '<input type="hidden" name="box" value="cost_help"><button')));
  assert.equal(cspProblem(monthly, monthlyPolicy), false);
  assert.equal(cspProblem(monthly, closed), true, 'the monthly forms without their host');
  assert.equal(cspProblem(monthly, open), true, 'the phase (c) origin with the monthly forms');
  assert.equal(cspProblem(supportDocument(openBlock()), monthlyPolicy), true, 'the host while monthly is closed');
  // The build side of the same table (routing-locale section 6), by open phase.
  for (const [phases, expected] of [[undefined, closed], [[], closed], [['a'], closed], [['a', 'b'], monthlyPolicy], [['a', 'b', 'c'], open]] as const) {
    assert.equal(formPageCsp(phases), expected, JSON.stringify(phases));
  }
});

test('member timestamps cannot be in the future beyond the five-minute clock-skew margin (regression)', () => {
  for (const [updatedAt, valid] of [
    ['2026-11-12T00:05:00Z', true], ['2026-11-12T00:05:00.001Z', false], ['2099-01-01T00:00:00Z', false],
    // B-T23-MS: Date.parse drops what is past the millisecond, so a sub-millisecond excess used to pass the margin.
    ['2026-11-12T00:05:00.0000Z', true], ['2026-11-12T00:05:00.0001Z', false], ['2026-11-12T00:05:00.000999Z', false], ['2026-11-12T00:04:59.9999Z', true],
    ['2026-11-12T01:05:00.0001+01:00', false], ['2026-11-12T01:05:00.0000+01:00', true],
  ] as const) {
    const text = JSON.stringify({ schema: 1, discord: { members: 888, source: 'discord-invite', updatedAt } });
    assert.equal(liveMembers(text, now).length === 0, valid, updatedAt);
  }
});

test('HSTS requires exactly one positive max-age rather than a nonempty header (regression)', () => {
  for (const [value, valid] of [
    ['max-age=0', false], ['max-age="0"; includeSubDomains', false], ['includeSubDomains', false],
    ['max-age=bad', false], ['max-age=-1', false], ['max-age=1.5', false],
    ['max-age=31536000; max-age=0', false], ['max-age=31536000; max-age=bad', false],
    ['max-age=1', true], ['max-age=31536000; includeSubDomains', true], ['includeSubDomains; MAX-AGE = "31536000"', true],
  ] as const) {
    const response = snapshot('', 200, { 'strict-transport-security': value });
    assert.equal(publicHeaders(response, true).some((problem) => problem.includes('HSTS')), !valid, value);
  }
});

test('Worker JSONC copies and public invite identity must match their configured guild and code', () => {
  const text = `{// public configuration\n"vars":{"DISCORD_INVITE_CODE":"${invite}","DISCORD_GUILD_ID":"${guild}"}}`;
  assert.deepEqual(workerCopies(text, invite, guild), []);
  for (const wrong of [text.replace(invite, 'other'), text.replace(guild, '999999999999999999'), '{}', 'invalid']) assert.ok(workerCopies(wrong, invite, guild).length > 0);
  const response = JSON.stringify({ code: invite, guild: { id: guild } });
  assert.deepEqual(inviteGuild(response, invite, guild), []);
  for (const wrong of [response.replace(invite, 'other'), response.replace(guild, '999999999999999999'), 'null', 'invalid']) assert.ok(inviteGuild(wrong, invite, guild).length > 0);
});

test('Discord retry decision respects Retry-After and never retries permanent failures or excessive waits', () => {
  const cases: [number, string | null, number | undefined][] = [
    [0, null, 1000], [503, null, 1000], [429, '0', 0], [429, '10', 10_000],
    [429, 'Thu, 12 Nov 2026 00:00:02 GMT', 2000], [429, null, undefined], [429, 'bad', undefined],
    [429, '61', undefined], [404, '1', undefined], [302, null, undefined],
  ];
  for (const [status, header, expected] of cases) assert.equal(discordRetryDelay(status, header, now), expected);
});


test('Discord rate limiting after the allowed retry warns; other invalid responses fail', () => {
  for (const status of [429, 404, 500, 200]) {
    const result = inviteLookup(snapshot('', status), invite, guild);
    assert.equal(result.level, status === 429 ? 'warning' : 'error');
    assert.ok(result.problems.length > 0);
  }
  assert.deepEqual(inviteLookup(snapshot(JSON.stringify({ code: invite, guild: { id: guild } })), invite, guild).problems, []);
});

test('member count agreement: only the count and guild are read, a refused lookup only warns', () => {
  const members = (count: unknown, source = 'discord-invite') => JSON.stringify({ schema: 1, discord: { members: count, source, updatedAt: '2026-11-12T00:00:00Z' } });
  const lookup = (count: unknown, id = guild, status = 200) => snapshot(JSON.stringify({ code: invite, guild: { id }, approximate_member_count: count, inviter: { username: 'secret-name' } }), status);
  const outcome = (published: unknown, discord: PublicResponse | undefined, source?: string) => memberAgreement(members(published, source), discord, guild);
  // Inside the band, and the small-count rule (a difference of at most 50 below 50).
  for (const [published, count] of [[887, 890], [100, 200], [200, 100], [10, 55], [55, 10], [49, 99]]) assert.deepEqual(outcome(published, lookup(count)).problems, [], `${published} ${count}`);
  // Outside it, as an error.
  for (const [published, count] of [[400, 888], [888, 400], [10, 61], [61, 10], [100, 201]]) assert.deepEqual(outcome(published, lookup(count)), { problems: ['Published member count and the Discord count disagree'], level: 'error' }, `${published} ${count}`);
  // Lookup refused, missing, redirected, of another guild or malformed: a warning, never an error.
  for (const answer of [undefined, snapshot('', 403), snapshot('', 429), lookup(888, '999'), snapshot('not json'), lookup('888'), lookup(0), snapshot(lookup(888).text, 200, { location: 'https://x.test/' })]) {
    assert.equal(outcome(888, answer).level, 'warning');
    assert.equal(outcome(888, answer).problems.length, 1);
  }
  // Other sources are not checked at all; a bad payload still fails.
  assert.deepEqual(outcome(5, lookup(888), 'built-in').problems, []);
  assert.deepEqual(outcome(5, lookup(888), 'empirebot').problems, []);
  assert.equal(memberAgreement('not json', lookup(888), guild).level, 'error');
  assert.deepEqual(memberAgreement(members('888'), lookup(888), guild), { problems: ['Invalid members count'], level: 'error' });
  // The message never carries any part of Discord's answer.
  const text = JSON.stringify(outcome(400, lookup(888)));
  assert.ok(!text.includes('secret-name'));
});

test('a strict page without the form refuses forms, named controls, a late charset and a missing no-referrer', () => {
  const page = (head: string, body = '') => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;
  const good = '<meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>x</title>';
  assert.deepEqual(strictPage(page(good, '<p>ok</p>')), []);
  for (const body of ['<form></form>', '<input name="amount">']) assert.ok(strictPage(page(good, body)).length > 0, body);
  assert.ok(strictPage(page('<title>x</title><meta charset="utf-8"><meta name="referrer" content="no-referrer">')).length > 0);
  assert.ok(strictPage(page('<meta charset="utf-8"><title>x</title>')).length > 0);
  assert.equal(donationsOpen(page(good, '<p>ok</p>')), false);
});

test('critical: a released form page with the open form says donations are open, so a ledger page may carry its panel (Ensaio, SITE-IA-QA)', () => {
  assert.equal(donationsOpen(supportDocument(openBlock())), true);
});

test('critical: the form page carries neither the transparency panel nor its script (site-data 10.1; Ensaio, SITE-FORM-QA)', () => {
  assert.deepEqual(noPayment(supportDocument(openBlock()), true, 'pt-br'), []);
  for (const extra of ['<div data-donations-panel hidden></div>', '<script type="module" src="/_astro/DonationsFigures.x.js"></script>']) {
    assert.ok(noPayment(supportDocument(openBlock() + extra), true, 'pt-br').length > 0, extra);
  }
});

test('the live monitor allows the one portal link it is given and no other portal address (site-data 10.2)', () => {
  const portal = 'https://billing.stripe.com/p/login/aB3dE9';
  const link = (href: string) => `<p><a href="${href}" rel="noopener noreferrer">Cancelar</a></p>`;
  assert.deepEqual(noPayment(link(portal), false, 'pt-br', false, portal), []);
  assert.ok(noPayment(link(portal), false, 'pt-br').length > 0, 'a page that is not Support');
  assert.ok(noPayment(link('https://billing.stripe.com/p/login/other'), false, 'pt-br', false, portal).length > 0, 'another address');
  assert.ok(noPayment(`${link(portal)}${link(portal)}`, false, 'pt-br', false, portal).length > 0, 'twice');
});
