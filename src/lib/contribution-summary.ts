// The summary line of the path A form (Design P3 1.4, phase 3 a), as a pure rule so it runs under `node --test`. It is built
// from a fixed template and the amount exactly as the donor typed it: the page never converts or checks an amount (the service
// is the only parser, donations contract 6.15), so the line repeats the typed text after "R$" and never a figure of its own.
// It never holds the e-mail.

export interface SummaryInput {
  /** `donations.pathA.summary`, with `{amount}` and `{method}` still in it. */
  template: string;
  /** The amount field's value, as typed. */
  amount: string;
  /** The checked method's phrase (`donations.pathA.summary.<method>`), or undefined when none is checked. */
  methodPhrase: string | undefined;
  emailTyped: boolean;
  consentTicked: boolean;
}

/** The sentence, or `''` while any required field is still empty (Design P3 1.4: shown only when every one has a value). */
export function summaryText({ template, amount, methodPhrase, emailTyped, consentTicked }: SummaryInput): string {
  const typed = amount.trim();
  if (typed === '' || methodPhrase === undefined || methodPhrase === '' || !emailTyped || !consentTicked) return '';
  if (!template.includes('{amount}') || !template.includes('{method}')) return '';
  // One pass, so text the donor typed is never read as a placeholder.
  return template.replace(/\{(amount|method)\}/g, (_placeholder, name: string) => (name === 'amount' ? typed : methodPhrase));
}
