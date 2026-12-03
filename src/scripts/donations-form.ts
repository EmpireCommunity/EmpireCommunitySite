// Progressive enhancement of the donation form (src/components/DonationsOpen.astro): without this script the donor types the
// amount in reais and the browser's own validation runs. With it, the preset buttons appear and write plain digits into the one
// amount field. Nothing is converted, checked or sent from here: the browser submits the form itself, same origin, and the
// service validates every field.
//
// Path A (phase 3 a, Design P3 1.4 and 2) adds two things, both only when their elements exist:
// - the consent error: when the browser finds the consent box unticked on submit, the page shows its own error line (icon and
//   words) instead of the browser bubble, and moves focus to the box when it is the first field to fix. The box is never ticked
//   by script;
// - the summary line above the submit button (`aria-live="polite"`), built from fixed texts and the typed amount as typed. It
//   never shows the e-mail, and it shows only once every required field has a value.
import { summaryText } from '../lib/contribution-summary.ts';

const form = document.querySelector<HTMLFormElement>('#donation-form');
const field = form?.querySelector<HTMLInputElement>('#amount') ?? null;
const presets = form?.querySelector<HTMLElement>('[data-amount-presets]') ?? null;

if (field !== null && presets !== null) {
  presets.hidden = false;
  presets.addEventListener('click', (event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-amount]');
    if (button === null || button === undefined) return;
    field.value = button.dataset.amount ?? '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
  });
}

const consent = form?.querySelector<HTMLInputElement>('#consent') ?? null;
const consentError = form?.querySelector<HTMLElement>('#consent-error') ?? null;

if (form !== null && consent !== null && consentError !== null) {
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

const summary = form?.querySelector<HTMLElement>('[data-summary]') ?? null;
const email = form?.querySelector<HTMLInputElement>('#email') ?? null;

if (form !== null && summary !== null && field !== null && email !== null && consent !== null) {
  const update = (): void => {
    const method = form.querySelector<HTMLInputElement>('input[name="method"]:checked');
    const next = summaryText({
      template: summary.dataset.template ?? '',
      amount: field.value,
      methodPhrase: method?.dataset.summaryMethod,
      emailTyped: email.value.trim() !== '',
      consentTicked: consent.checked,
    });
    // Written only when it changes: rewriting the same text in an aria-live region can repeat the announcement (Ensaio S3).
    if (summary.textContent !== next) summary.textContent = next;
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
}
