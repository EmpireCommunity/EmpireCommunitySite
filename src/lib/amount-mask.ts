// The amount field's display mask (Design Site IA 17.1; site-data 1.5 section 10). It only arranges what the person typed: ASCII
// digits and one decimal sign with two digits after it, never a symbol or a thousands sign. The field's value is what is posted,
// and the donations service stays the only reader and the only refusal.

/** The locale's decimal sign: `,` in pt-BR, `.` in en-US. */
export type DecimalSign = ',' | '.';

/** `maxlength="14"` counts the decimal sign, so the field holds at most 13 digits. */
const MAX_DIGITS = 13;

/** Digits in cents as the field shows them. No digit but zeros, or more than the field holds, is an empty field. */
function show(centDigits: string, decimal: DecimalSign): string {
  const digits = centDigits.replace(/^0+/, '');
  if (digits === '' || digits.length > MAX_DIGITS) return '';
  const padded = digits.padStart(3, '0');
  return `${padded.slice(0, -2)}${decimal}${padded.slice(-2)}`;
}

/** Typing: only digits enter and the last two are the cents. Digits past the field's length are left out. */
export function maskTyped(text: string, decimal: DecimalSign): string {
  return show(text.replace(/[^0-9]/g, '').replace(/^0+/, '').slice(0, MAX_DIGITS), decimal);
}

/** `text` without its thousands signs: no sign at all, or groups of three set apart by `sign` only. null is neither. */
function ungroup(text: string, sign: string): string | null {
  if (!/[.,]/.test(text)) return text;
  const [first = '', ...groups] = text.split(sign);
  return /^[1-9][0-9]{0,2}$/.test(first) && groups.every((group) => /^[0-9]{3}$/.test(group)) ? first + groups.join('') : null;
}

/** From the first digit to the last one: what has to be one number. */
const WRITTEN = /[0-9](?:[\s\S]*[0-9])?/;

/** The one thing that may stand between digits besides `,` and `.`: a single space as the thousands sign, plain or non-breaking. */
const SPACE_GROUPED = /^[1-9][0-9]{0,2}(?:[ \xa0\u{202f}][0-9]{3})+(?:[.,][0-9]{1,2})?$/u;

/** An `inputType` whose text came from somewhere else, so it is reais. `insertFromComposition` ends a composed typing. */
export function isReaisInput(inputType: string): boolean {
  return inputType === 'insertReplacementText' || (inputType.startsWith('insertFrom') && inputType !== 'insertFromComposition');
}

/**
 * Paste, drop, autofill and a value restored on Back: the text is reais, never cents. It never gives an amount larger than the
 * one written; anything ambiguous, such as two numbers in a sentence, leaves the field empty.
 */
export function readReais(text: string, decimal: DecimalSign): string {
  const written = WRITTEN.exec(text)?.[0] ?? '';
  if (/[^0-9.,]/.test(written) && !SPACE_GROUPED.test(written)) return '';
  // The lookbehind starts the match only at the head of a run of signs, so a huge pasted run is read once.
  const kept = text.replace(/[^0-9.,]/g, '').replace(/(?<![.,])[.,]+$/, '');
  const at = Math.max(kept.lastIndexOf(','), kept.lastIndexOf('.'));
  if (at === -1) return kept === '' ? '' : show(`${kept}00`, decimal);
  const sign = kept.charAt(at);
  const after = kept.slice(at + 1);
  if (after.length <= 2) {
    const whole = ungroup(kept.slice(0, at), sign === ',' ? '.' : ',');
    return whole === null ? '' : show(`${whole}${after.padEnd(2, '0')}`, decimal);
  }
  // Three digits after the locale's thousands sign are a thousands group; every other longer tail is ambiguous.
  if (after.length === 3 && sign !== decimal) {
    const whole = ungroup(kept, sign);
    return whole === null ? '' : show(`${whole}00`, decimal);
  }
  return '';
}
