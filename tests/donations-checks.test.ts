import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  charsetFirst, contributePage, donationsBlock, donationsBlockElsewhere, formPage, ledgerPage, monthlyClosed, noReferrerMeta, reservedDonationsPath, supportOnlyPage, supportStatus,
} from '../scripts/lib/donations-checks.ts';
import { paymentGuard } from '../scripts/lib/dist-checks.ts';
import { t } from '../src/i18n/index.ts';

const errors = (findings: { level?: string }[]) => findings.filter((f) => f.level === 'error').length;

const MESSAGE = 'Money donations are not open yet.';
// A synthetic portal login link of the shape the site data accepts.
const PORTAL = 'https://billing.stripe.com/p/login/aB3dE9';
const REFERRER = '<meta name="referrer" content="no-referrer">';
// A whole document, because the guard reads the page with a real HTML parser and a fragment is a parse error (no doctype).
const documentOf = (main: string, head = `<meta charset="utf-8">${REFERRER}`) =>
  `<!doctype html><html lang="pt-BR"><head>${head}<title>t</title></head><body><main>${main}</main></body></html>`;

const NOT_OPEN = `<p data-donations="not-open" class="x">${MESSAGE}</p>`;
const notOpenPage = (block = NOT_OPEN, extra = '') => documentOf(`${block}${extra}`);

const OPEN_FORM = [
  '<form id="donation-form" method="post" action="/donations/api/v1/checkout" class="x">',
  '<input type="hidden" name="locale" value="pt-br">',
  '<label for="amount">Valor</label><input id="amount" name="amount" type="text" inputmode="decimal" required maxlength="14" autocomplete="off">',
  '<div data-amount-presets hidden><button type="button" data-amount="10">R$ 10</button></div>',
  '<input id="display-name" name="display_name" maxlength="20" autocomplete="off">',
  '<button type="submit">Doar</button>',
  '</form>',
].join('');
const openBlock = (form = OPEN_FORM) => `<div data-donations="open">${form}</div>`;
const openPage = (block = openBlock(), extra = '') => documentOf(`${block}${extra}`);
const OPEN = { status: 'open', notOpenMessage: MESSAGE, locale: 'pt-br' } as const;
const swap = (from: string, to: string) => {
  assert.ok(OPEN_FORM.includes(from), `the fixture has "${from}"`);
  return openBlock(OPEN_FORM.replace(from, to));
};

test('the fixtures themselves are clean: a valid open page and a valid not-open page pass with no finding', () => {
  assert.deepEqual(formPage(openPage(), 'p', OPEN), []);
  assert.deepEqual(formPage(notOpenPage(), 'p', MESSAGE), []);
});

test('support page, not open: one plain-text block, no form, no panel, no Donations script, the meta tags, no beacon (D-28, P2-09)', () => {
  assert.equal(formPage(notOpenPage(), 'p', { status: 'not-open', notOpenMessage: MESSAGE, locale: 'pt-br' }).length, 0);
  const bad: [string, string][] = [
    ['no block', notOpenPage('')],
    ['two blocks', notOpenPage(NOT_OPEN, NOT_OPEN)],
    ['a link inside the block', notOpenPage(`<p data-donations="not-open">${MESSAGE} <a href="https://x.test">Send</a></p>`)],
    ['another message', notOpenPage('<p data-donations="not-open">Donate now</p>')],
    ['an analytics beacon', notOpenPage(NOT_OPEN, '<script defer src="https://static.cloudflareinsights.com/beacon.min.js"></script>')],
    ['a form while not open', notOpenPage(NOT_OPEN, '<form method="post" action="/donations/api/v1/checkout"></form>')],
    ['a panel marker while not open', notOpenPage(NOT_OPEN, '<div data-donations-panel hidden></div>')],
    ['the Donations panel script while not open', notOpenPage(NOT_OPEN, '<script type="module" src="/_astro/DonationsPanel.astro_astro_type_script_index_0_lang.D4MxFJQI.js"></script>')],
    ['the Donations form script while not open', notOpenPage(NOT_OPEN, '<script type="module" src="/_astro/DonationsOpen.astro_astro_type_script_index_0_lang.CbYV6ULh.js"></script>')],
    ['an unknown donations state', notOpenPage(NOT_OPEN, '<p data-donations="closed">x</p>')],
    ['a nameless select while not open', notOpenPage(NOT_OPEN, '<select><option>1</option></select>')],
    ['no referrer meta', documentOf(NOT_OPEN, '<meta charset="utf-8">')],
    ['a referrer meta with another policy', documentOf(NOT_OPEN, '<meta charset="utf-8"><meta name="referrer" content="origin">')],
    ['two referrer metas', documentOf(NOT_OPEN, `<meta charset="utf-8">${REFERRER}${REFERRER}`)],
    ['no charset meta', documentOf(NOT_OPEN, REFERRER)],
    ['the charset meta not first in head', documentOf(NOT_OPEN, `${REFERRER}<meta charset="utf-8">`)],
    ['another charset', documentOf(NOT_OPEN, `<meta charset="windows-1252">${REFERRER}`)],
  ];
  for (const [label, html] of bad) assert.ok(errors(formPage(html, 'p', MESSAGE)) >= 1, label);
  assert.equal(formPage(notOpenPage(NOT_OPEN, '<p data-donations="soon">soon</p>'), 'p', MESSAGE).length, 0, 'the soon notice belongs to the not-open page');
});

test('support page, open: one form that posts to the donations service and to nothing else (P2-09)', () => {
  const bad: [string, string][] = [
    ['a get form', openPage(swap('method="post"', 'method="get"'))],
    ['another action', openPage(swap('/donations/api/v1/checkout', '/donations/api/v1/other'))],
    ['an external action', openPage(swap('/donations/api/v1/checkout', 'https://pay.example/checkout'))],
    ['a payment host as action', openPage(swap('/donations/api/v1/checkout', 'https://www.mercadopago.com.br/checkout'))],
    ['a target', openPage(swap('class="x"', 'class="x" target="_blank"'))],
    ['a multipart form', openPage(swap('class="x"', 'class="x" enctype="multipart/form-data"'))],
    ['the old amount_cents name', openPage(swap('name="amount"', 'name="amount_cents"'))],
    ['an unknown field', openPage(swap('<button type="submit">', '<input name="email"><button type="submit">'))],
    ['a radio for the amount', openPage(swap('<button type="submit">', '<input type="radio" name="amount" value="10"><button type="submit">'))],
    ['a second amount control', openPage(swap('<button type="submit">', '<input name="amount" type="text"><button type="submit">'))],
    ['an amount without maxlength 14', openPage(swap('maxlength="14"', 'maxlength="30"'))],
    ['an amount that is not required', openPage(swap(' required', ''))],
    ['an amount with a pattern attribute', openPage(swap('maxlength="14"', 'maxlength="14" pattern="[0-9]+"'))],
    ['an amount without inputmode decimal', openPage(swap(' inputmode="decimal"', ''))],
    ['an amount with another inputmode', openPage(swap('inputmode="decimal"', 'inputmode="numeric"'))],
    ['a name without maxlength 20', openPage(swap('maxlength="20"', ''))],
    ['no hidden locale', openPage(swap('<input type="hidden" name="locale" value="pt-br">', ''))],
    ['the other locale', openPage(swap('value="pt-br"', 'value="en-us"'))],
    ['a visible locale field', openPage(swap('type="hidden"', 'type="text"'))],
    ['a quick-fill that submits', openPage(swap('<button type="button" data-amount="10">', '<button data-amount="10" name="amount">'))],
    ['a checkbox input', openPage(swap('<button type="submit">', '<input type="checkbox"><button type="submit">'))],
    ['a file input', openPage(swap('<button type="submit">', '<input type="file"><button type="submit">'))],
    ['an image input', openPage(swap('<button type="submit">', '<input type="image" src="/x.png"><button type="submit">'))],
    ['a submit input beside the button', openPage(swap('<button type="submit">', '<input type="submit"><button type="submit">'))],
    ['a reset input', openPage(swap('<button type="submit">', '<input type="reset"><button type="submit">'))],
    ['a named submit button (it would post a fourth field)', openPage(swap('<button type="submit">', '<button type="submit" name="extra" value="x">'))],
    ['a named button that is no submit button', openPage(swap('<button type="button" data-amount="10">', '<button type="button" name="amount" data-amount="10">'))],
    ['the form closed before its controls (an empty form beside them)', openPage(openBlock(OPEN_FORM.replace('<input type="hidden" name="locale"', '</form><input type="hidden" name="locale"')))],
    ['a control of the block outside the form', openPage(swap('</form>', '</form><input name="amount" type="text">'))],
    ['a select in the block', openPage(swap('<button type="submit">', '<select name="amount"><option value="1">1</option></select><button type="submit">'))],
    ['a nameless select in the block', openPage(swap('<button type="submit">', '<select><option>1</option></select><button type="submit">'))],
    ['a select outside the block', openPage(openBlock(), '<select name="x"><option>1</option></select>')],
    ['a nameless select outside the block (only the select rule sees it)', openPage(openBlock(), '<select><option>1</option></select>')],
    ['a preset container that is not hidden', openPage(swap('data-amount-presets hidden', 'data-amount-presets'))],
    ['two submit buttons', openPage(swap('</form>', '<button type="submit">Again</button></form>'))],
    ['a script inside the block', openPage(swap('</form>', '</form><script>x()</script>'))],
    ['a meta inside the block', openPage(swap('</form>', '</form><meta http-equiv="refresh" content="0;url=https://x.test">'))],
    ['a link element inside the block', openPage(swap('</form>', '</form><link rel="prefetch" href="/x">'))],
    ['an iframe in the block', openPage(swap('</form>', '</form><iframe src="/x"></iframe>'))],
    ['an embed in the block', openPage(swap('</form>', '</form><embed src="/x">'))],
    ['a base in the block', openPage(swap('</form>', '</form><base href="/">'))],
    ['a second form outside the block', openPage(openBlock(), '<form action="/x"></form>')],
    ['the soon notice beside the open block', openPage(openBlock(), '<p data-donations="soon">soon</p>')],
    ['both blocks', openPage(openBlock(), '<p data-donations="not-open">x</p>')],
    ['no block', openPage('')],
    ['no referrer meta', documentOf(openBlock(), '<meta charset="utf-8">')],
  ];
  for (const [label, html] of bad) assert.ok(errors(formPage(html, 'p', OPEN)) >= 1, label);
  // The state must be the one the site data asks for, either way round.
  assert.equal(errors(formPage(openPage(), 'p', { status: 'not-open', notOpenMessage: MESSAGE, locale: 'pt-br' })), 1);
  assert.equal(errors(formPage(openPage('<p data-donations="not-open">x</p>'), 'p', OPEN)), 1);
});

test('svg in the block: an animation that can rewrite an address is refused, an svg address is judged like any other (Sentinela S6)', () => {
  const svg = (inner: string) => openPage(swap('</form>', `</form><svg viewBox="0 0 1 1">${inner}</svg>`));
  assert.equal(errors(formPage(svg('<path d="M0 0"/>'), 'p', OPEN)), 0, 'an honest svg passes');
  const bad: [string, string][] = [
    ['animate', '<a href="/x"><animate attributeName="href" values="//evil.example/"/></a>'],
    ['set', '<a href="/x"><set attributeName="href" to="https://evil.example/"/></a>'],
    ['animateTransform', '<animateTransform attributeName="transform" type="rotate" to="1"/>'],
    ['animateMotion', '<animateMotion path="M0 0"/>'],
    ['an external xlink:href', '<a xlink:href="https://evil.example/"><text>x</text></a>'],
    ['an external svg href', '<a href="//evil.example/"><text>x</text></a>'],
    ['use with an external href', '<use href="https://evil.example/x.svg#a"/>'],
  ];
  for (const [label, inner] of bad) assert.ok(errors(formPage(svg(inner), 'p', OPEN)) >= 1, label);
});

test('every address in the open block is local: one slash that is not followed by a slash or a backslash, or a fragment (Sentinela S1, M2)', () => {
  const inBlock = (href: string) => openPage(swap('</form>', `</form><a href="${href}">x</a>`));
  for (const href of ['/pt-br/terms-of-service/', '/pt-br/privacy-policy/#donations', '#obrigado', '/x?y=1']) assert.equal(errors(formPage(inBlock(href), 'p', OPEN)), 0, href);
  const foreign = [
    'https://pay.example/', 'http://pay.example/', '//pay.example/', '/\\pay.example/', '\\\\pay.example/', ' /x', '\t/x', 'javascript:alert(1)',
    'data:text/html,x', 'mailto:a@b.c', 'x/y', '',
    // Character references are decoded by the parser, so these ARE the protocol-relative address a browser resolves (Sentinela C1).
    '&#47;&#47;pay.example/', '/&#47;evil.example/pay', '/&#x2F;evil.example/pay', '/&sol;evil.example', 'java&#115;cript:x',
    // A control or space character inside the address (Sentinela C2): a browser drops a tab or a newline before it resolves.
    '/\t/evil.example/pay', '/\n/evil.example/pay', '/\r/evil.example', '/ /evil.example', '/\u0000/x', '/\u0085/x', '/x y',
    // An `&` that is still an `&` after decoding.
    '/x?a=1&amp;b=2',
  ];
  // (A browser's URL parser drops a tab or newline and reads "/\t/evil.example" as "//evil.example": that is why the rule refuses
  // the character instead of trusting the local test on the raw value. The WHATWG URL algorithm is not re-run here.)
  for (const href of foreign) assert.ok(errors(formPage(inBlock(href), 'p', OPEN)) >= 1, JSON.stringify(href));
  for (const [attribute, tag] of [['src', 'img'], ['srcset', 'img'], ['poster', 'video'], ['data', 'span'], ['ping', 'a'], ['cite', 'blockquote'], ['background', 'table'], ['manifest', 'span']] as const) {
    assert.ok(errors(formPage(openPage(swap('</form>', `</form><${tag} ${attribute}="https://pay.example/x">x</${tag}>`)), 'p', OPEN)) >= 1, attribute);
  }
});

// What the parser decodes is what the browser sees, so a coded spelling that decodes to the contract's value IS the contract's
// value and passes; any spelling that decodes to something else fails. Quoting, case and spacing are free for the same reason.
test('spellings: markup spelling that reads as the contract value passes, any value that reads differently fails (Ensaio s2)', () => {
  const variants: [string, string, boolean][] = [
    ['single quotes', OPEN_FORM.replace('method="post" action="/donations/api/v1/checkout"', "method='post' action='/donations/api/v1/checkout'"), true],
    ['unquoted values', OPEN_FORM.replace('method="post" action="/donations/api/v1/checkout"', 'method=post action=/donations/api/v1/checkout'), true],
    ['upper-case tag and attribute names', OPEN_FORM.replace('<form id="donation-form" method="post"', '<FORM ID="donation-form" METHOD="post"').replace('</form>', '</FORM>'), true],
    ['upper-case method and type values', OPEN_FORM.replace('method="post"', 'method="POST"').replace('type="hidden"', 'type="HIDDEN"'), true],
    ['line breaks and tabs inside the tag', OPEN_FORM.replace('method="post" action', 'method="post"\n\t action'), true],
    ['attributes in another order', OPEN_FORM.replace('type="text" inputmode="decimal" required maxlength="14"', 'maxlength="14" required inputmode="decimal" type="text"'), true],
    ['an entity that decodes to the action', OPEN_FORM.replace('action="/donations', 'action="&#47;donations'), true],
    ['an entity that decodes to the field name', OPEN_FORM.replace('name="amount"', 'name="am&#111;unt"'), true],
    ['an entity that decodes to the method', OPEN_FORM.replace('method="post"', 'method="po&#115;t"'), true],
    ['an entity that decodes to the locale', OPEN_FORM.replace('value="pt-br"', 'value="pt&#45;br"'), true],
    ['an entity that decodes to the maxlength', OPEN_FORM.replace('maxlength="14"', 'maxlength="&#49;4"'), true],
    ['a query string on the action', OPEN_FORM.replace('checkout"', 'checkout?x=1"'), false],
    ['a trailing space in the action', OPEN_FORM.replace('checkout"', 'checkout "'), false],
    ['a duplicated action (the first one wins)', OPEN_FORM.replace('action="/donations/api/v1/checkout"', 'action="/elsewhere" action="/donations/api/v1/checkout"'), false],
    ['a capital in a field name', OPEN_FORM.replace('name="amount"', 'name="Amount"'), false],
    ['an entity that decodes to another name', OPEN_FORM.replace('name="amount"', 'name="amount&#95;cents"'), false],
    ['an entity that decodes to another locale', OPEN_FORM.replace('value="pt-br"', 'value="en&#45;us"'), false],
    ['a quoted greater-than hiding an override', OPEN_FORM.replace('<button type="submit">', '<input type="text" value="a>b" formaction="https://pay.example/"><button type="submit">'), false],
  ];
  for (const [label, form, accepted] of variants) {
    const found = errors(formPage(openPage(openBlock(form)), 'p', OPEN));
    assert.equal(found === 0, accepted, `${label}: ${found} error(s)`);
  }
});

// Sentinela's proofs of concept (re-checks of P2-09, confirmed in Chromium): each one hides a control or a form from a
// hand-written scanner while a browser builds it. The parser builds it too, so each is found. `evil` is a button tied to the form.
const EVIL = '<button form=donation-form formaction=/x name=evil value=1>go</button>';
const POCS: [string, string][] = [
  ['A: an unquoted value ending in a quote', '<button form=donation-form formaction=/x name=evil value=a">go</button>'],
  ['B: a second form whose unquoted value ends in a quote', '<form method=post action=//evil.example/ id=a"><input name=amount></form>'],
  ['D1: a no-break space after the tag name, the button inside a quoted value', `<p\u00a0x=">${EVIL}">`],
  ['D2: a vertical tab after the tag name, same', `<p\u000Bx=">${EVIL}">`],
  ['E1: an svg script with src and markup inside it', `<svg><script src="/_astro/x.js"><p>${EVIL}</p></script></svg>`],
  ['E2: an svg script of type ld+json and markup inside it', `<svg><script type="application/ld+json"><p>${EVIL}</p></script></svg>`],
  ['E3: an svg style and markup inside it', `<svg><style><p>${EVIL}</p></style></svg>`],
  ['a noscript holding the form-tied button (markup when scripting is off)', `<noscript>${EVIL}</noscript>`],
  ['a template holding the form-tied button', `<template>${EVIL}</template>`],
  ['the plain control', EVIL],
];

test('Sentinela proofs of concept: every one is refused after the block, in the open page and in the not-open page', () => {
  for (const [label, extra] of POCS) {
    assert.ok(errors(formPage(openPage(openBlock(), extra), 'p', OPEN)) >= 1, `open: ${label}`);
    assert.ok(errors(formPage(notOpenPage(NOT_OPEN, extra), 'p', MESSAGE)) >= 1, `not open: ${label}`);
    assert.ok(donationsBlock(openPage(openBlock(), extra), 'live', 'pt-br').findings.length > 0, `monitor: ${label}`);
  }
  // The same tags inside the block.
  for (const [label, extra] of POCS) assert.ok(errors(formPage(openPage(swap('</form>', `${extra}</form>`)), 'p', OPEN)) >= 1, `in the block: ${label}`);
});

test('markup the standard calls an error is refused, whatever it would mean after recovery', () => {
  const broken: [string, string][] = [
    ['a stray "<"', '<p>1 < 2</p>'],
    ['a "<" before a space', '< form action="/x">'],
    ['a CDATA section in html', '<![CDATA[ x ]]>'],
    ['a processing instruction', '<?php x ?>'],
    ['a missing space between attributes', '<a href="/x"title="y">x</a>'],
    ['a duplicated attribute', '<a href="/x" href="//evil.example/">x</a>'],
    ['a quote in an attribute name', '<a x"y="z">x</a>'],
    ['an unexpected character in an unquoted value', '<a href=/x"y>x</a>'],
    ['an end tag with attributes', '<p>x</p a="b">'],
  ];
  for (const [label, extra] of broken) {
    assert.ok(errors(formPage(openPage(openBlock(), extra), 'p', OPEN)) >= 1, `open: ${label}`);
    assert.ok(errors(formPage(notOpenPage(NOT_OPEN, extra), 'p', MESSAGE)) >= 1, `not open: ${label}`);
  }
  assert.ok(errors(formPage(`<main>${NOT_OPEN}</main>`, 'p', MESSAGE)) >= 1, 'a fragment with no doctype');
});

test('what a browser reads as plain text is not a finding: honest markup passes, and inert text is not mistaken for a control', () => {
  const honest = [
    '<a href="/pt-br/" title="a>b" data-x="it\'s" hidden>x</a><br/>',
    '<script type="application/ld+json">{"a":"<b>"}</script>',
    '<style>a > b { c: "d" }</style>',
    '<textarea><form action="/x"></textarea>',
    '<xmp><form action="/x"></xmp>',
    '<!-- <form action="/x"> -->',
    '<p>5 &lt; 6 and a &amp; b</p>',
  ];
  for (const extra of honest) assert.equal(errors(formPage(openPage(openBlock(), extra), 'p', OPEN)), 0, extra);
});

test('the whole support page is scanned, not only the block: no form attribute, no override, no named control outside (Sentinela S2)', () => {
  const stray: [string, string][] = [
    ['a form attribute on a control outside', '<input name="amount" form="donation-form">'],
    ['a form attribute on a button outside', '<button type="submit" form="donation-form">Doar</button>'],
    ['a form attribute without a name', '<input type="hidden" form="donation-form">'],
    ['formaction on a link', '<a href="/x" formaction="https://pay.example/">x</a>'],
    ['formaction on a button outside', '<button formaction="https://pay.example/">x</button>'],
    ['formmethod on a button outside', '<button formmethod="get">x</button>'],
    ['formtarget on a button outside', '<button formtarget="_blank">x</button>'],
    ['formenctype on a button outside', '<button formenctype="multipart/form-data">x</button>'],
    ['formnovalidate on a button outside', '<button formnovalidate>x</button>'],
    ['a named control outside, no form attribute', '<input name="display_name">'],
    ['a named select outside', '<select name="amount"></select>'],
    ['a named fieldset outside', '<fieldset name="amount"></fieldset>'],
    ['a quoted greater-than before a form attribute', '<input title="a>b" form="donation-form">'],
    ['a quoted greater-than before formaction', '<a title=\'x>y\' formaction="https://pay.example/">x</a>'],
  ];
  for (const [label, extra] of stray) {
    assert.ok(errors(formPage(openPage(openBlock(), extra), 'p', OPEN)) >= 1, `open: ${label}`);
    assert.ok(errors(formPage(notOpenPage(NOT_OPEN, extra), 'p', MESSAGE)) >= 1, `not open: ${label}`);
  }
  assert.equal(errors(formPage(openPage(openBlock(), '<a href="/pt-br/" title="a>b">ok</a>'), 'p', OPEN)), 0, 'a quoted greater-than in an honest attribute is fine');
});

test('the live monitor reads the same page: the open form passes with the path locale, a stray override or the wrong locale fails (Alicerce S2)', () => {
  assert.deepEqual(donationsBlock(openPage(), 'live', 'pt-br').findings, []);
  assert.equal(donationsBlock(openPage(), 'live', 'pt-br').state, 'open');
  assert.ok(donationsBlock(openPage(), 'live', 'en-us').findings.length > 0, 'a pt-br form on the en-us path');
  assert.deepEqual(donationsBlock(openPage(), 'live').findings, [], 'without a path locale it accepts either');
  assert.ok(donationsBlock(openPage(openBlock(), '<a title="a>b" formaction="https://x.test/">x</a>'), 'live', 'pt-br').findings.length > 0);
  assert.equal(donationsBlock(notOpenPage(), 'live', 'pt-br').state, 'not-open');
  assert.equal(donationsBlock(documentOf(''), 'live').state, 'invalid');
});

// Why the page is read twice: a `noscript` in `head` is text when scripting is on and markup when it is off, so a second referrer meta
// inside it exists for a visitor without scripts and not for one with them. Only the scripting-off reading sees it (Sentinela G).
test('the meta checks run on both readings: a referrer or charset meta that exists only when scripting is off is found (Sentinela S9)', () => {
  const only = (inNoscript: string) => documentOf(NOT_OPEN, `<meta charset="utf-8">${REFERRER}<noscript>${inNoscript}</noscript>`);
  assert.deepEqual(formPage(only(''), 'p', MESSAGE), [], 'an empty noscript is harmless');
  const hostile: [string, string][] = [
    ['a second referrer meta with another policy', '<meta name="referrer" content="unsafe-url">'],
    ['a second referrer meta with the same policy', REFERRER],
  ];
  for (const [label, inside] of hostile) {
    assert.equal(noReferrerMeta(only(inside), 'p').length, 1, `referrer: ${label}`);
    assert.ok(errors(formPage(only(inside), 'p', MESSAGE)) >= 1, `page: ${label}`);
  }
  // The charset meta must be first in both readings: a noscript that opens the head breaks it in both.
  assert.equal(charsetFirst(documentOf(NOT_OPEN, '<noscript><meta charset="utf-8"></noscript><meta charset="utf-8">'), 'p').length, 1);
  assert.equal(charsetFirst(documentOf(NOT_OPEN, `<meta charset="utf-8">${REFERRER}`), 'p').length, 0);
});

test('the encoding and referrer metas are read from the parsed head', () => {
  assert.equal(noReferrerMeta(documentOf('', `<meta charset="utf-8">${REFERRER}`), 'p').length, 0);
  assert.equal(noReferrerMeta(documentOf('', '<META NAME="Referrer" CONTENT="No-Referrer">'), 'p').length, 0);
  assert.equal(noReferrerMeta(documentOf('<p title="<meta name=referrer content=no-referrer>">x</p>', '<meta charset="utf-8">'), 'p').length, 1, 'inside an attribute is not a tag');
  assert.equal(charsetFirst(documentOf(''), 'p').length, 0);
  assert.equal(charsetFirst(documentOf('', '<META CHARSET="UTF-8">'), 'p').length, 0);
  for (const head of ['', REFERRER, `<meta http-equiv="content-type" content="text/html; charset=utf-8">${REFERRER}`, `<title>x</title><meta charset="utf-8">`, '<meta charset="utf-16">']) {
    assert.equal(charsetFirst(documentOf('', head), 'p').length, 1, head);
  }
});

test('donations.status and the legal gate: the build refuses open while the legal texts are pending (m4)', () => {
  const data = (status: unknown) => ({ donations: { status }, goal: {} });
  assert.deepEqual(supportStatus(data('not-open'), true), { status: 'not-open', findings: [] });
  assert.deepEqual(supportStatus(data('not-open'), false), { status: 'not-open', findings: [] });
  assert.deepEqual(supportStatus(data('open'), false), { status: 'open', shape: 'phase2', findings: [] });
  const gated = supportStatus(data('open'), true);
  assert.equal(gated.status, 'open');
  assert.equal(errors(gated.findings), 1, 'open with the legal texts pending fails');
  for (const bad of [data('opening'), data(undefined), data(true), { donations: 'open' }, { donations: null }, {}, null, 'open', 7]) {
    const result = supportStatus(bad, false);
    assert.equal(result.status, undefined, JSON.stringify(bad));
    assert.equal(errors(result.findings), 1, JSON.stringify(bad));
  }
});

const PANEL = '<div data-donations-panel hidden></div><script type="module" src="/_astro/DonationsPanel.astro_astro_type_script_index_0_lang.x.js"></script>';
const SUPPORT_NOTES = ['obrigado', 'pendente', 'nao-concluido'].map((id) => `<p id="${id}" class="thanks-note x">n</p>`).join('');

test('allowPanel admits the read-only panel and its script, never the block, a form or the form script (SITE-IA)', () => {
  assert.deepEqual(donationsBlockElsewhere(PANEL, 'q', true), []);
  const bad = [
    '<div data-donations="open"></div>',
    '<div data-donations="not-open">x</div>',
    '<div data-donations></div>',
    '<div data-donations-panelx></div>',
    '<form method="post" action="/donations/api/v1/checkout"></form>',
    '<script type="module" src="/_astro/DonationsOpen.astro_astro_type_script_index_0_lang.x.js"></script>',
  ];
  for (const html of bad) assert.ok(donationsBlockElsewhere(`${PANEL}${html}`, 'q', true).length >= 1, html);
});

test('support page: no form, panel or script; the three return notes while donations are open (SITE-IA)', () => {
  assert.deepEqual(supportOnlyPage(documentOf(SUPPORT_NOTES), 'p', true), []);
  assert.deepEqual(supportOnlyPage(documentOf('<p>ajuda</p>'), 'p', false), []);
  const bad: [string, string][] = [
    ['a missing note', documentOf(SUPPORT_NOTES.replace('id="pendente"', 'id="x"'))],
    ['a note that always shows', documentOf(SUPPORT_NOTES.replace('class="thanks-note x"', 'class="x"'))],
    ['a form', documentOf(`${SUPPORT_NOTES}<form></form>`)],
    ['a named control', documentOf(`${SUPPORT_NOTES}<input name="email">`)],
    ['the panel', documentOf(`${SUPPORT_NOTES}${PANEL}`)],
    ['a donations block', documentOf(`${SUPPORT_NOTES}${NOT_OPEN}`)],
    ['no referrer meta', documentOf(SUPPORT_NOTES, '<meta charset="utf-8">')],
    ['the beacon', documentOf(`${SUPPORT_NOTES}<span data-cf-beacon="{}"></span>`)],
  ];
  for (const [label, html] of bad) assert.ok(errors(supportOnlyPage(html, 'p', true)) >= 1, label);
});

test('ledger pages: one read-only panel once open, none before, and nothing that takes input (SITE-IA)', () => {
  assert.deepEqual(ledgerPage(documentOf(PANEL), 'p', true), []);
  assert.deepEqual(ledgerPage(documentOf('<p>em breve</p>'), 'p', false), []);
  const bad: [string, string, boolean][] = [
    ['open with no panel', documentOf('<p>x</p>'), true],
    ['a panel before the opening', documentOf(PANEL), false],
    ['a form', documentOf(`${PANEL}<form></form>`), true],
    ['a named control', documentOf(`${PANEL}<input name="amount">`), true],
    ['a return note', documentOf(`${PANEL}<p id="obrigado" class="thanks-note">n</p>`), true],
    ['no referrer meta', documentOf(PANEL, '<meta charset="utf-8">'), true],
    ['the beacon', documentOf(`${PANEL}<span data-cf-beacon="{}"></span>`), true],
  ];
  for (const [label, html, open] of bad) assert.ok(errors(ledgerPage(html, 'p', open)) >= 1, label);
});

test('/donations/ is reserved, and the donations parts stay off every other page (P2-09)', () => {
  assert.equal(reservedDonationsPath(['pt-br/support/index.html', 'donations', 'donations/healthz', 'donationsx/a']).length, 2);
  assert.equal(donationsBlockElsewhere('<p data-donations="not-open">x</p>', 'q').length, 1);
  assert.equal(donationsBlockElsewhere('<div data-donations-panel hidden></div>', 'q').length, 1);
  assert.equal(donationsBlockElsewhere('<script type="module" src="/_astro/DonationsPanel.astro_astro_type_script_index_0_lang.x.js"></script>', 'q').length, 1);
  assert.equal(donationsBlockElsewhere('<p title="a>b" data-donations="open">x</p>', 'q').length, 1);
  assert.equal(donationsBlockElsewhere('<a x=a" data-donations=open>x</a>', 'q').length, 1, 'raw text: behind an unquoted quote');
  assert.equal(donationsBlockElsewhere('<!-- data-donations-panel -->', 'q').length, 1, 'raw text: in a comment');
  assert.equal(donationsBlockElsewhere('<p>x</p><script type="module" src="/_astro/page.abc.js"></script>', 'q').length, 0);
});

// Path A of phase 3 (contract phase 3, sections 0 and a; Design P3 1.4 and 2): the form the service accepts once `a` is open.
const PATH_A_FORM = [
  '<form id="donation-form" method="post" action="/donations/api/v1/checkout">',
  '<input type="hidden" name="locale" value="pt-br">',
  '<input type="hidden" name="kind" value="one_off">',
  '<input type="hidden" name="currency" value="BRL">',
  '<label for="amount">Valor</label><input id="amount" name="amount" type="text" inputmode="decimal" required maxlength="14" autocomplete="off">',
  '<div data-amount-presets hidden><button type="button" data-amount="10">R$ 10</button></div>',
  '<fieldset><legend>Meio de pagamento</legend>',
  '<label><input type="radio" name="method" value="pix" required> Pix</label>',
  '<label><input type="radio" name="method" value="credit" required> Crédito</label>',
  '<label><input type="radio" name="method" value="debit" required> Débito</label>',
  '</fieldset>',
  '<input id="display-name" name="display_name" maxlength="20" autocomplete="off">',
  '<input id="email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required>',
  '<label><input id="consent" type="checkbox" name="consent" value="1" required> Li e concordo com os ',
  '<a href="/pt-br/terms-of-service/" target="_blank" rel="noopener">Termos</a> e a <a href="/pt-br/privacy-policy/" target="_blank" rel="noopener">Privacidade</a>.</label>',
  '<p id="consent-error" hidden>Marque a caixa.</p>',
  '<p data-summary data-template="Você vai contribuir com R$ {amount} uma vez, {method}." aria-live="polite"></p>',
  '<button type="submit">Continuar</button>',
  '</form>',
].join('');
const NOTES = '<p id="obrigado" class="thanks-note">Obrigado</p><p id="pendente" class="thanks-note">Pendente</p><p id="nao-concluido" class="thanks-note">Não concluído</p>';
const pathABlock = (form = PATH_A_FORM, extra = '') => `<div data-donations="open">${extra}${form}</div>`;
const OPEN_A = { ...OPEN, shape: 'path-a' } as const;
const swapA = (from: string, to: string) => {
  assert.ok(PATH_A_FORM.includes(from), `the path A fixture has "${from}"`);
  return pathABlock(PATH_A_FORM.replace(from, to));
};

test('path A: the clean form passes, its shape is reported, and the build compares it with the site data (P3-SITE-A)', () => {
  assert.deepEqual(formPage(openPage(pathABlock()), 'p', OPEN_A), []);
  assert.deepEqual(formPage(openPage(pathABlock()), 'p', OPEN), [], 'no expected shape: either form passes (the live monitor)');
  assert.equal(donationsBlock(openPage(pathABlock()), 'p', 'pt-br').shape, 'path-a');
  assert.equal(donationsBlock(openPage(), 'p', 'pt-br').shape, 'phase2');
  assert.equal(donationsBlock(notOpenPage(), 'p').shape, undefined, 'a not-open page has no form shape');
  assert.equal(errors(formPage(openPage(pathABlock()), 'p', { ...OPEN, shape: 'phase2' })), 1, 'path A built while the data asks for phase 2');
  assert.equal(errors(formPage(openPage(), 'p', OPEN_A)), 1, 'phase 2 built while the data asks for path A');
});

test('path A: every field rule of the contract and Design P3 is enforced (P3-SITE-A)', () => {
  const radio = (value: string) => `<input type="radio" name="method" value="${value}" required>`;
  const bad: [string, string][] = [
    ['no consent box', swapA('<input id="consent" type="checkbox" name="consent" value="1" required>', '')],
    ['a pre-ticked consent', swapA('value="1" required>', 'value="1" required checked>')],
    ['a consent that is not required', swapA('name="consent" value="1" required', 'name="consent" value="1"')],
    ['a consent value other than 1', swapA('name="consent" value="1"', 'name="consent" value="yes"')],
    ['two consent boxes', swapA('<p id="consent-error"', '<input type="checkbox" name="consent" value="1" required><p id="consent-error"')],
    ['a consent posted as a hidden field', swapA('<input id="consent" type="checkbox" name="consent" value="1" required>', '<input type="hidden" name="consent" value="1">')],
    ['another checkbox', swapA('<p id="consent-error"', '<input type="checkbox" name="news" value="1"><p id="consent-error"')],
    ['a nameless checkbox', swapA('<p id="consent-error"', '<input type="checkbox"><p id="consent-error"')],
    ['a method missing', swapA(radio('debit'), '')],
    ['a method twice', swapA(radio('debit'), radio('credit'))],
    ['an extra method (international card)', swapA(radio('debit'), `${radio('debit')}${radio('card_intl')}`)],
    ['a method that is not required', swapA(radio('pix'), '<input type="radio" name="method" value="pix">')],
    ['a pre-checked method', swapA(radio('pix'), '<input type="radio" name="method" value="pix" required checked>')],
    ['a method posted as a hidden field', swapA(radio('pix'), '<input type="hidden" name="method" value="pix">')],
    ['another radio group', swapA('</fieldset>', '<input type="radio" name="speed" value="1"></fieldset>')],
    ['no kind', swapA('<input type="hidden" name="kind" value="one_off">', '')],
    ['a monthly kind', swapA('value="one_off"', 'value="monthly"')],
    ['no currency', swapA('<input type="hidden" name="currency" value="BRL">', '')],
    ['another currency', swapA('value="BRL"', 'value="USD"')],
    ['a box (the server sets it, D-120)', swapA('</fieldset>', '</fieldset><input type="hidden" name="box" value="project_fund">')],
    ['cycles', swapA('</fieldset>', '</fieldset><input type="hidden" name="cycles" value="3">')],
    ['a Discord link (phase d)', swapA('</fieldset>', '</fieldset><input type="hidden" name="discord" value="1">')],
    ['no e-mail', swapA('<input id="email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required>', '')],
    ['an e-mail as a text field', swapA('name="email" type="email"', 'name="email" type="text"')],
    ['an e-mail that is not required', swapA('maxlength="254" required>', 'maxlength="254">')],
    ['an e-mail with another cap', swapA('maxlength="254"', 'maxlength="320"')],
    ['two e-mail fields', swapA('<p id="consent-error"', '<input name="email" type="email" maxlength="254" required><p id="consent-error"')],
    ['a disabled method fieldset', swapA('<fieldset>', '<fieldset disabled>')],
    ['a named method fieldset', swapA('<fieldset>', '<fieldset name="x">')],
    ['a consent link off the origin', swapA('href="/pt-br/terms-of-service/"', 'href="https://pay.example/terms"')],
  ];
  for (const [label, block] of bad) assert.ok(errors(formPage(openPage(block), 'p', OPEN_A)) >= 1, label);
  // Any phase 3 key turns the form into a phase 3 form, as the service reads it: a phase 2 form never carries one.
  assert.ok(errors(formPage(openPage(swap('</form>', '<input type="hidden" name="email" value="">\n</form>')), 'p', OPEN)) >= 1, 'a stray phase 3 key');
  assert.ok(errors(formPage(openPage(swap('</form>', '<input type="radio" name="x" value="1"></form>')), 'p', OPEN)) >= 1, 'a radio in the phase 2 form');
  assert.ok(errors(formPage(openPage(swap('</form>', '<fieldset></fieldset></form>')), 'p', OPEN)) >= 1, 'a fieldset in the phase 2 form');
});

const PATH_C_FORM = PATH_A_FORM.replace('value="debit" required> Débito</label>', 'value="debit" required> Débito</label><label><input type="radio" name="method" value="card_intl" required> Internacional</label>');

test('path C: path A plus the international card, and nothing wider (P3-C-8)', () => {
  assert.notEqual(PATH_C_FORM, PATH_A_FORM);
  const page = openPage(pathABlock(PATH_C_FORM));
  assert.deepEqual(formPage(page, 'p', { ...OPEN, shape: 'path-c' }), []);
  assert.equal(donationsBlock(page, 'p', 'pt-br').shape, 'path-c');
  assert.equal(errors(formPage(page, 'p', OPEN_A)), 1, 'the international card built while the data asks for path A only');
  const bad: [string, string][] = [
    ['a method missing', pathABlock(PATH_C_FORM.replace('value="debit"', 'value="paypal"'))],
    ['a box', pathABlock(PATH_C_FORM.replace('</fieldset>', '</fieldset><input type="hidden" name="box" value="project_fund">'))],
    ['another currency', pathABlock(PATH_C_FORM.replace('value="BRL"', 'value="USD"'))],
    ['a payment host in the block', pathABlock(PATH_C_FORM, '<a href="https://checkout.stripe.com/x">x</a>')],
  ];
  for (const [label, block] of bad) assert.ok(errors(formPage(openPage(block), 'p', { ...OPEN, shape: 'path-c' })) >= 1, label);
});

test('donations.openPhases [a, b] needs open, the portal link and Terms and Privacy 3.3; c is refused until its release (MS-2)', () => {
  const data = (openPhases: unknown, extra: Record<string, unknown> = { portalUrl: PORTAL }, status = 'open') => ({ donations: { status, openPhases, ...extra } });
  const v32 = ['3.2', '3.2', '3.2', '3.2'];
  const v33 = ['3.3', '3.3', '3.3', '3.3'];
  assert.deepEqual(supportStatus(data(['a', 'b']), false, v33), { status: 'open', shape: 'path-b', portalUrl: PORTAL, findings: [] });
  assert.deepEqual(supportStatus(data(['a']), false, v32), { status: 'open', shape: 'path-a', portalUrl: PORTAL, findings: [] }, 'portalUrl without b');
  const gated: [string, unknown, string[]][] = [
    ['b still at 3.2', data(['a', 'b']), v32],
    ['b with one file behind', data(['a', 'b']), ['3.3', '3.3', '3.3', '3.2']],
    ['b without the portal link', data(['a', 'b'], {}), v33],
    ['b while not open', data(['a', 'b'], undefined, 'not-open'), v33],
    ['b without a', data(['b']), v33],
    ['c after a only', data(['a', 'c']), v33],
    ['c without a', data(['c']), v33],
    ['all three, at the version of c', data(['a', 'b', 'c']), ['3.4', '3.4', '3.4', '3.4']],
    ['a test portal link', data(['a'], { portalUrl: 'https://billing.stripe.com/p/login/test_aB3' }), v32],
  ];
  for (const [label, input, versions] of gated) assert.equal(errors(supportStatus(input, false, versions).findings), 1, label);
});

test('donations.openPhases: path A needs open and Terms and Privacy at exactly 3.2 in all four files (contract phase 3, C10, C11; Sentinela M1)', () => {
  const data = (status: unknown, openPhases?: unknown) => ({ donations: openPhases === undefined ? { status } : { status, openPhases } });
  const v32 = ['3.2', '3.2', '3.2', '3.2'];
  assert.deepEqual(supportStatus(data('open', ['a']), false, v32), { status: 'open', shape: 'path-a', findings: [] });
  assert.deepEqual(supportStatus(data('open', []), false, ['2.1', '2.1', '2.1', '2.1']), { status: 'open', shape: 'phase2', findings: [] });
  const gated: [string, readonly (string | undefined)[]][] = [
    ['all at the old 3.1', ['3.1', '3.1', '3.1', '3.1']],
    ['one file still 3.1', ['3.2', '3.2', '3.2', '3.1']],
    ['one version unreadable', ['3.2', '3.2', undefined, '3.2']],
    ['a later Terms version the service does not record', ['3.3', '3.2', '3.3', '3.2']],
    ['all four at a later version', ['3.3', '3.3', '3.3', '3.3']],
    ['a later major', ['4.0', '4.0', '4.0', '4.0']],
    ['no file read', []],
  ];
  for (const [label, versions] of gated) {
    const result = supportStatus(data('open', ['a']), false, versions);
    assert.equal(result.shape, 'path-a', label);
    assert.equal(errors(result.findings), 1, label);
  }
  assert.ok(errors(supportStatus(data('not-open', ['a']), false, v32).findings) >= 1, 'path A while not open');
  for (const bad of [['b'], ['a', 'a'], 'a', [1], null]) {
    assert.equal(errors(supportStatus(data('open', bad), false, v32).findings), 1, JSON.stringify(bad));
  }
});

// Ensaio P3-SITE-A-QA (Minor 1): the consent label must name the Terms and the Privacy Policy (C11, D-121; Design P3 2).
test('path A: the consent label names the Terms and the Privacy Policy as same-origin links in a new tab (C11, D-121; Ensaio)', () => {
  const terms = '<a href="/pt-br/terms-of-service/" target="_blank" rel="noopener">Termos</a>';
  const privacy = '<a href="/pt-br/privacy-policy/" target="_blank" rel="noopener">Privacidade</a>';
  const bad: [string, string][] = [
    ['no Terms link', swapA(terms, 'Termos')],
    ['no Privacy link', swapA(privacy, 'Privacidade')],
    ['no link at all', swapA(`${terms} e a ${privacy}`, 'Termos e a Privacidade')],
    ['the Terms link opens in the same tab', swapA(terms, '<a href="/pt-br/terms-of-service/">Termos</a>')],
    ['the Privacy link has no noopener', swapA(privacy, '<a href="/pt-br/privacy-policy/" target="_blank">Privacidade</a>')],
    ['the Terms link points at another page', swapA(terms, '<a href="/pt-br/" target="_blank" rel="noopener">Termos</a>')],
    ['the links sit outside the consent label', swapA(`${terms} e a ${privacy}.</label>`, `</label>${terms} ${privacy}`)],
  ];
  for (const [label, block] of bad) assert.ok(errors(formPage(openPage(block), 'p', OPEN_A)) >= 1, label);
});

test('path A: no named control is disabled, since a disabled control is silently left out of the post (Ensaio S1, R-4)', () => {
  const cases: [string, string, string][] = [
    ['a method radio', '<input type="radio" name="method" value="debit" required>', '<input type="radio" name="method" value="debit" required disabled>'],
    ['the hidden kind', '<input type="hidden" name="kind" value="one_off">', '<input type="hidden" name="kind" value="one_off" disabled>'],
    ['the hidden currency', '<input type="hidden" name="currency" value="BRL">', '<input type="hidden" name="currency" value="BRL" disabled>'],
    ['the e-mail', 'maxlength="254" required>', 'maxlength="254" required disabled>'],
    ['the consent', 'name="consent" value="1" required>', 'name="consent" value="1" required disabled>'],
  ];
  for (const [label, from, to] of cases) assert.ok(errors(formPage(openPage(swapA(from, to)), 'p', OPEN_A)) >= 1, label);
});

const CTA = '<a href="/pt-br/contribute/form/">Contribuir</a>';
const contributeOpen = (notes = NOTES, cta = CTA, extra = '') => documentOf(`${notes}${cta}${PANEL}${extra}`);

test('contribute page, open: a link to the form, the panel and the return notes, and nothing that takes input (SITE-IA-FORM)', () => {
  assert.deepEqual(contributePage(contributeOpen(), 'p', OPEN_A), []);
  assert.deepEqual(contributePage(contributeOpen('<p id="obrigado" class="thanks-note">Obrigado</p>'), 'p', { ...OPEN, shape: 'phase2' }), [], 'phase 2 returns to #obrigado only');
  const retryOnly = NOTES.replace('Não concluído', CTA);
  const bad: [string, string][] = [
    ['the form back on the page', contributeOpen(NOTES, CTA, openBlock())],
    ['a form outside any block', contributeOpen(NOTES, CTA, PATH_A_FORM)],
    ['a named control', contributeOpen(NOTES, CTA, '<input name="amount">')],
    ['the form script', contributeOpen(NOTES, CTA, '<script type="module" src="/_astro/DonationsOpen.astro_astro_type_script_index_0_lang.x.js"></script>')],
    ['no link to the form', contributeOpen(NOTES, '')],
    ['only the retry link of a note leads to the form', contributeOpen(retryOnly, '')],
    ['a link to the form of the other locale', contributeOpen(NOTES, '<a href="/en-us/contribute/form/">x</a>')],
    ['no panel', documentOf(`${NOTES}${CTA}`)],
    ['the not-open sentence while open', contributeOpen(NOTES, CTA, `<p>${MESSAGE}</p>`)],
    ['no referrer meta', documentOf(`${NOTES}${CTA}${PANEL}`, '<meta charset="utf-8">')],
    ['the beacon', contributeOpen(NOTES, CTA, '<span data-cf-beacon="{}"></span>')],
  ];
  for (const id of ['obrigado', 'pendente', 'nao-concluido']) {
    bad.push([`no #${id} note`, contributeOpen(NOTES.replace(`id="${id}"`, 'id="outro"'))]);
    bad.push([`#${id} always shows`, contributeOpen(NOTES.replace(`<p id="${id}" class="thanks-note">`, `<p id="${id}">`))]);
  }
  for (const [label, html] of bad) assert.ok(errors(contributePage(html, 'p', OPEN_A)) >= 1, label);
});

test('contribute page, not open: the sentence, and no link to the form, panel, block or note (SITE-IA-FORM)', () => {
  const closed = { status: 'not-open', notOpenMessage: MESSAGE, locale: 'pt-br' } as const;
  assert.deepEqual(contributePage(documentOf(`<p>${MESSAGE}</p>`), 'p', closed), []);
  const bad: [string, string][] = [
    ['no sentence', documentOf('<p>em breve</p>')],
    ['a link to the form', documentOf(`<p>${MESSAGE}</p>${CTA}`)],
    ['the panel', documentOf(`<p>${MESSAGE}</p>${PANEL}`)],
    ['a donations block', documentOf(NOT_OPEN)],
    ['a return note', documentOf(`<p>${MESSAGE}</p><p id="obrigado" class="thanks-note">n</p>`)],
  ];
  for (const [label, html] of bad) assert.ok(errors(contributePage(html, 'p', closed)) >= 1, label);
});

test('the form page carries no return note: the service sends the payer back to contribute (SITE-IA-FORM)', () => {
  for (const id of ['obrigado', 'pendente', 'nao-concluido']) {
    assert.ok(errors(formPage(openPage(pathABlock(PATH_A_FORM, `<p id="${id}" class="thanks-note">n</p>`)), 'p', OPEN_A)) >= 1, id);
  }
});

// Path B (site-data 10.2): the path A form unchanged, then one monthly form per box.
const PORTAL_PAGE_LINK = `<a href="${PORTAL}" rel="noopener noreferrer">Cancelar</a>`;
const monthlyForm = (id: string, box: string, cycles: string) => PATH_A_FORM
  .replace('id="donation-form"', `id="${id}"`)
  .replace('value="one_off">', `value="monthly"><input type="hidden" name="box" value="${box}">${cycles}`)
  .replace('<label><input type="radio" name="method" value="debit" required> Débito</label>', '')
  .replace(/ id="(amount|display-name|email|consent|consent-error)"/g, ` id="$1-${box}"`)
  .replace('for="amount"', `for="amount-${box}"`);
const CYCLES_FIELD = '<input name="cycles" type="number" required min="2" max="12" step="1">';
const PUBLIC_TOTAL = `<p class="x">${t('pt-br', 'donations.monthly.project.public')}</p>`;
const PROJECT = monthlyForm('monthly-project-form', 'project_fund', CYCLES_FIELD).replace('</form>', `${PUBLIC_TOTAL}</form>`);
const COST = monthlyForm('monthly-cost-form', 'cost_help', '');
const pathB = (project = PROJECT, cost = COST, oneOff = PATH_A_FORM) => openPage(`<div data-donations="open">${oneOff}${project}${cost}</div>`);
const OPEN_B = { ...OPEN, shape: 'path-b' } as const;
const changed = (form: string, from: string, to: string) => {
  assert.ok(form.includes(from), `the fixture has "${from}"`);
  return form.replace(from, to);
};

test('path B: the one-off form and the two monthly ones pass, and each rule of the three is enforced (MS-2)', () => {
  assert.deepEqual(formPage(pathB(), 'p', OPEN_B), []);
  assert.equal(donationsBlock(pathB(), 'p').shape, 'path-b', 'no locale and no expected shape: the live monitor');
  assert.equal(errors(formPage(pathB(), 'p', OPEN_A)), 1, 'monthly built while the data asks for path A');
  assert.ok(errors(formPage(openPage(pathABlock()), 'p', OPEN_B)) >= 1, 'path A built while the data asks for monthly');
  const bad: [string, string][] = [
    ['no Cost Help form', pathB(PROJECT, '')],
    ['no one-off form', pathB(PROJECT, COST, '')],
    ['two Project Fund forms', pathB(PROJECT, PROJECT)],
    ['cycles in the Cost Help form', pathB(PROJECT, changed(COST, 'value="cost_help">', `value="cost_help">${CYCLES_FIELD}`))],
    ['no cycles in the Project Fund form', pathB(changed(PROJECT, CYCLES_FIELD, ''))],
    ['cycles already filled', pathB(changed(PROJECT, 'step="1"', 'step="1" value="12"'))],
    ['more than 12 cycles', pathB(changed(PROJECT, 'max="12"', 'max="24"'))],
    ['cycles not required', pathB(changed(PROJECT, 'type="number" required', 'type="number"'))],
    ['a box in the one-off form', pathB(PROJECT, COST, changed(PATH_A_FORM, 'value="BRL">', 'value="BRL"><input type="hidden" name="box" value="cost_help">'))],
    ['another box', pathB(changed(PROJECT, 'value="project_fund"', 'value="cost_help"'))],
    ['debit in a monthly form', pathB(changed(PROJECT, 'value="credit" required> Crédito</label>', 'value="credit" required> Crédito</label><label><input type="radio" name="method" value="debit" required> D</label>'))],
    ['a checked method', pathB(PROJECT, changed(COST, 'value="pix" required', 'value="pix" required checked'))],
    ['a monthly form that posts elsewhere', pathB(changed(PROJECT, '/donations/api/v1/checkout', '/donations/api/v1/other'))],
    ['a monthly form with no consent', pathB(PROJECT, changed(COST, 'type="checkbox" name="consent" value="1" required', 'type="hidden" name="consent" value="1"'))],
    ['a monthly form with a disabled box', pathB(PROJECT, changed(COST, 'name="box" value="cost_help"', 'name="box" value="cost_help" disabled'))],
    ['a repeated id', pathB(PROJECT, changed(COST, 'id="email-cost_help"', 'id="email"'))],
    ['a payment host in the block', pathB(PROJECT, changed(COST, '<button type="submit">', '<a href="https://checkout.stripe.com/x">x</a><button type="submit">'))],
    ['a fourth form', pathB(PROJECT, `${COST}<form method="post" action="/donations/api/v1/checkout"></form>`)],
  ];
  for (const [label, html] of bad) assert.ok(errors(formPage(html, 'p', OPEN_B)) >= 1, label);
});

test('path B: the build fails unless the Project Fund form shows that the promised total is public (D-154)', () => {
  const english = PUBLIC_TOTAL.replace(t('pt-br', 'donations.monthly.project.public'), t('en-us', 'donations.monthly.project.public'));
  const bad: [string, string][] = [
    ['no sentence', pathB(changed(PROJECT, PUBLIC_TOTAL, ''))],
    ['the other locale', pathB(changed(PROJECT, PUBLIC_TOTAL, english))],
    ['outside the form', pathB(changed(PROJECT, PUBLIC_TOTAL, ''), `${COST}${PUBLIC_TOTAL}`)],
    ['hidden until a script runs', pathB(changed(PROJECT, PUBLIC_TOTAL, `<div hidden>${PUBLIC_TOTAL}</div>`))],
    ['hidden by a class', pathB(changed(PROJECT, 'class="x"', 'class="hidden"'))],
  ];
  for (const [label, html] of bad) assert.equal(errors(formPage(html, 'p', OPEN_B)), 1, label);
});

test('the cancel link: one link on Support with exactly the portal address, and the portal host nowhere else (MS-2)', () => {
  const support = (links: string) => documentOf(`${NOTES}${links}`);
  assert.deepEqual(supportOnlyPage(support(PORTAL_PAGE_LINK), 'p', true, PORTAL), []);
  assert.deepEqual(supportOnlyPage(documentOf(PORTAL_PAGE_LINK), 'p', false, PORTAL), [], 'kept while donations are not open');
  const bad: [string, string][] = [
    ['no link', ''],
    ['two links', `${PORTAL_PAGE_LINK}${PORTAL_PAGE_LINK}`],
    ['a longer address', PORTAL_PAGE_LINK.replace(PORTAL, `${PORTAL}x`)],
    ['no noreferrer', PORTAL_PAGE_LINK.replace('noopener noreferrer', 'noopener')],
    ['no rel', PORTAL_PAGE_LINK.replace(' rel="noopener noreferrer"', '')],
  ];
  for (const [label, links] of bad) assert.equal(errors(supportOnlyPage(support(links), 'p', true, PORTAL)), 1, label);

  const emails = new Set<string>();
  const once = `href="${PORTAL}"`;
  assert.equal(errors(paymentGuard(support(PORTAL_PAGE_LINK), 'p', emails, once)), 0);
  assert.equal(errors(paymentGuard(support(PORTAL_PAGE_LINK), 'p', emails)), 1, 'on any other page');
  assert.equal(errors(paymentGuard(support(`${PORTAL_PAGE_LINK}${PORTAL_PAGE_LINK}`), 'p', emails, once)), 1, 'twice on the page');
  assert.equal(errors(paymentGuard(support(PORTAL_PAGE_LINK.replace(PORTAL, 'https://billing.stripe.com/p/login/other')), 'p', emails, once)), 1, 'another address');
});

test('the closed state: without b no monthly control, without the portal link no boxes frame (MS-2)', () => {
  const closed = { monthly: false, portal: false };
  assert.deepEqual(monthlyClosed(openPage(pathABlock()), 'p', closed), []);
  assert.deepEqual(monthlyClosed(openPage(openBlock()), 'p', closed), []);
  for (const [label, html] of [
    ['a monthly form', pathB()],
    ['a box control alone', documentOf('<input type="hidden" name="box" value="cost_help">')],
    ['a cycles control alone', documentOf('<input name="cycles" type="number">')],
    ['a monthly kind', documentOf('<input type="hidden" name="kind" value="monthly">')],
    ['the boxes frame', documentOf('<div data-block="boxes" hidden></div>')],
  ] as const) assert.ok(errors(monthlyClosed(html, 'p', closed)) >= 1, label);
  assert.deepEqual(monthlyClosed(pathB(), 'p', { monthly: true, portal: true }), []);
  assert.deepEqual(monthlyClosed(documentOf('<div data-block="boxes" hidden></div>'), 'p', { monthly: false, portal: true }), [], 'b removed, the link kept');
});

test('path B: the one-off form stays the path A form, so neither the phase 2 form nor the international card passes beside the monthly ones', () => {
  const card = changed(PATH_A_FORM, 'value="debit" required> Débito</label>', 'value="debit" required> Débito</label><label><input type="radio" name="method" value="card_intl" required> Internacional</label>');
  assert.ok(errors(formPage(pathB(PROJECT, COST, card), 'p', OPEN_B)) >= 1, 'card_intl before phase c');
  assert.ok(errors(formPage(pathB(PROJECT, COST, OPEN_FORM), 'p', OPEN_B)) >= 1, 'a one-off form with no method, e-mail or consent');
});

test('path B: a closed details or a hiding class, under any variant, does not count as showing the promised total (D-154)', () => {
  const classed = ['sr-only', 'invisible', 'opacity-0', 'max-sm:hidden', 'dark:md:invisible', '!hidden', 'sm:opacity-0!'].map((name) => PUBLIC_TOTAL.replace('class="x"', `class="${name}"`));
  for (const hidden of [`<details><summary>x</summary>${PUBLIC_TOTAL}</details>`, ...classed]) {
    assert.equal(errors(formPage(pathB(changed(PROJECT, PUBLIC_TOTAL, hidden)), 'p', OPEN_B)), 1, hidden);
  }
});
