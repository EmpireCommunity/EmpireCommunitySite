// What the Support form shares with its checks (donations contract section 2, 6.15). The page never converts or validates an
// amount: the donor types reais in the one field `amount` and the service turns it into integer cents with its one money
// function (minimum, digits, the R$ 5,000 confirmation step). The presets below only fill that field when the page script runs.

/** The only address the donation form posts to: the donations service, on the same origin. */
export const CHECKOUT_PATH = '/donations/api/v1/checkout';

/** The preset buttons (D-70), in whole reais, written as plain digits into the amount field. */
export const PRESET_REAIS = [10, 25, 50, 100] as const;

/**
 * Path A of phase 3 (donations contract phase 3, sections 0 and a): the payment methods the form offers, in this order, and the
 * fixed keys it posts. `routeDonation(method, currency, kind)` has no default, so the form posts exactly these values; the
 * server sets the box of a one-off (D-120), so the form posts no `box`.
 */
export const PATH_A_METHODS = ['pix', 'credit', 'debit'] as const;
export type PathAMethod = (typeof PATH_A_METHODS)[number];
export const PATH_A_FIXED = { kind: 'one_off', currency: 'BRL' } as const;
/** Phase 3 (c) adds the international card (Stripe, priced in BRL) to the same form; the fixed keys do not change. */
export const PATH_C_METHODS = [...PATH_A_METHODS, 'card_intl'] as const;
/** The consent value the server requires (C11): exactly `1`. */
export const CONSENT_VALUE = '1';
/** The e-mail field's length cap, the contract's 254 bytes (C10); the server is the only validator. */
export const EMAIL_MAXLENGTH = 254;
