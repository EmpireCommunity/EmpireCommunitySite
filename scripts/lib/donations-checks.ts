// Checks of the money pages (donations contract section 2 and 6.15, site-data sections 10 and 10.1, plan P2-09): the form
// page (the one page with the form), Contribute and Support (no form, the return notes) and Transparency and Planning (the
// read-only panel).
// Shared by the build (`scripts/check-dist.ts`) and the live integrity monitor (`scripts/lib/integrity-rules.ts`). Pure:
// HTML text in, findings out.
//
// The page is read with parse5, a parser that implements the HTML Standard's tree construction, so the checks run on the tree a
// browser builds and never on a hand-made reading of the text. Two earlier hand-written scanners were each bypassed by a
// stretch a browser reads differently (a quote, a no-break space, markup inside an svg script), and that is why none is left.
// The page is parsed twice, with scripting on and off, because a `noscript` element holds text in one reading and markup in the
// other; every rule applies to both trees and a finding in either counts. (A finding only the scripting-off reading makes: a second
// referrer meta or a form-tied button inside a `noscript`; tests/donations-checks.test.ts pins both.) Any parse error the standard names is a finding too:
// Astro writes clean HTML, and markup that needs error recovery to mean anything is markup to refuse. Attribute values are the
// decoded ones the browser sees: `&#47;` is a slash here as it is there.
import { CHECKOUT_PATH, CONSENT_VALUE, EMAIL_MAXLENGTH, PATH_A_FIXED, PATH_A_METHODS, PATH_C_METHODS } from '../../src/lib/donation-amount.ts';
import { isLocale, routePath, type Locale } from '../../src/lib/routes.ts';
import { err } from './dist-checks.ts';
import type { Finding } from './dist-checks.ts';
import { attrsOf, elementsOf, isElement, parsedReadings, textOf } from './html-tree.ts';
import type { Element, Item } from './html-tree.ts';

interface Reading {
  /** Every element of the tree in document order. */
  items: Item[];
  parseErrors: string[];
}

/** The elements inside one element, itself excluded. */
const insideOf = (element: Element): Set<Element> => new Set(elementsOf(element).map((item) => item.element).filter((other) => other !== element));

/** The two readings of a page: scripting on and off (what a `noscript` element means differs between them). */
function readings(html: string): Reading[] {
  return parsedReadings(html).map(({ document, parseErrors }) => ({ items: elementsOf(document), parseErrors }));
}

/** The one address the donation form may post to (donations contract section 2): the service, on the same origin. */
export const CHECKOUT_ACTION = CHECKOUT_PATH;
const PHASE2_FIELDS: ReadonlySet<string> = new Set(['amount', 'locale', 'display_name']);
/**
 * The keys phase 3 adds (donations contract phase 3, section 0 "Transition"): a form posting any of them is a phase 3 form, which
 * the service refuses while its phase is closed. The site builds paths A and C, so `box`, `cycles` and `discord` stay unknown fields.
 */
const PHASE3_KEYS: ReadonlySet<string> = new Set(['method', 'currency', 'kind', 'box', 'cycles', 'email', 'consent', 'discord']);
const PATH_A_FIELDS: ReadonlySet<string> = new Set([...PHASE2_FIELDS, 'method', 'currency', 'kind', 'email', 'consent']);
/** The return notes path A needs (contract phase 3 (a), "Return URLs"): one element per fragment the service sends back to. */
const PATH_A_NOTES = ['obrigado', 'pendente', 'nao-concluido'] as const;
/**
 * Which form the open block carries: the phase 2 form, the path A form of phase 3 (a), or that form with phase (c)'s card.
 * Path C keeps the three notes of path A: the Stripe `cancel_url` returns to `#nao-concluido` (contract phase 3 v2.2, (c)).
 */
export type FormShape = 'phase2' | 'path-a' | 'path-c';
const CONTROLS: ReadonlySet<string> = new Set(['input', 'select', 'textarea', 'button', 'output', 'object', 'fieldset']);
const FORM_OVERRIDES = ['formaction', 'formmethod', 'formtarget', 'formenctype', 'formnovalidate'] as const;
/** Elements the open block never holds: the ones that load, redirect or script, and the svg animations that can rewrite an address. */
const FORBIDDEN_IN_BLOCK: ReadonlySet<string> = new Set([
  'script', 'iframe', 'object', 'embed', 'base', 'meta', 'link', 'frame', 'frameset', 'applet',
  'animate', 'set', 'animatetransform', 'animatemotion',
]);
const URL_ATTRIBUTES: ReadonlySet<string> = new Set(['href', 'src', 'action', 'poster', 'data', 'srcset', 'background', 'cite', 'ping', 'manifest']);
/** A local address: one slash that is not followed by a slash or a backslash (a protocol-relative address), or a fragment. */
const LOCAL_ADDRESS = /^(?:\/(?![/\\])|#)/;
/** `&`, a space or a control character (C0, DEL, C1), by code point, so the check holds no control character in a pattern. */
const hasUnsafeAddressCharacter = (value: string): boolean =>
  [...value].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return char === '&' || code <= 0x20 || (code >= 0x7f && code <= 0x9f);
  });

const DONATIONS_SCRIPT = /(?:^|[/\\])Donations[^/\\]*\.js(?:$|[?#])/i;
const DONATIONS_STATES = ['not-open', 'open', 'soon'];

/**
 * The `open` block (donations contract section 2, P2-09): exactly one form, posting by POST to the donations service on the
 * same origin and nowhere else. It has one submit button, optional nameless `type="button"` quick-fill buttons in a container
 * that stays `hidden` until the script runs, no pattern on the amount, and every address in it is a plain local one. No payment
 * host is ever written in the page (that is a header, the CSP). Its fields are one of two shapes (`FormShape`):
 * - phase 2: only `amount`, `locale` and `display_name`, no radio and no checkbox;
 * - path A (contract phase 3, sections 0 and a): those plus the `method` radios (pix, credit, debit, each once, required, none
 *   checked), the hidden `kind=one_off` and `currency=BRL`, one required `email` field and one required `consent` checkbox of value
 *   `1`, never pre-ticked, whose label links the locale Terms and Privacy pages in a new tab; no path A control is disabled. Any
 *   other phase 3 key (`box`, `cycles`, `discord`) is unknown;
 * - path C (contract phase 3 (c)): path A with the `card_intl` method radio as well. A `card_intl` radio is what makes a form
 *   path C, so the build and the monitor read the same thing.
 */
function openBlockFindings(inside: readonly Item[], file: string, locale: string | undefined): { shape: FormShape; findings: Finding[] } {
  const findings: Finding[] = [];
  const forms = inside.filter((item) => item.name === 'form');
  if (forms.length !== 1) return { shape: 'phase2', findings: [err(file, `the open block needs exactly one form, found ${forms.length}`)] };
  const form = forms[0]?.attrs ?? new Map<string, string>();
  if ((form.get('method') ?? '').toLowerCase() !== 'post') findings.push(err(file, 'the donation form must use method="post"'));
  if (form.get('action') !== CHECKOUT_ACTION) findings.push(err(file, `the donation form action must be exactly ${CHECKOUT_ACTION}`));
  const enctype = form.get('enctype');
  if (enctype !== undefined && enctype.toLowerCase() !== 'application/x-www-form-urlencoded') findings.push(err(file, 'the donation form takes the default encoding only'));
  if (form.has('target')) findings.push(err(file, 'the donation form has no target'));
  for (const item of inside) {
    if (FORBIDDEN_IN_BLOCK.has(item.name)) findings.push(err(file, `the open block holds no <${item.name}>`));
    for (const attribute of item.element.attrs) {
      const name = attribute.name.toLowerCase();
      if (!URL_ATTRIBUTES.has(name)) continue;
      // `&` and any control or space character are refused before the local test: the value here is the decoded one the browser resolves.
      if (hasUnsafeAddressCharacter(attribute.value) || !LOCAL_ADDRESS.test(attribute.value)) {
        findings.push(err(file, `the open block holds only plain local addresses: ${name}=${JSON.stringify(attribute.value)}`));
      }
    }
  }
  // Only the controls INSIDE the form count: a control the block holds outside it has no form owner (the form attribute is banned on the
  // whole page), so it posts nothing, and an empty form must not pass because its would-be fields sit beside it.
  const owned = insideOf(forms[0]?.element as Element);
  for (const item of inside) {
    if (CONTROLS.has(item.name) && !owned.has(item.element)) findings.push(err(file, `a <${item.name}> of the open block sits outside the donation form`));
  }
  const controls = inside.filter((item) => CONTROLS.has(item.name) && owned.has(item.element));
  // The shape is read the way the service reads it: the presence of any phase 3 key, on any control (S1, P3-A1).
  const phase3 = controls.some((item) => PHASE3_KEYS.has(item.attrs.get('name') ?? ''));
  const international = controls.some((item) => item.attrs.get('name') === 'method' && item.attrs.get('value') === 'card_intl');
  const shape: FormShape = !phase3 ? 'phase2' : international ? 'path-c' : 'path-a';
  const fields = phase3 ? PATH_A_FIELDS : PHASE2_FIELDS;
  const named = new Map<string, Map<string, string>[]>();
  let submits = 0;
  for (const item of controls) {
    const attrs = item.attrs;
    const type = (attrs.get('type') ?? (item.name === 'button' ? 'submit' : 'text')).toLowerCase();
    if (item.name === 'button') {
      // One submit button, with no name: a submit button posts its own name and value, so a name would add a field of its own. Any
      // other button is a script quick-fill: `type="button"`, so it never submits, and no name, so it is never posted.
      if (type === 'submit') submits += 1;
      else if (type !== 'button') findings.push(err(file, 'a button of the donation form is the submit button or a type="button"'));
      if (attrs.has('name')) findings.push(err(file, 'no button of the donation form has a name: a named button posts a field of its own'));
      continue;
    }
    if (item.name === 'fieldset' && phase3) {
      // The method group (Design P3 1.4, a `fieldset` with its `legend`). A fieldset posts nothing, but a name would be one more key
      // and `disabled` would silently drop the method from the post.
      if (attrs.has('name') || attrs.has('disabled')) findings.push(err(file, 'the method fieldset has no name and is never disabled'));
      continue;
    }
    if (item.name !== 'input') findings.push(err(file, `the donation form has no ${item.name}`));
    const name = attrs.get('name');
    if (['file', 'image', 'submit', 'reset'].includes(type)) findings.push(err(file, `the donation form has no ${type} input`));
    // A radio is only the path A method choice, a checkbox only the path A consent: anything else would post a value the service
    // does not model, or tick something for the donor.
    if (type === 'radio' && !(phase3 && name === 'method')) findings.push(err(file, 'the donation form has no radio input other than the path A method choice'));
    if (type === 'checkbox' && !(phase3 && name === 'consent')) findings.push(err(file, 'the donation form has no checkbox input other than the path A consent'));
    if (name === undefined) continue;
    if (!fields.has(name)) findings.push(err(file, `the donation form posts an unknown field: ${name}`));
    const typed = new Map(attrs);
    typed.set('type', type);
    named.set(name, [...(named.get(name) ?? []), typed]);
  }
  if (submits !== 1) findings.push(err(file, `the donation form needs exactly one submit button, found ${submits}`));
  const locales = named.get('locale') ?? [];
  const holder = locales[0];
  if (locales.length !== 1 || holder?.get('type') !== 'hidden' || (locale === undefined ? !/^(?:pt-br|en-us)$/.test(holder.get('value') ?? '') : holder.get('value') !== locale)) {
    findings.push(err(file, 'the donation form needs one hidden locale field holding the page locale'));
  }
  const names = named.get('display_name') ?? [];
  if (names.length !== 1 || names[0]?.get('type') !== 'text' || names[0]?.get('maxlength') !== '20') {
    findings.push(err(file, 'the donation form needs one display_name text field with maxlength="20"'));
  }
  const amounts = named.get('amount') ?? [];
  const amount = amounts[0];
  if (amounts.length !== 1 || amount?.get('type') !== 'text' || amount.get('maxlength') !== '14' || !amount.has('required') || (amount.get('inputmode') ?? '').toLowerCase() !== 'decimal') {
    findings.push(err(file, 'the donation form needs one amount text field: inputmode="decimal", required, maxlength="14"'));
  }
  if (amount?.has('pattern') === true) findings.push(err(file, 'the amount field has no pattern: the service is the only parser (donations contract 6.15)'));
  if (inside.some((item) => item.attrs.has('data-amount-presets') && !item.attrs.has('hidden'))) findings.push(err(file, 'the preset buttons container stays hidden until the script runs'));
  if (phase3) findings.push(...pathAFindings(named, inside, file, shape));
  return { shape, findings };
}

/** One control, alone under its name, of the given type and value (`value` undefined: any value). */
const single = (named: ReadonlyMap<string, Map<string, string>[]>, name: string, type: string, value?: string): Map<string, string> | undefined => {
  const all = named.get(name) ?? [];
  const only = all[0];
  return all.length === 1 && only?.get('type') === type && (value === undefined || only.get('value') === value) ? only : undefined;
};

/** The path A fields beyond the phase 2 ones (contract phase 3, section 0 "Form and routing", C10, C11; Design P3 1.4 and 2). */
function pathAFindings(named: ReadonlyMap<string, Map<string, string>[]>, inside: readonly Item[], file: string, shape: FormShape): Finding[] {
  const findings: Finding[] = [];
  const offered: readonly string[] = shape === 'path-c' ? PATH_C_METHODS : PATH_A_METHODS;
  const methods = named.get('method') ?? [];
  const values = methods.map((attrs) => attrs.get('value') ?? '');
  const sameSet = values.length === offered.length && offered.every((method) => values.includes(method));
  if (!sameSet || methods.some((attrs) => attrs.get('type') !== 'radio' || !attrs.has('required'))) {
    findings.push(err(file, `the path A form needs one required method radio per method, each once: ${offered.join(', ')}`));
  }
  if (methods.some((attrs) => attrs.has('checked'))) findings.push(err(file, 'no method radio is pre-checked: the donor chooses (Design P3 1.4)'));
  if (single(named, 'kind', 'hidden', PATH_A_FIXED.kind) === undefined) findings.push(err(file, `the path A form needs one hidden kind field holding ${PATH_A_FIXED.kind}`));
  if (single(named, 'currency', 'hidden', PATH_A_FIXED.currency) === undefined) findings.push(err(file, `the path A form needs one hidden currency field holding ${PATH_A_FIXED.currency}`));
  const email = single(named, 'email', 'email');
  if (email === undefined || !email.has('required') || email.get('maxlength') !== String(EMAIL_MAXLENGTH)) {
    findings.push(err(file, `the path A form needs one required email field: type="email", maxlength="${EMAIL_MAXLENGTH}"`));
  }
  const consent = single(named, 'consent', 'checkbox', CONSENT_VALUE);
  if (consent === undefined || !consent.has('required')) findings.push(err(file, `the path A form needs one required consent checkbox of value "${CONSENT_VALUE}" (C11)`));
  if ((named.get('consent') ?? []).some((attrs) => attrs.has('checked'))) findings.push(err(file, 'the consent checkbox is never pre-ticked (C11)'));
  // A disabled control is left out of the post without a word: a disabled method drops that choice (R-4), a disabled hidden value or
  // consent turns every submission into a refusal (Ensaio S1).
  for (const [name, all] of named) {
    if (PATH_A_FIELDS.has(name) && all.some((attrs) => attrs.has('disabled'))) findings.push(err(file, `no path A control is disabled: ${name}`));
  }
  findings.push(...consentLinkFindings(inside, named.get('locale')?.[0]?.get('value'), file));
  return findings;
}

/**
 * The consent label names our Terms of Use and our Privacy Policy (C11, D-121): the label that wraps the consent box holds one link
 * to the locale's Terms page and one to its Privacy page, each opening in a new tab with `rel` holding `noopener`, so the typed form
 * is not lost (Design P3 2). The service records the versions of those texts as what the donor agreed to (Ensaio, P3-SITE-A-QA Minor 1).
 */
function consentLinkFindings(inside: readonly Item[], locale: string | undefined, file: string): Finding[] {
  const consent = inside.find((item) => item.name === 'input' && item.attrs.get('name') === 'consent');
  if (consent === undefined) return [];
  if (locale === undefined || !isLocale(locale)) return [err(file, 'the consent links need the form locale to name the locale Terms and Privacy pages')];
  const labels = inside.filter((item) => item.name === 'label' && insideOf(item.element).has(consent.element));
  const label = labels[0];
  if (labels.length !== 1 || label === undefined) return [err(file, 'the consent checkbox sits inside exactly one label')];
  const within = insideOf(label.element);
  const links = inside.filter((item) => item.name === 'a' && within.has(item.element));
  const findings: Finding[] = [];
  for (const key of ['terms', 'privacy'] as const) {
    const href = routePath(locale, key);
    const matching = links.filter((link) => link.attrs.get('href') === href);
    const link = matching[0];
    const newTab = link !== undefined && link.attrs.get('target') === '_blank' && (link.attrs.get('rel') ?? '').toLowerCase().split(/\s+/).includes('noopener');
    if (matching.length !== 1 || !newTab) {
      findings.push(err(file, `the consent label links ${href} once, with target="_blank" and rel="noopener" (C11, D-121)`));
    }
  }
  return findings;
}

type State = 'not-open' | 'open' | 'invalid';

/** One reading of a page: its donations findings and the state of its one block. */
function inspect(reading: Reading, file: string, locale: string | undefined): { state: State; shape?: FormShape; findings: Finding[] } {
  const { items } = reading;
  const findings: Finding[] = [...new Set(reading.parseErrors)].map((code) => err(file, `the form page is not clean HTML: parse error ${code}`));
  // A `select` posts a value the guard does not model, and the page has no use for one: refused anywhere on the page (Sentinela S8).
  if (items.some((item) => item.name === 'select')) findings.push(err(file, 'the form page has no select element'));
  // The panel and its scripts belong to the pages that show the ledger, never to the page that takes input (site-data 10.1).
  const ledger = items.some((item) => item.attrs.has('data-donations-panel') || (item.name === 'script' && /Donations(?!Open)[^/]*\.js$/i.test(item.attrs.get('src') ?? '')));
  if (ledger) findings.push(err(file, 'the form page carries no transparency panel or panel script'));
  const marked = items.filter((item) => item.attrs.has('data-donations'));
  for (const item of marked) {
    if (!DONATIONS_STATES.includes(item.attrs.get('data-donations') ?? '')) findings.push(err(file, 'data-donations is "not-open", "open" or "soon"'));
  }
  const blocks = marked.filter((item) => ['not-open', 'open'].includes(item.attrs.get('data-donations') ?? ''));
  for (const item of items) {
    if (item.attrs.has('form')) findings.push(err(file, `the form page has no form attribute:<${item.name} form="${item.attrs.get('form')}">`));
    for (const override of FORM_OVERRIDES) if (item.attrs.has(override)) findings.push(err(file, `no element may override the form action, method, target or encoding: ${override}`));
  }
  const block = blocks[0];
  if (blocks.length !== 1 || block === undefined) {
    findings.push(err(file, `expected exactly one data-donations block ("not-open" or "open"), found ${blocks.length}`));
    return { state: 'invalid', findings };
  }
  const within = insideOf(block.element);
  const inside = items.filter((item) => within.has(item.element));
  for (const item of items) {
    if (item === block || within.has(item.element)) continue;
    if (CONTROLS.has(item.name) && item.attrs.has('name')) findings.push(err(file, `a named control outside the donations block: <${item.name} name="${item.attrs.get('name')}">`));
    if (item.name === 'form') findings.push(err(file, 'the form page carries no form outside the open block'));
  }
  if (block.attrs.get('data-donations') === 'not-open') {
    if (inside.length > 0) findings.push(err(file, 'the data-donations="not-open" block must be plain text: no link, form, button or other markup'));
    for (const item of items) {
      if (item.name === 'form') findings.push(err(file, 'a page with donations not open carries no form'));
      if (item.attrs.has('data-donations-panel')) findings.push(err(file, 'a page with donations not open carries no transparency panel marker'));
      if (item.name === 'script' && DONATIONS_SCRIPT.test(item.attrs.get('src') ?? '')) findings.push(err(file, `a page with donations not open loads no Donations script: ${item.attrs.get('src')}`));
    }
    return { state: 'not-open', findings };
  }
  const open = openBlockFindings(inside, file, locale);
  findings.push(...open.findings);
  return { state: 'open', shape: open.shape, findings };
}

/**
 * What the form page says about donations: exactly one block, either `not-open` (plain text, no markup) or `open` (the
 * form above). Whole-page rules, in both states and in both readings of the page: no `form` attribute, no form override
 * attribute (`formaction`, `formmethod`, `formtarget`, `formenctype`, `formnovalidate`) on any element, no named control
 * outside the block, no form outside it, and no parse error. Not open: no form, no panel marker and no Donations script at all.
 * Returns the state it found and, when open, the form's shape, so the build and the live monitor can each compare them with what
 * they expect. `locale` is the page locale when the caller knows it.
 */
export function donationsBlock(html: string, file: string, locale?: string): { state: State; shape?: FormShape; findings: Finding[] } {
  const results = readings(html).map((reading) => inspect(reading, file, locale));
  const seen = new Set<string>();
  const findings = results.flatMap((result) => result.findings).filter((finding) => !seen.has(finding.message) && seen.add(finding.message));
  const states = new Set(results.map((result) => result.state));
  const shapes = new Set(results.map((result) => result.shape));
  if (states.size !== 1 || shapes.size !== 1) return { state: 'invalid', findings: [...findings, err(file, 'the two readings of the page disagree about its donations block')] };
  const state = results[0]?.state ?? 'invalid';
  const shape = results[0]?.shape;
  return state === 'open' && shape !== undefined ? { state, shape, findings } : { state, findings };
}

/** The not-open sentence, as the page wrote it, or `undefined` when there is not exactly one plain-text block. */
export function notOpenText(html: string): string | undefined {
  const items = readings(html)[0]?.items ?? [];
  const blocks = items.filter((item) => item.attrs.get('data-donations') === 'not-open');
  const block = blocks[0];
  return blocks.length !== 1 || block === undefined || insideOf(block.element).size > 0 ? undefined : textOf(block.element).trim();
}

/** The money pages send no Referer (donations contract section 2): the return from a payment carries identifiers in its address. Both readings. */
export function noReferrerMeta(html: string, file: string): Finding[] {
  const wrong = readings(html).some(({ items }) => {
    const metas = items.filter((item) => item.name === 'meta' && (item.attrs.get('name') ?? '').toLowerCase() === 'referrer');
    return !(metas.length === 1 && (metas[0]?.attrs.get('content') ?? '').toLowerCase() === 'no-referrer');
  });
  return wrong ? [err(file, 'the page needs exactly one <meta name="referrer" content="no-referrer">')] : [];
}

/**
 * The page declares its encoding first: `<meta charset="utf-8">` is the first element of `head`, so a browser that is not told the
 * encoding by the server still reads the page as UTF-8 (the server also sends it, nginx `charset`). Without either, a browser may
 * guess another encoding and read markup differently from the way these checks do. Both readings.
 *
 * Symmetric on purpose: the meta and the `Content-Type` charset header (`htmlCharsetProblem`, scripts/http-test.ts) are each required
 * on their own, and a finding in either reading counts. Neither is relaxed because the other is present.
 */
export function charsetFirst(html: string, file: string): Finding[] {
  const wrong = readings(html).some(({ items }) => {
    const head = items.find((item) => item.name === 'head');
    const first = head?.element.childNodes.find(isElement);
    return !(first !== undefined && first.tagName === 'meta' && (attrsOf(first).get('charset') ?? '').toLowerCase() === 'utf-8');
  });
  return wrong ? [err(file, 'the first element of <head> must be <meta charset="utf-8">')] : [];
}

/** The state the site data asks for (`support.donations.status`) and what the built page must then carry. */
export interface SupportExpectation {
  status: 'not-open' | 'open';
  /** `support.donations.notOpen`, the one sentence of the not-open block. */
  notOpenMessage: string;
  /** The page locale (`pt-br` or `en-us`): the form's hidden `locale` field must equal it. */
  locale?: string;
  /** When open: the form the site data asks for (`donations.openPhases`). Absent: either shape is accepted. */
  shape?: FormShape;
}

/**
 * The form page carries exactly one donations block, in the state the site data asks for (site-data 10 and 10.1, D-28,
 * donations contract section 2). Not open: the required sentence as plain text and nothing else. Open: the form, the "soon"
 * notice absent. Either way: no return note (they live where the service sends the payer back), the encoding meta first,
 * the no-referrer meta, and no analytics beacon (the strict baseline of the money pages).
 */
export function formPage(html: string, file: string, expectation: string | SupportExpectation): Finding[] {
  const wanted: SupportExpectation = typeof expectation === 'string' ? { status: 'not-open', notOpenMessage: expectation } : expectation;
  const found = donationsBlock(html, file, wanted.locale);
  const findings = [...found.findings];
  if (found.state !== 'invalid' && found.state !== wanted.status) findings.push(err(file, `the site data says donations are ${wanted.status}, the page carries the ${found.state} block`));
  if (found.state === 'open' && wanted.status === 'open' && wanted.shape !== undefined && found.shape !== wanted.shape) {
    findings.push(err(file, `the site data asks for the ${wanted.shape} form, the page carries the ${found.shape ?? 'unknown'} form`));
  }
  if (found.state === 'not-open' && wanted.status === 'not-open') {
    const text = notOpenText(html);
    if (text !== undefined && text !== wanted.notOpenMessage) findings.push(err(file, 'the data-donations="not-open" block does not carry support.donations.notOpen'));
  }
  const items = readings(html)[0]?.items ?? [];
  if (found.state === 'open' && items.some((item) => item.attrs.get('data-donations') === 'soon')) findings.push(err(file, 'the "soon" notice must go when donations are open'));
  if (hasReturnNote(items)) findings.push(err(file, 'the return notes belong to the contribute and support pages'));
  findings.push(...strictHead(html, file));
  return findings;
}

const hasReturnNote = (items: readonly Item[]): boolean => items.some((item) => PATH_A_NOTES.some((note) => item.attrs.get('id') === note));

/** Each note once, with the class that shows it only as the fragment target: without it every visitor reads it (Ensaio S2). */
function returnNoteFindings(items: readonly Item[], file: string, notes: readonly string[], page: string): Finding[] {
  return notes.flatMap((note) => {
    const matching = items.filter((item) => item.attrs.get('id') === note);
    const shown = matching.length === 1 && (matching[0]?.attrs.get('class') ?? '').split(/\s+/).includes('thanks-note');
    return shown ? [] : [err(file, `the ${page} page needs one #${note} return note with the thanks-note class`)];
  });
}

/**
 * Contribute (site-data 10.1): it explains and links to the form page, and takes nothing from the visitor. No donations
 * block in either state. Open: one read-only panel, the link to the form page, and the return notes of the shape the site
 * data asks for, because the service sends the payer back here. Not open: the not-open sentence, and no link to the form,
 * panel or note.
 */
export function contributePage(html: string, file: string, wanted: SupportExpectation & { locale: Locale }): Finding[] {
  const open = wanted.status === 'open';
  const findings = [...donationsBlockElsewhere(html, file, open), ...formless(html, file), ...strictHead(html, file)];
  const items = readings(html)[0]?.items ?? [];
  const formPath = routePath(wanted.locale, 'contribute-form');
  const links = items.filter((item) => item.name === 'a' && item.attrs.get('href') === formPath);
  const says = items.some((item) => item.name === 'p' && textOf(item.element).trim() === wanted.notOpenMessage);
  if (says === open) findings.push(err(file, open ? 'an open contribute page does not say donations are not open' : 'the contribute page needs the support.donations.notOpen sentence'));
  if (!open) {
    if (links.length > 0) findings.push(err(file, 'a contribute page with donations not open does not link to the form page'));
    if (hasReturnNote(items)) findings.push(err(file, 'a contribute page with donations not open carries no return note'));
    return findings;
  }
  // The retry link inside a note shows only to a returning payer, so it does not count as the way to the form.
  const inNotes = new Set(items.filter((item) => PATH_A_NOTES.some((note) => item.attrs.get('id') === note)).flatMap((item) => [...insideOf(item.element)]));
  if (!links.some((link) => !inNotes.has(link.element))) findings.push(err(file, `an open contribute page links to ${formPath}`));
  if (items.filter((item) => item.attrs.has('data-donations-panel')).length !== 1) findings.push(err(file, 'an open contribute page carries exactly one transparency panel'));
  const notes = wanted.shape === 'phase2' ? PATH_A_NOTES.slice(0, 1) : PATH_A_NOTES;
  findings.push(...returnNoteFindings(items, file, notes, 'contribute'));
  return findings;
}

/** What every money page declares, with or without a form: the encoding first, no Referer, no analytics beacon. */
function strictHead(html: string, file: string): Finding[] {
  const findings = [...noReferrerMeta(html, file), ...charsetFirst(html, file)];
  if (/cloudflareinsights|data-cf-beacon/i.test(html)) findings.push(err(file, 'the money pages carry no analytics beacon (site-data section 10)'));
  return findings;
}

/** A page that takes nothing from the visitor: clean HTML, no form, no select and no named control, in both readings. */
export function formless(html: string, file: string): Finding[] {
  const messages = readings(html).flatMap(({ items, parseErrors }) => [
    ...parseErrors.map((code) => `the page is not clean HTML: parse error ${code}`),
    ...items.filter((item) => item.name === 'form' || item.name === 'select').map((item) => `this page carries no <${item.name}>`),
    ...items.filter((item) => CONTROLS.has(item.name) && item.attrs.has('name')).map((item) => `this page carries no named control: <${item.name} name="${item.attrs.get('name')}">`),
  ]);
  return [...new Set(messages)].map((message) => err(file, message));
}

/**
 * The support page (site-data 10.1): no form, no donations block, panel or script. While donations are open it keeps the
 * three return notes, because the service still sends payers back here; each shows only as the fragment target.
 */
export function supportOnlyPage(html: string, file: string, open: boolean): Finding[] {
  const findings = [...donationsBlockElsewhere(html, file), ...formless(html, file), ...strictHead(html, file)];
  if (!open) return findings;
  findings.push(...returnNoteFindings(readings(html)[0]?.items ?? [], file, PATH_A_NOTES, 'support'));
  return findings;
}

/** Transparency and Planning (site-data 10.1): no form; once donations are open, one read-only panel, and none before. */
export function ledgerPage(html: string, file: string, open: boolean): Finding[] {
  const findings = [...donationsBlockElsewhere(html, file, open), ...formless(html, file), ...strictHead(html, file)];
  const items = readings(html)[0]?.items ?? [];
  if (open && items.filter((item) => item.attrs.has('data-donations-panel')).length !== 1) {
    findings.push(err(file, 'an open ledger page carries exactly one transparency panel'));
  }
  if (hasReturnNote(items)) findings.push(err(file, 'the return notes belong to the contribute and support pages'));
  return findings;
}

/**
 * The Terms and Privacy version path A is built for: exactly the one the service records. Contract phase 3 v1.9 section 0
 * (C10, C11): phase (a) opened after Privacy and Terms 3.0, and the service stores the fixed server constant
 * `consent_versions`. Any other legal version fails the build until this constant and the service's change together, so the
 * consent never names a text the record does not (Sentinela M1, P3-SITE-A-SEC). Legal 3.2 (the daily balance check): the
 * consent and the service's `CONSENT_VERSIONS` move to `terms-3.2;privacy-3.2`, with checkout off between the releases and the
 * daily check turned on only after both (site-data 1.7).
 */
export const PATH_A_LEGAL_VERSION = '3.2';
/** Phase (c) opens only with Terms and Privacy 3.3 (site-data 1.7; 3.2 before Legal rev 14); the service's constant moves with it. */
export const PATH_C_LEGAL_VERSION = '3.3';

/**
 * `donations.status` and `donations.openPhases` of the site data, and the gates in front of them. `open` waits for the legal
 * texts (`PENDING.legalPages`, a proxy; the text that covers donations is a human gate at P2-12). Path A (`openPhases: [a]`) needs
 * `open` and every Terms and Privacy file at exactly `PATH_A_LEGAL_VERSION` (`legalVersions`, the four front matter versions):
 * the consent names those texts (D-121) and the service stores their versions. `[a, c]` is the same rule at
 * `PATH_C_LEGAL_VERSION`; `c` alone is refused. Returns the status and the form shape when they are
 * valid, so the build can tell the page checks what to expect.
 */
export function supportStatus(
  data: unknown,
  legalPending: boolean,
  legalVersions: readonly (string | undefined)[] = [],
): { status: 'not-open' | 'open' | undefined; shape?: FormShape; findings: Finding[] } {
  const file = 'src/data/support.yaml';
  const donations = typeof data === 'object' && data !== null ? (data as { donations?: unknown }).donations : undefined;
  const fields = typeof donations === 'object' && donations !== null ? (donations as { status?: unknown; openPhases?: unknown }) : {};
  const { status, openPhases } = fields;
  if (status !== 'not-open' && status !== 'open') return { status: undefined, findings: [err(file, 'donations.status must be "not-open" or "open"')] };
  const findings = status === 'open' && legalPending ? [err(file, 'donations.status "open" waits for the new Privacy and Terms (PENDING.legalPages is not false)')] : [];
  const phases = openPhases === undefined ? [] : openPhases;
  const listed = Array.isArray(phases) ? [...phases].sort().join(',') : undefined;
  if (listed !== '' && listed !== 'a' && listed !== 'a,c') {
    return { status, findings: [...findings, err(file, 'donations.openPhases is absent, [], [a] or [a, c] (phases b and d are not built on the site yet)')] };
  }
  const shape: FormShape = listed === 'a,c' ? 'path-c' : listed === 'a' ? 'path-a' : 'phase2';
  const label = shape === 'path-c' ? '[a, c]' : '[a]';
  const version = shape === 'path-c' ? PATH_C_LEGAL_VERSION : PATH_A_LEGAL_VERSION;
  if (shape !== 'phase2' && status !== 'open') findings.push(err(file, `donations.openPhases ${label} needs donations.status "open"`));
  const legalMatch = legalVersions.length > 0 && legalVersions.every((found) => found === version);
  if (shape !== 'phase2' && !legalMatch) {
    findings.push(err(file, `donations.openPhases ${label} needs Terms and Privacy at exactly ${version} in both locales, the version the service records (contract phase 3, C10, C11)`));
  }
  return status === 'open' ? { status, shape, findings } : { status, findings };
}

/** `/donations/` is reserved for the donations service (routing-locale, reserved paths): no built file may sit under it. */
export function reservedDonationsPath(files: readonly string[]): Finding[] {
  return files.filter((file) => /^donations(?:\/|$)/.test(file)).map((file) => err(file, 'the path /donations/ is reserved for the donations service; the site builds nothing under it'));
}

/**
 * The donations block belongs to the form page only: no other page carries a `data-donations` marker, the panel, or a
 * Donations script. `allowPanel` is for the pages that show the ledger (Contribute, Transparency, Planning): they may
 * carry the read-only panel and its script, and still no donations block, no form and no form script.
 */
export function donationsBlockElsewhere(html: string, file: string, allowPanel = false): Finding[] {
  // Raw text, not a tree: nothing to hide behind a quote or a comment. `data-donations` (and the panel marker) and a `Donations*.js`
  // script name are not words any other page has a reason to contain.
  const findings: Finding[] = [];
  const marker = allowPanel ? /data-donations(?!-panel(?![\w-]))/i : /data-donations/i;
  const script = allowPanel ? /DonationsOpen[^"'\s<>/\\]*\.js/i : /Donations[^"'\s<>/\\]*\.js/i;
  if (marker.test(html)) findings.push(err(file, 'data-donations belongs to the form page only'));
  if (script.test(html)) findings.push(err(file, 'this Donations script does not belong to this page'));
  if (allowPanel && /<form[\s/>]/i.test(html)) findings.push(err(file, 'a page with the read-only panel carries no form'));
  return findings;
}
