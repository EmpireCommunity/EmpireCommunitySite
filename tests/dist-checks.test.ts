import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import {
  analyticsBeacon, staleDates, discordLinks, gateCss, hasEffectiveDate, legalMarkdownHtml, legalVersion, hreflangReciprocity, headerLogoLink, htmlLang, mainContent, inlineExecutable, languageSelector, membersFallback, paymentGuard, personData, whatsappAbsent, whatsappInviteLink,
} from '../scripts/lib/dist-checks.ts';
import { checkWorkflow } from '../scripts/lib/workflow-rules.ts';
import { PENDING } from '../scripts/lib/pending.ts';
import { PATH_A_LEGAL_VERSION } from '../scripts/lib/donations-checks.ts';

const errors = (findings: { level?: string }[]) => findings.filter((f) => f.level === 'error').length;

test('payment guard refuses every marker of site-data section 10 and accepts the allowlisted e-mail', () => {
  const allowed = new Set(['contact@empirecommunity.org']);
  const bad = [
    '<div data-pix="x">', 'https://mpago.la/abc', '00020126BR.GOV.BCB.PIX', 'key 123e4567-e89b-42d3-a456-426614174000',
    '12.345.678/0001-95', '123.456.789-09', 'write to someone@example.com',
  ];
  for (const text of bad) assert.equal(errors(paymentGuard(text, 'x.html', allowed)), 1, text);
  for (const host of ['https://checkout.stripe.com/c/pay', 'pay.empirecommunity.org']) assert.equal(errors(paymentGuard(`<p>${host}</p>`, 'x.html', allowed)), 1, host);
  assert.equal(paymentGuard('contact@empirecommunity.org, p-3f9a1c7d2b40', 'x.html', allowed).length, 0);
});

const LEGAL_FILES = ['pt-br', 'en-us'].flatMap((locale) => ['terms-of-service', 'privacy-policy'].flatMap((slug) => [`src/content/legal/${locale}/${slug}.md`, `${locale}/${slug}/index.html`]));
const OTHER_FILES = ['pt-br/support/index.html', 'src/data/support.yaml', 'src/i18n/messages/pt-br.json', 'x/pt-br/privacy-policy/index.html'];

test('the pay host is plain text in the four legal sources and their built pages, and nowhere else (P3-C-8-FIX2)', () => {
  const prose = ['pela nossa página de pagamento, em pay.empirecommunity.org.', '<p>em pay.empirecommunity.org</p>', 'our payment page (pay.empirecommunity.org), then', 'em pay.empirecommunity.org: o cartão'];
  for (const text of prose) {
    for (const file of LEGAL_FILES) assert.equal(paymentGuard(text, file, new Set()).length, 0, `${file}: ${text}`);
    for (const file of OTHER_FILES) assert.equal(errors(paymentGuard(text, file, new Set())), 1, `${file}: ${text}`);
  }
});

test('a link, form action or source to the pay host fails in legal pages too (P3-C-8-FIX2)', () => {
  const linked = [
    '<a href="https://pay.empirecommunity.org">x</a>', '<a href="//pay.empirecommunity.org/p">x</a>', '<a href="pay.empirecommunity.org">x</a>',
    '<a title="a>b" href=" pay.empirecommunity.org ">x</a>', '<form action="https://pay.empirecommunity.org/p">', '<img src=pay.empirecommunity.org>',
    '[pague](pay.empirecommunity.org)', '[pague](https://pay.empirecommunity.org)', '<https://pay.empirecommunity.org>', 'https://pay.empirecommunity.org',
    'em pay.empirecommunity.org/p/abc', 'em pay.empirecommunity.org.evil.example', 'em evil-pay.empirecommunity.org', 'em pay.empirecommunity.org e <a href="https://pay.empirecommunity.org">aqui</a>',
    'em checkout.stripe.com',
    '[p]: pay.empirecommunity.org', '[p]:\npay.empirecommunity.org',
    '[aqui]( pay.empirecommunity.org)',
    '[aqui](\npay.empirecommunity.org)', '> [aqui](\n> pay.empirecommunity.org)',
  ];
  for (const text of linked) for (const file of LEGAL_FILES) assert.equal(errors(paymentGuard(text, file, new Set())), 1, `${file}: ${text}`);
});

test('inline script, style and handlers fail; external scripts and ld+json pass', () => {
  assert.equal(inlineExecutable('<script src="/a.js"></script><script type="application/ld+json">{}</script>', 'p').length, 0);
  for (const html of ['<script>alert(1)</script>', '<style>a{}</style>', '<p style="x">', '<a onclick="x()">']) {
    assert.equal(inlineExecutable(html, 'p').length, 1, html);
  }
});

test('WhatsApp is caught in any spelling', () => {
  for (const text of ['WhatsApp', 'whats app', 'https://wa.me/55', 'https://api.whatsapp.com/send']) {
    assert.equal(whatsappAbsent(text, 'f').length, 1, text);
  }
});

test('the Discord invite is allowed only on locale gate pages, with the configured code and no script', () => {
  const invite = 'https://discord.com/invite/abc123';
  const page = `<p>Read https://discord.com/terms</p><a href="${invite}">go</a>`;
  assert.equal(discordLinks(page, 'discord/index.html', 'abc123', true).length, 0);
  assert.equal(discordLinks(page, 'pt-br/index.html', 'abc123', false).length, 2);
  // Terms URL exception (site-data section 12): text only, never in an attribute, never with trailing punctuation.
  assert.ok(discordLinks(`${page}<a href="https://discord.com/terms">t</a>`, 'pt-br/discord/index.html', 'abc123', true).length > 0);
  assert.equal(discordLinks(`${page}<p>https://discord.com/terms.</p>`, 'discord/index.html', 'abc123', true).length, 1);
  assert.equal(discordLinks(page.replace('abc123', 'zzz'), 'discord/index.html', 'abc123', true).length > 0, true);
  assert.equal(discordLinks(`${page}<script></script>`, 'discord/index.html', 'abc123', true).length, 1);
  assert.equal(discordLinks('<a href="https://empirecommunity.org/discord">', 'pt-br/index.html', 'abc123', false).length, 0);
});

test('hreflang must be reciprocal and canonical must be the page itself', () => {
  const origin = 'https://e.org';
  const head = (self: string, other: string) =>
    `<link rel="canonical" href="${origin}${self}"><link rel="alternate" hreflang="pt-BR" href="${origin}/pt-br/">` +
    `<link rel="alternate" hreflang="en-US" href="${origin}/en-us/"><link rel="alternate" hreflang="x-default" href="${origin}${other}">`;
  const ok = new Map([['/pt-br/', head('/pt-br/', '/')], ['/en-us/', head('/en-us/', '/')]]);
  assert.equal(hreflangReciprocity(ok, origin, new Set(['/'])).length, 0);
  const broken = new Map(ok).set('/en-us/', '<link rel="canonical" href="https://e.org/en-us/">');
  assert.ok(hreflangReciprocity(broken, origin).length > 0);
});

test('workflow hygiene: unpinned action, missing permissions and pull_request_target are rejected', () => {
  const good = { on: 'push', permissions: {}, jobs: { a: { 'timeout-minutes': 1, steps: [{ uses: 'x/y@' + 'a'.repeat(40) }] } } };
  assert.equal(checkWorkflow('w', good).length, 0);
  const bad = { on: { pull_request_target: {} }, jobs: { a: { steps: [{ uses: 'x/y@v1' }, { run: 'echo ${{ github.event.pull_request.title }}' }] } } };
  assert.equal(checkWorkflow('w', bad).length, 5);
});

test('members fallback validates the members.json v1 shape and the built-in source', () => {
  const ok = { schema: 1, discord: { members: 888, updatedAt: '2026-11-09T00:00:03.120Z', source: 'built-in' } };
  assert.equal(membersFallback(JSON.stringify(ok), 'm').length, 0);
  for (const bad of [{ ...ok, schema: 2 }, { ...ok, discord: { ...ok.discord, members: 0 } }, { ...ok, discord: { ...ok.discord, source: 'x' } }]) {
    assert.equal(membersFallback(JSON.stringify(bad), 'm').length, 1);
  }
  assert.equal(membersFallback('{', 'm').length, 1);
});

test('regressions of the PR 4 review: dist-checks rules', () => {
  // inlineExecutable: data-* attributes are not src or type
  for (const html of ['<script data-src="/a.js">run()</script>', '<script data-type="application/ld+json">run()</script>']) {
    assert.equal(inlineExecutable(html, 'p').length, 1, html);
  }
  // discordLinks: a protocol-relative invite is a Discord URL
  assert.equal(discordLinks('<a href="//discord.gg/abc123">', 'pt-br/index.html', 'abc123', false).length, 1);
  // hreflang: swapped locale targets are refused even when each page links back
  const origin = 'https://e.org';
  const head = (pt: string, en: string) =>
    `<link rel="alternate" hreflang="pt-BR" href="${origin}${pt}"><link rel="alternate" hreflang="en-US" href="${origin}${en}">` +
    `<link rel="alternate" hreflang="x-default" href="${origin}/">`;
  const swapped = new Map([
    ['/pt-br/', `<link rel="canonical" href="${origin}/pt-br/">${head('/en-us/', '/pt-br/')}`],
    ['/en-us/', `<link rel="canonical" href="${origin}/en-us/">${head('/en-us/', '/pt-br/')}`],
  ]);
  assert.ok(hreflangReciprocity(swapped, origin).length > 0);
  // membersFallback: null root, bare date and a missing offset are findings, never a throw
  const body = (updatedAt: string) => JSON.stringify({ schema: 1, discord: { members: 5, updatedAt, source: 'built-in' } });
  for (const text of ['null', '[]', '{"schema":1,"discord":null}', body('2026-11-09'), body('2026-11-09T00:00:00'), body('2026-13-09T00:00:00Z')]) {
    assert.equal(membersFallback(text, 'm').length, 1, text);
  }
  assert.equal(membersFallback(body('2026-11-09T00:00:03.120+00:00'), 'm').length, 0);
});

test('regressions of the PR 4 review: workflow rules', () => {
  const pin = 'x/y@' + 'a'.repeat(40);
  const wf = (over: object, step: object = { uses: pin }) =>
    ({ on: 'push', permissions: {}, jobs: { a: { 'timeout-minutes': 1, steps: [step], ...over } } });
  const count = (file: string, workflow: object) => checkWorkflow(file, workflow as never).length;
  // event data reached through functions or brackets inside a shell step
  for (const run of ['echo ${{ fromJSON(toJSON(github.event.pull_request)).title }}', 'echo ${{ toJSON(github) }}', "echo ${{ github['event'].pull_request.title }}"]) {
    assert.equal(count('w', wf({}, { run })), 1, run);
  }
  assert.equal(count('w', wf({}, { run: 'echo ${{ github.event_name }} ${{ github.sha }}' })), 0);
  // on as an array
  assert.equal(count('w', { ...wf({}), on: ['push', 'pull_request_target'] }), 1);
});

test('a removed hreflang backlink is reported even when every language label is present', () => {
  const origin = 'https://e.org';
  const alternates = (xDefault: string) =>
    `<link rel="alternate" hreflang="pt-BR" href="${origin}/pt-br/"><link rel="alternate" hreflang="en-US" href="${origin}/en-us/">` +
    `<link rel="alternate" hreflang="x-default" href="${origin}${xDefault}">`;
  const page = (self: string, links: string) => `<link rel="canonical" href="${origin}${self}">${links}`;
  const whole = new Map([['/pt-br/', page('/pt-br/', alternates('/'))], ['/en-us/', page('/en-us/', alternates('/'))]]);
  assert.equal(hreflangReciprocity(whole, origin, new Set(['/'])).length, 0);
  // /en-us/ keeps all three labels but no longer links back to /pt-br/ (its pt-BR alternate points elsewhere).
  const noBacklink = new Map(whole).set(
    '/en-us/',
    page('/en-us/', `<link rel="alternate" hreflang="pt-BR" href="${origin}/pt-br/other/"><link rel="alternate" hreflang="en-US" href="${origin}/en-us/"><link rel="alternate" hreflang="x-default" href="${origin}/">`),
  );
  const findings = hreflangReciprocity(noBacklink, origin);
  assert.ok(findings.some((f) => f.file === '/pt-br/' && /not reciprocal/.test(f.message)), 'the page that lost its backlink is reported');
});

test('regressions of the PR 4 re-review: first duplicate attribute, x-default targets', () => {
  // browsers use the first of two identical attributes
  assert.equal(inlineExecutable('<script type="application/ld+json" type="text/javascript">{}</script>', 'p').length, 0);
  assert.equal(inlineExecutable('<script type="text/javascript" type="application/ld+json">run()</script>', 'p').length, 1);
  // x-default is / on a home page and the en-US page on an inner page
  const origin = 'https://e.org';
  const links = (route: string, xDefault: string) =>
    `<link rel="canonical" href="${origin}/pt-br/${route}"><link rel="alternate" hreflang="pt-BR" href="${origin}/pt-br/${route}">` +
    `<link rel="alternate" hreflang="en-US" href="${origin}/en-us/${route}"><link rel="alternate" hreflang="x-default" href="${origin}${xDefault}">`;
  const en = (route: string) =>
    `<link rel="canonical" href="${origin}/en-us/${route}"><link rel="alternate" hreflang="pt-BR" href="${origin}/pt-br/${route}">` +
    `<link rel="alternate" hreflang="en-US" href="${origin}/en-us/${route}"><link rel="alternate" hreflang="x-default" href="${origin}${route === '' ? '/' : `/en-us/${route}`}">`;
  const pair = (route: string, xDefault: string) => new Map([[`/pt-br/${route}`, links(route, xDefault)], [`/en-us/${route}`, en(route)]]);
  assert.equal(hreflangReciprocity(pair('', '/'), origin, new Set(['/'])).length, 0);
  assert.equal(hreflangReciprocity(pair('projects/', '/en-us/projects/'), origin).length, 0);
  for (const [route, wrong] of [['', '/en-us/'], ['projects/', '/'], ['projects/', '/pt-br/projects/']] as const) {
    assert.ok(hreflangReciprocity(pair(route, wrong), origin, new Set(['/'])).length > 0, `${route} ${wrong}`);
  }
});

test('regressions of the PR 4 re-review: workflow rules', () => {
  const pin = 'x/y@' + 'a'.repeat(40);
  const wf = (over: object, step: object = { uses: pin }) =>
    ({ on: 'push', permissions: {}, jobs: { a: { 'timeout-minutes': 1, steps: [step], ...over } } });
  const count = (file: string, workflow: object) => checkWorkflow(file, workflow as never).length;
  // branch names are attacker-controlled too
  for (const expr of ['github.ref_name', 'github.base_ref', 'github.head_ref', 'github.ref']) {
    assert.equal(count('w', wf({}, { run: `echo \${{ ${expr} }}` })), 1, expr);
  }
  // no usable on key fails closed; a key parsed as boolean true is read as on
  const noOn: Record<string, unknown> = { ...wf({}) };
  delete noOn.on;
  assert.equal(count('w', noOn), 1);
  assert.equal(count('w', { ...noOn, on: null }), 1);
  assert.equal(count('w', { ...noOn, true: 'push' }), 0);
  assert.equal(count('w', { ...noOn, true: { pull_request_target: {} } }), 1);
});

test('html lang must match the page: a locale for locale pages, en-US for the neutral pages', () => {
  assert.equal(htmlLang('<!doctype html><html lang="en-US"><head>', 'index.html', 'en-US').length, 0);
  assert.equal(htmlLang('<html>', 'index.html', 'en-US').length, 1);
  assert.equal(htmlLang('<html lang="pt-BR">', 'en-us/index.html', 'en-US').length, 1);
});

test('the header logo must be a link to the home page of the page (T-70: it was plain text on the neutral pages)', () => {
  const svg = '<svg role="img" aria-label="EmpireCommunity"></svg>';
  const header = (inner: string) => `<header class="x"><div>${inner}</div></header><main><a href="/other/"><svg></svg></a></main>`;
  assert.equal(headerLogoLink(header(`<a href="/pt-br/" class="a">${svg}</a>`), 'p', '/pt-br/').length, 0);
  assert.equal(headerLogoLink(header(`<a href="/" aria-label="x">${svg}</a>`), 'p', '/').length, 0);
  assert.equal(headerLogoLink(header(svg), 'p', '/').length, 1, 'logo without a link');
  assert.equal(headerLogoLink(header(`<a href="/en-us/">${svg}</a>`), 'p', '/pt-br/').length, 1, 'wrong target');
  assert.equal(headerLogoLink(header(`<a href="/">Home</a>${svg}`), 'p', '/').length, 1, 'a link next to the logo is not the logo link');
  assert.equal(headerLogoLink(header(`<!-- <a href="/">${svg}</a> -->${svg}`), 'p', '/').length, 1, 'a commented-out link is not a link');
  assert.equal(headerLogoLink(`<!-- <header><a href="/">${svg}</a></header> -->` + header(svg), 'p', '/').length, 1, 'a commented-out header is skipped');
});

test('the language selector maps each page to its equivalent and marks only the current locale', () => {
  const pt = '<a href="/pt-br/join/" hreflang="pt-BR" lang="pt-BR" aria-current="true">Português</a>';
  const en = '<a href="/en-us/join/" hreflang="en-US" lang="en-US">English</a>';
  const nav = (...links: string[]) => `<nav aria-label="Idioma">${links.join('')}</nav>`;
  const check = (html: string) => languageSelector(html, 'p', 'pt-br', 'join/').length;

  assert.equal(check(nav(pt, en)), 0);
  assert.equal(check(nav(pt, en) + nav(pt, en)), 0, 'one selector per breakpoint is fine when each is correct');
  assert.equal(check(nav(pt, en.replace('/en-us/join/', '/en-us/'))), 1, 'wrong target');
  assert.equal(check(nav(pt.replace(' aria-current="true"', ''), en)), 1, 'current link not marked');
  assert.equal(check(nav(pt)), 1, 'missing locale');
  assert.equal(check(nav(pt, en.replace(' lang="en-US"', ''))), 1, 'missing lang attribute');
  assert.equal(check(nav(pt, en.replace('aria-current', 'x').replace('<a ', '<a aria-current="page" '))), 1, 'aria-current on the other locale');
  assert.equal(check(nav(pt, en, en)), 1, 'duplicate locale in one selector');
  assert.equal(check(nav(pt, en, pt.replace('hreflang="pt-BR"', 'hreflang="pt-br"'))), 1, 'unsupported hreflang value');
  assert.equal(check(nav(pt, en) + nav(pt)), 1, 'a second selector is checked on its own');
  assert.equal(check('<p>no selector</p>'), 1, 'no selector at all');
});

test('the WhatsApp community link is allowed only on locale gate pages', () => {
  const link = '<a href="https://chat.whatsapp.com/abc">';
  assert.equal(whatsappInviteLink(link, 'pt-br/discord/index.html', true).length, 0);
  assert.equal(whatsappInviteLink(link, 'pt-br/join/index.html', false).length, 1);
  assert.equal(whatsappInviteLink('<a href="https://empirecommunity.org/discord">WhatsApp</a>', 'pt-br/index.html', false).length, 0);
  for (const encoded of ['chat&#46;whatsapp.com', 'chat&#x2E;whatsapp.com', 'chat&period;whatsapp.com', 'chat&#46whatsapp.com',
    // B-HTML: what the old text reader missed and the parser reads (more than seven digits of padding, an upper-case X).
    'chat&#x000002e;whatsapp.com', 'chat&#X2e;whatsapp.com', 'chat&#0000000046;whatsapp.com']) {
    assert.equal(whatsappInviteLink(`<a href="https://${encoded}/abc">`, 'pt-br/join/index.html', false).length, 1, encoded);
  }
});

test('the WhatsApp community link is found wherever an HTML page publishes it, and in plain files by their text', () => {
  const host = 'chat.whatsapp.com/abc';
  for (const [label, html] of [
    ['text', `<p>https://${host}</p>`], ['a comment', `<!-- https://${host} -->`], ['a script string', `<script>var u="https://${host}"</script>`],
    ['a data attribute', `<div data-x="https://${host}"></div>`], ['the noscript reading', `<noscript><a href="https://${host}">x</a></noscript>`],
    ['a template', `<template><a href="https://${host}">x</a></template>`],
  ] as const) {
    assert.equal(whatsappInviteLink(html, 'pt-br/join/index.html', false).length, 1, label);
  }
  assert.equal(whatsappInviteLink('<p>chat. whatsapp.com</p><a href="https://example.org/chat">x</a>', 'pt-br/join/index.html', false).length, 0);
  assert.equal(whatsappInviteLink(`a::after{content:"https://${host}"}`, 'assets/site.css', false).length, 1);
  assert.equal(whatsappInviteLink(`{"u":"https://chat&#46;whatsapp.com/x"}`, 'data.json', false).length, 1, 'plain files keep the reference decoder');
});

test('check-dist reports D-41 for an invite outside the pt-BR gate, in HTML and in CSS, and none for that gate', () => {
  const dist = mkdtempSync(join(tmpdir(), 'check-dist-'));
  const link = '<a href="https://chat.whatsapp.com/abc">';
  try {
    const fixture: Record<string, string> = {
      'pt-br/join/index.html': link,
      'assets/site.css': 'a::after{content:"https://chat.whatsapp.com/abc"}',
      'pt-br/discord/index.html': link,
    };
    for (const [file, body] of Object.entries(fixture)) {
      mkdirSync(dirname(join(dist, file)), { recursive: true });
      writeFileSync(join(dist, file), body);
    }
    const out = spawnSync(process.execPath, ['scripts/check-dist.ts', dist], { encoding: 'utf8' }).stdout;
    const d41 = out.split('\n').filter((line) => line.includes('the WhatsApp community link may appear only'));
    assert.deepEqual(d41.map((line) => /file=([^:]+)::/.exec(line)?.[1]).sort(), ['assets/site.css', 'pt-br/join/index.html']);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

// The gate rule itself (open refused while pending, accepted once launched) is unit-tested with both flag values in
// tests/donations-checks.test.ts; this run checks that check-dist wires it to the real PENDING.legalPages.
test('check-dist passes the real PENDING.legalPages to the open gate: open fails while the legal texts are pending, not after; not-open never (P2-09 m4)', () => {
  const pending = PENDING.legalPages !== false;
  const dist = mkdtempSync(join(tmpdir(), 'check-dist-'));
  const data = (status: string) => {
    const file = join(dist, `support-${status}.yaml`);
    writeFileSync(file, `donations:\n  status: ${status}\n`);
    return file;
  };
  const gate = 'donations.status "open" waits for the new Privacy and Terms';
  const run = (file: string) => spawnSync(process.execPath, ['scripts/check-dist.ts', dist], { encoding: 'utf8', env: { ...process.env, CHECK_DIST_SUPPORT_DATA: file } });
  try {
    mkdirSync(join(dist, 'pt-br/join'), { recursive: true });
    writeFileSync(join(dist, 'pt-br/join/index.html'), '<main></main>');
    const open = run(data('open'));
    const gated = open.stdout.split('\n').some((line) => line.startsWith('::error file=src/data/support.yaml::') && line.includes(gate));
    assert.equal(gated, pending, pending ? 'the legal gate is reported for open' : 'open passes the legal gate once the texts are launched');
    if (pending) assert.equal(open.status, 1, 'and the run exits non-zero');
    const closed = run(data('not-open'));
    assert.equal(closed.stdout.includes(gate), false, 'not-open does not trip the gate');
    const invalid = run(data('opening'));
    assert.ok(invalid.stdout.includes('donations.status must be "not-open" or "open"'), 'an unknown status is reported');
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

// The path A gate rule is unit-tested in tests/donations-checks.test.ts; this run checks that check-dist reads the four real legal
// front matter versions: path A fails unless all four are exactly `PATH_A_LEGAL_VERSION`, the version the service records
// (Sentinela M1).
test('check-dist reads the real Terms and Privacy versions for the path A gate (P3-SITE-A)', () => {
  const versions = (['pt-br', 'en-us'] as const).flatMap((locale) => ['terms-of-service', 'privacy-policy'].map((slug) =>
    legalVersion(readFileSync(`src/content/legal/${locale}/${slug}.md`, 'utf8'))));
  const legal3 = versions.every((version) => version === PATH_A_LEGAL_VERSION);
  const dist = mkdtempSync(join(tmpdir(), 'check-dist-'));
  const file = join(dist, 'support-path-a.yaml');
  writeFileSync(file, 'donations:\n  status: open\n  openPhases: [a]\n');
  try {
    const out = spawnSync(process.execPath, ['scripts/check-dist.ts', dist], { encoding: 'utf8', env: { ...process.env, CHECK_DIST_SUPPORT_DATA: file } }).stdout;
    const gated = out.split('\n').some((line) => line.startsWith('::error file=src/data/support.yaml::') && line.includes(`donations.openPhases [a] needs Terms and Privacy at exactly ${PATH_A_LEGAL_VERSION}`));
    assert.equal(gated, !legal3, legal3 ? 'path A passes the gate when all four texts match' : 'path A is gated while a text differs');
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

// The build refuses the name in the page loader; this run is the second hold, and the one a test can reach (Ensaio, INKIND-QA).
// It runs over a copy of the sources, so it still fails if the call is dropped after the real texts have passed 3.1.
test('critical: check-dist refuses a supporter name while a Privacy text is below 3.1', () => {
  const dist = mkdtempSync(join(tmpdir(), 'check-dist-'));
  const root = join(dist, 'repo');
  const file = join(dist, 'support-supporter.yaml');
  const consent = '{ given: true, isAdult: true, recordedOn: 2026-01-01, evidenceRef: ref-001, scope: [nickname], historyNoticeGiven: true, reviewOn: 2099-01-01 }';
  writeFileSync(file, `donations:\n  status: not-open\nreceivedParts:\n  - id: hdd\n    name: { pt-br: HD, en-us: HDD }\n    quantity: 1\n    supporter: { nickname: Zyxwv, consent: ${consent} }\n`);
  const refused = (privacyEnUs: string) => {
    for (const dir of ['src/data', 'src/content', 'src/i18n/messages']) cpSync(dir, join(root, dir), { recursive: true });
    for (const [locale, version] of [['pt-br', '3.1'], ['en-us', privacyEnUs]]) {
      const policy = join(root, `src/content/legal/${locale}/privacy-policy.md`);
      writeFileSync(policy, readFileSync(policy, 'utf8').replace(/^version: .*$/m, `version: "${version}"`));
    }
    const out = spawnSync(process.execPath, [resolve('scripts/check-dist.ts'), dist], { cwd: root, encoding: 'utf8', env: { ...process.env, CHECK_DIST_SUPPORT_DATA: file } }).stdout;
    assert.match(out, /^check-dist: /m, 'the run reached its summary');
    return out.split('\n').some((line) => line.startsWith('::error file=src/data/support.yaml::') && line.includes('a supporter name needs Privacy 3.1'));
  };
  try {
    assert.equal(refused('3.0'), true, 'one locale behind');
    assert.equal(refused('3.1'), false, 'both locales at 3.1');
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

// A supporter named on a received part is personal data like a team member's: Crivo m1 found the review wired to team.yaml only.
test('critical: check-dist reviews a supporter consent every year and keeps the nickname inside its person block', () => {
  const dist = mkdtempSync(join(tmpdir(), 'check-dist-'));
  const file = join(dist, 'support-supporter.yaml');
  const consent = '{ given: true, isAdult: true, recordedOn: 2019-01-01, evidenceRef: ref-001, scope: [nickname], historyNoticeGiven: true, reviewOn: 2020-01-01 }';
  writeFileSync(file, `donations:\n  status: not-open\nreceivedParts:\n  - id: hdd\n    name: { pt-br: HD, en-us: HDD }\n    quantity: 1\n    supporter: { nickname: Zyxwv, consent: ${consent} }\n`);
  const run = (body: string) => {
    mkdirSync(join(dist, 'pt-br/planning'), { recursive: true });
    writeFileSync(join(dist, 'pt-br/planning/index.html'), `<main>${body}</main>`);
    return spawnSync(process.execPath, ['scripts/check-dist.ts', dist], { encoding: 'utf8', env: { ...process.env, CHECK_DIST_SUPPORT_DATA: file } }).stdout.split('\n').filter((line) => line.includes('(C-4)') || line.includes('consent review'));
  };
  try {
    const inside = run('<article data-person-id="received-hdd"><p>Zyxwv</p></article>');
    assert.equal(inside.length, 1);
    assert.ok(inside[0]?.startsWith('::warning file=src/data/support.yaml::entry received-hdd: consent.reviewOn (2020-01-01)'), inside[0]);
    const outside = run('<p>Zyxwv</p>');
    assert.ok(outside.some((line) => line.startsWith('::error file=pt-br/planning/index.html::') && line.includes('outside a person block')), outside.join('\n'));
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('legal pages are scanned on their <main> only, so the shared pt-BR footer may list the channel', () => {
  const page = '<footer>WhatsApp</footer><main><p>texto legal</p></main>';
  assert.equal(whatsappAbsent(mainContent(page), 'pt-br/terms-of-service/index.html').length, 0);
  assert.equal(whatsappAbsent(mainContent('<main>WhatsApp</main>'), 'f').length, 1);
  assert.equal(mainContent('no main here'), 'no main here');
});

// B-HTML: the <main> is the one the parser builds. A regular expression read `<main>` and `</main>` inside a comment, an attribute or a
// script as boundaries: it cut the page short (WhatsApp after a commented `</main>` went unseen) or reached outside it (the footer).
// B-HTML (Crivo on PR 58): the parser drops tokens a browser never uses but the raw text still carries. A scan that must refuse a
// string wherever it is written reads both, so none of these may pass. Each row is a page that hides the host in a dropped token.
const DROPPED_TOKENS: readonly (readonly [string, (host: string) => string])[] = [
  ['a duplicate attribute', (host) => `<a href="/x" href="${host}">x</a>`],
  ['an end tag attribute', (host) => `<p>x</p></a href="${host}">`],
  ['a stray end tag named with the host', (host) => `<p>x</p></${host.replace(/^https?:\/\//, '').split('/')[0]}>`],
  ['a doctype system identifier', (host) => `<!DOCTYPE html SYSTEM "${host}"><p>x</p>`],
  ['a second doctype in the body', (host) => `<p>x</p><!DOCTYPE html PUBLIC "${host}">`],
  ['a duplicate attribute on a second body tag', (host) => `<body><p>x</p><body class="a" class="${host}">`],
  ['an a inside select', (host) => `<select><a href="${host}">x</a></select>`],
  ['an img inside select', (host) => `<select><img src="${host}"></select>`],
  ['an a inside frameset', (host) => `<frameset><a href="${host}">x</a></frameset>`],
];

test('a string hidden in a token the parser drops still fails the D-41 and C-1 scans (B-HTML, Crivo)', () => {
  for (const [label, page] of DROPPED_TOKENS) {
    assert.equal(whatsappInviteLink(page('https://chat.whatsapp.com/abc'), 'pt-br/join/index.html', false).length, 1, `D-41: ${label}`);
    assert.equal(whatsappAbsent(mainContent(`<main>${page('https://wa.me/1')}</main>`), 'f').length, 1, `C-1: ${label}`);
  }
});

test('mainContent follows the parsed tree: markup-like text inside a comment or an attribute is not a boundary', () => {
  const hiddenAfterComment = '<footer>x</footer><main>texto<!-- </main> --><p>WhatsApp</p></main>';
  assert.equal(whatsappAbsent(mainContent(hiddenAfterComment), 'f').length, 1, 'a commented </main> does not end the main');
  const openingInComment = '<!-- <main> --><footer>WhatsApp</footer><main><p>texto legal</p></main>';
  assert.equal(whatsappAbsent(mainContent(openingInComment), 'f').length, 0, 'a commented <main> does not start it');
  assert.equal(whatsappAbsent(mainContent('<main title="</main>"><p>WhatsApp</p></main>'), 'f').length, 1, 'an attribute holding </main>');
  assert.equal(whatsappAbsent(mainContent('<main><p>wa&#46;me/x</p></main>'), 'f').length, 1, 'a reference is decoded before the scan');
  assert.equal(whatsappAbsent(mainContent('<main>a</main><footer>WhatsApp</footer><main>b</main>'), 'f').length, 0, 'every main is read, nothing outside them');
  assert.equal(whatsappAbsent(mainContent('<main>a</main><main><a href="https://wa.me/1">x</a></main>'), 'f').length, 1, 'a second main is scanned too');
});

test('team data: a marker without an entry fails, and a name outside its person block fails', () => {
  const people = [{ id: 'p-3f9a1c7d2b40', names: ['Ana Souza', 'Aninha'] }];
  const block = '<article data-person-id="p-3f9a1c7d2b40"><p>Ana Souza “Aninha”</p></article>';
  assert.equal(personData(`<main>${block}</main>`, 'x.html', people).length, 0);
  assert.equal(personData('<article data-person-id="p-aaaaaaaaaaaa"></article>', 'x.html', people).length, 1, 'unknown id');
  assert.equal(personData(`${block}<footer>Ana Souza</footer>`, 'x.html', people).length, 1, 'name outside the block');
  assert.equal(personData('<p>Aninhas</p>', 'x.html', people).length, 0, 'whole words only');
  assert.equal(personData('<main>no team</main>', 'x.html', []).length, 0);
});

test('the gate hides the join links only inside @supports selector(:has(*))', () => {
  const ok = '.gate-pending{display:none}@supports selector(:has(*)){.gate:not(:has(.agree:checked)) .gate-links{display:none}}';
  assert.equal(gateCss(ok, 'a.css').length, 0);
  assert.equal(errors(gateCss('.gate-links{display:none}' + ok, 'a.css')), 1);
  assert.equal(errors(gateCss('.gate-pending{display:none}', 'a.css')), 1);
  // After the block, or only after it: the check follows balanced braces, so a rule outside the block cannot pass for one inside.
  assert.equal(errors(gateCss(ok + '.gate-links{display:none}', 'a.css')), 1);
  assert.equal(errors(gateCss('@supports selector(:has(*)){.x{color:red}}.gate:not(:has(.agree:checked)) .gate-links{display:none}', 'a.css')), 1);
  assert.equal(gateCss('@supports selector(:has(*)){@media (width>1px){.x{color:red}}.gate:not(:has(.agree:checked)) .gate-links{display:none}}.a{color:red}', 'a.css').length, 0);
});

test('legal Markdown: raw HTML fails, autolinks and plain text pass; the effective date is read from the front matter', () => {
  const front = '---\ntitle: T\nversion: "1.0"\n---\n';
  assert.equal(legalMarkdownHtml(`${front}## Clause {#a}\n\nSee <https://example.org> and a < b.`, 'f.md').length, 0);
  for (const body of ['<script>alert(1)</script>', 'text <b>bold</b>', '<!-- note -->', '</div>']) {
    assert.equal(errors(legalMarkdownHtml(`${front}${body}`, 'f.md')), 1, body);
  }
  assert.equal(hasEffectiveDate(`${front}text`), false);
  assert.equal(hasEffectiveDate('---\ntitle: T\neffectiveDate: 2026-12-01\n---\ntext'), true);
  assert.equal(hasEffectiveDate('---\ntitle: T\n---\neffectiveDate: 2026-12-01'), false);
  assert.equal(legalVersion('---\ntitle: T\nversion: "3.0"\n---\ntext'), '3.0');
  assert.equal(legalVersion("---\nversion: '2.1'\n---"), '2.1');
  for (const markdown of ['---\ntitle: T\n---\nversion: "3.0"', '---\nversion: "3"\n---', '---\nversion: "3.0\n---', 'version: "3.0"']) {
    assert.equal(legalVersion(markdown), undefined, markdown);
  }
});

test('analytics beacon: exactly one, only that src and token, and none where it is excluded (D-52)', () => {
  const token = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const beacon = (src = 'https://static.cloudflareinsights.com/beacon.min.js', data = `{&quot;token&quot;:&quot;${token}&quot;}`, type = 'module') =>
    `<script type="${type}" src="${src}" data-cf-beacon="${data}"></script>`;
  assert.equal(analyticsBeacon(`<head>${beacon()}</head>`, 'p', true, token).length, 0);
  assert.equal(analyticsBeacon('<head></head>', 'p', false, token).length, 0);
  const bad: [string, string][] = [
    ['none', '<head></head>'],
    ['two', beacon() + beacon()],
    ['another host', beacon('https://evil.test/beacon.min.js')],
    ['another path', beacon('https://static.cloudflareinsights.com/other.js')],
    ['a classic script', beacon(undefined, undefined, 'text/javascript')],
    ['another token', beacon(undefined, '{&quot;token&quot;:&quot;00000000000000000000000000000000&quot;}')],
    ['an extra key', beacon(undefined, `{&quot;token&quot;:&quot;${token}&quot;,&quot;spa&quot;:true}`)],
    ['not JSON', beacon(undefined, 'token')],
  ];
  for (const [label, html] of bad) assert.equal(errors(analyticsBeacon(html, 'p', true, token)), 1, label);
  // Excluded pages: the script, the attribute or the host alone is enough to fail.
  for (const html of [beacon(), '<script data-cf-beacon="{}"></script>', '<link href="https://static.cloudflareinsights.com/">']) {
    assert.equal(errors(analyticsBeacon(html, 'p', false, token)), 1, html);
  }
});

test('stale dates warn, never fail (site-data section 12)', () => {
  const today = new Date('2026-11-11T12:00:00Z');
  const fresh = { whatsappAsOf: '2026-11-09', supportVerifiedOn: '2026-11-11', reviewOns: [{ id: 'p-000000000001', on: '2027-11-10' }] };
  assert.deepEqual(staleDates(fresh, today), []);
  const stale = staleDates(
    { whatsappAsOf: '2026-05-01', supportVerifiedOn: '2026-07-01', reviewOns: [{ id: 'p-000000000001', on: '2026-11-10' }, { id: 'p-000000000002', on: '2026-11-11' }] },
    today,
  );
  assert.deepEqual(stale.map((finding) => finding.file), ['src/data/community.yaml', 'src/data/support.yaml', 'src/data/team.yaml']);
  assert.ok(stale.every((finding) => finding.level === 'warning'));
  // Exactly at the limit is not stale: 180 and 90 days.
  assert.deepEqual(staleDates({ whatsappAsOf: '2026-05-15', supportVerifiedOn: '2026-08-13', reviewOns: [] }, today), []);
});

test('critical: check-dist refuses the CI fixture value in the folder that ships, and only there', () => {
  const root = mkdtempSync(join(tmpdir(), 'check-dist-'));
  const refused = (folder: string) => {
    const page = join(root, folder, 'en-us/support/index.html');
    mkdirSync(dirname(page), { recursive: true });
    writeFileSync(page, '<a href="https://billing.stripe.com/p/login/ciFixtureOnly">x</a>');
    const out = spawnSync(process.execPath, ['scripts/check-dist.ts', join(root, folder)], { encoding: 'utf8' }).stdout;
    assert.match(out, /^check-dist: /m, 'the run reached its summary');
    return out.split('\n').some((line) => line.startsWith('::error file=en-us/support/index.html::') && line.includes('ciFixtureOnly is in the folder that ships'));
  };
  try {
    assert.equal(refused('dist'), true);
    assert.equal(refused('dist-open-forms'), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
