// Progressive enhancement of the donation form (src/components/DonationsOpen.astro): without this script the donor types the
// amount in reais and the browser's own validation runs. With it, the preset buttons appear and the one amount field places the
// decimal sign by itself (Design Site IA 17; src/lib/amount-mask.ts). Nothing is checked or sent from here: the browser submits
// the form itself, same origin, with exactly what the field shows, and the service validates every field.
//
// Path A (phase 3 a, Design P3 1.4 and 2) adds two things, both only when their elements exist:
// - the consent error: when the browser finds the consent box unticked on submit, the page shows its own error line (icon and
//   words) instead of the browser bubble, and moves focus to the box when it is the first field to fix. The box is never ticked
//   by script;
// - the summary line above the submit button (`aria-live="polite"`), built from fixed texts and the typed amount as typed. It
//   never shows the e-mail, and it shows only once every required field has a value.
import { isReaisInput, maskTyped, readReais } from '../lib/amount-mask.ts';
import type { DecimalSign } from '../lib/amount-mask.ts';
import { summaryText } from '../lib/contribution-summary.ts';

// Typed digits are cents; pasted, dropped, autofilled, restored and preset values are reais (Design Site IA 17.1).
function maskAmount(input: HTMLInputElement, decimal: DecimalSign): void {
  const caretToEnd = (): void => {
    if (input.selectionStart === input.selectionEnd) input.setSelectionRange(input.value.length, input.value.length);
  };
  const place = (value: string): void => {
    if (input.value !== value) input.value = value;
    // Only while focused: moving the selection of another field takes focus to it on some phones.
    if (document.activeElement === input) input.setSelectionRange(value.length, value.length);
  };
  // For a value this script sets: the summary line listens for `input`.
  const replace = (value: string): void => {
    place(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  input.addEventListener('input', (event) => {
    if (event instanceof InputEvent && event.isComposing) return;
    // The browser's own typing and deleting arrive as InputEvent. Autofill and a value set by a script do not, and are reais,
    // as is a text inserted from elsewhere with no `paste` event of ours (a phone keyboard's clipboard).
    const typed = event instanceof InputEvent && !isReaisInput(event.inputType);
    place(typed ? maskTyped(input.value, decimal) : readReais(input.value, decimal));
  });
  input.addEventListener('compositionend', () => replace(maskTyped(input.value, decimal)));
  // Taken over before the browser inserts it, so `maxlength` never cuts a pasted text into another amount.
  const insertReais = (event: Event, data: DataTransfer | null): void => {
    const text = data?.getData('text') ?? '';
    if (text === '') return;
    event.preventDefault();
    replace(readReais(text, decimal));
  };
  input.addEventListener('paste', (event) => insertReais(event, event.clipboardData));
  input.addEventListener('drop', (event) => insertReais(event, event.dataTransfer));
  // The caret stays at the end for what changes the value; the arrow keys stay free for reading it.
  input.addEventListener('click', caretToEnd);
  input.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Backspace' || event.key.length === 1) caretToEnd();
    else if (event.key === 'Delete' && input.selectionStart === input.selectionEnd) {
      event.preventDefault();
      replace(maskTyped(input.value.replace(/[^0-9]/g, '').slice(0, -1), decimal));
    }
  });
  const restore = (): void => replace(readReais(input.value, decimal));
  window.addEventListener('pageshow', restore);
  restore();
  input.inputMode = 'numeric';
  const format = input.form?.querySelector<HTMLElement>('[data-amount-format]');
  if (format?.dataset.mask) format.textContent = format.dataset.mask;
}

// One form, or with monthly open three (site-data 10.2): each is enhanced on its own, its fields found by name inside it.
function enhance(form: HTMLFormElement): void {
  const field = form.querySelector<HTMLInputElement>('input[name="amount"]');
  const presets = form.querySelector<HTMLElement>('[data-amount-presets]');

  const decimal = field?.dataset.maskDecimal;
  if (field !== null && (decimal === ',' || decimal === '.')) maskAmount(field, decimal);

  if (field !== null && presets !== null) {
    presets.hidden = false;
    presets.addEventListener('click', (event) => {
      const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-amount]');
      if (button === null || button === undefined) return;
      field.value = button.dataset.amount ?? '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.focus();
    });
    // Firefox draws the bubble of a refused empty amount over the presets, and a click on it never reaches the page. Only
    // losing the focus closes it: done as the mouse moves over the field or the presets, and the focus is put back. Typing or
    // leaving the field closes it too, so there is nothing left to do. A finger is left alone: its tap on the bubble misses
    // anyway, and scrolling over the presets would close the phone keyboard.
    let refused = false;
    field.addEventListener('invalid', () => {
      refused = true;
    });
    for (const closed of ['input', 'blur']) {
      field.addEventListener(closed, () => {
        refused = false;
      });
    }
    const closeBubble = (event: PointerEvent): void => {
      if (event.pointerType === 'touch' || !refused) return;
      refused = false;
      if (document.activeElement !== field) return;
      field.blur();
      field.focus({ preventScroll: true });
    };
    field.addEventListener('pointermove', closeBubble);
    presets.addEventListener('pointermove', closeBubble);
  }

  const consent = form.querySelector<HTMLInputElement>('input[name="consent"]');
  const consentError = form.querySelector<HTMLElement>('[id^="consent-error"]');

  if (consent !== null && consentError !== null) {
    const showError = (visible: boolean): void => {
      consentError.hidden = !visible;
      // Described by the error only while it shows: a hidden element named by aria-describedby is still read out.
      if (visible) consent.setAttribute('aria-describedby', consentError.id);
      else consent.removeAttribute('aria-describedby');
    };
    consent.addEventListener('invalid', (event) => {
      event.preventDefault();
      showError(true);
      if (form.querySelector(':invalid') === consent) consent.focus();
    });
    consent.addEventListener('change', () => {
      if (consent.checked) showError(false);
    });
  }

  const summary = form.querySelector<HTMLElement>('[data-summary]');
  const email = form.querySelector<HTMLInputElement>('input[name="email"]');
  const cycles = form.querySelector<HTMLInputElement>('input[name="cycles"]');

  if (summary !== null && field !== null && email !== null && consent !== null) {
    const update = (): void => {
      const method = form.querySelector<HTMLInputElement>('input[name="method"]:checked');
      const next = summaryText({
        template: summary.dataset.template ?? '',
        amount: field.value,
        methodPhrase: method?.dataset.summaryMethod,
        emailTyped: email.value.trim() !== '',
        consentTicked: consent.checked,
        ...(cycles === null ? {} : { cycles: cycles.value }),
      });
      // Written only when it changes: rewriting the same text in an aria-live region can repeat the announcement (Ensaio S3).
      if (summary.textContent !== next) summary.textContent = next;
    };
    form.addEventListener('input', update);
    form.addEventListener('change', update);
  }
}

for (const form of document.querySelectorAll<HTMLFormElement>('[data-donations="open"] form')) enhance(form);
