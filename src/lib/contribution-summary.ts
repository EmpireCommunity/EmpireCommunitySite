// The summary line of the path A form (Design P3 1.4, phase 3 a), as a pure rule so it runs under `node --test`. It is built
// from a fixed template and the amount exactly as the field shows it: the page never checks an amount (the service is the only
// parser, donations contract 6.15), so the line repeats the field's text after "R$" and never a figure of its own.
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
  /** The number of charges of a Project Fund contribution, as typed; only a template with `{cycles}` reads it. */
  cycles?: string | undefined;
}

/** 2 to 12, the values of the `cycles` field (`CYCLES` of donation-amount.ts). */
const CYCLES_TYPED = /^(?:[2-9]|1[0-2])$/;

/** The sentence, or `''` while any required field is still empty (Design P3 1.4: shown only when every one has a value). */
export function summaryText({ template, amount, methodPhrase, emailTyped, consentTicked, cycles = '' }: SummaryInput): string {
  const typed = amount.trim();
  if (typed === '' || methodPhrase === undefined || methodPhrase === '' || !emailTyped || !consentTicked) return '';
  if (!template.includes('{amount}') || !template.includes('{method}')) return '';
  // The monthly Project Fund line also names the charges: not before the field holds a whole number it accepts.
  if (template.includes('{cycles}') && !CYCLES_TYPED.test(cycles)) return '';
  // One pass, so text the donor typed is never read as a placeholder.
  const words: Record<string, string> = { amount: typed, method: methodPhrase, cycles };
  return template.replace(/\{(amount|method|cycles)\}/g, (placeholder, name: string) => words[name] ?? placeholder);
}
