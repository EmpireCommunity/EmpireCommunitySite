import assert from 'node:assert/strict';
import { test } from 'node:test';

// The form script with monthly open (site-data 10.2): three forms on one page, each with its own summary line and consent
// error. The stand-in page knows only the selectors the script uses inside a form, and no document-wide lookup but the one that
// finds the forms, so a script that reaches outside its form fails here.

class Field extends EventTarget {
  value = '';
  checked = false;
  hidden = true;
  textContent = '';
  focused = false;
  readonly id: string;
  readonly dataset: Record<string, string>;
  readonly attributes = new Map<string, string>();
  constructor(id = '', dataset: Record<string, string> = {}) {
    super();
    this.id = id;
    this.dataset = dataset;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  focus(): void {
    this.focused = true;
  }
}

class Form extends EventTarget {
  readonly amount = new Field();
  readonly email = new Field();
  readonly consent = new Field();
  readonly method = new Field('', { summaryMethod: 'by card' });
  readonly error: Field;
  readonly summary: Field;
  readonly cycles: Field | null;
  constructor(name: string, template: string, withCycles = false) {
    super();
    this.error = new Field(`consent-error-${name}`);
    this.summary = new Field('', { template });
    this.cycles = withCycles ? new Field() : null;
  }
  querySelector(selector: string): Field | null {
    const found: Record<string, Field | null> = {
      'input[name="amount"]': this.amount,
      'input[name="email"]': this.email,
      'input[name="consent"]': this.consent,
      'input[name="cycles"]': this.cycles,
      'input[name="method"]:checked': this.method.checked ? this.method : null,
      '[id^="consent-error"]': this.error,
      '[data-summary]': this.summary,
      '[data-amount-presets]': null,
      ':invalid': this.consent.checked ? null : this.consent,
    };
    assert.ok(selector in found, `unexpected selector ${selector}`);
    return found[selector] ?? null;
  }
  fill(amount: string): void {
    this.amount.value = amount;
    this.email.value = 'donor@example.org';
    this.consent.checked = true;
    this.method.checked = true;
    this.dispatchEvent(new Event('input'));
  }
}

const oneOff = new Form('one-off', 'once: {amount} {method}');
const project = new Form('project', 'project: {amount} {method} x{cycles}', true);
const cost = new Form('cost', 'cost: {amount} {method}');
const forms = [oneOff, project, cost];
Object.assign(globalThis, {
  document: {
    querySelectorAll: (selector: string) => (assert.equal(selector, '[data-donations="open"] form'), forms),
  },
});
await import('../src/scripts/donations-form.ts');

test('three forms: each summary line is written from its own form only', () => {
  if (project.cycles !== null) project.cycles.value = '3';
  project.fill('10,00');
  assert.deepEqual(forms.map((form) => form.summary.textContent), ['', 'project: 10,00 by card x3', '']);
  cost.fill('5,00');
  assert.deepEqual(forms.map((form) => form.summary.textContent), ['', 'project: 10,00 by card x3', 'cost: 5,00 by card']);
});

test('three forms: the consent error shows on the form it belongs to, and names that form own error line', () => {
  cost.consent.checked = false;
  const invalid = new Event('invalid', { cancelable: true });
  cost.consent.dispatchEvent(invalid);
  assert.equal(invalid.defaultPrevented, true);
  assert.deepEqual(forms.map((form) => form.error.hidden), [true, true, false]);
  assert.deepEqual(forms.map((form) => form.consent.attributes.get('aria-describedby')), [undefined, undefined, 'consent-error-cost']);
  assert.equal(cost.consent.focused, true);
  cost.consent.checked = true;
  cost.consent.dispatchEvent(new Event('change'));
  assert.deepEqual(forms.map((form) => form.error.hidden), [true, true, true]);
  assert.equal(cost.consent.attributes.has('aria-describedby'), false);
});
