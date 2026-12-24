// Expected values from routing-locale section 6, shared by local HTTP tests and the public integrity monitor.
export const DEFAULT_CSP = "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; img-src 'self'; style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// The form page's form (`contribute/form`) posts to the donations service (`'self'`), which answers with a redirect to the one payment host of its
// allowlist; browsers apply `form-action` to that redirect, so the host is listed here and nowhere else (donations contract
// section 2, T-56 m1). The directive is an HTTP header, so no payment host is ever written in the page.
// Each later phase adds one `form-action` host, only while the site data opens it (routing-locale section 6, the table by open
// phase): phase (b), monthly, the Stripe hosted page; phase (c), in its own release, our payment origin on top. The opening release
// changes `nginx/nginx.conf` and `donations.openPhases` together; the HTTP test and the live monitor refuse one without the other.
const PHASE_A_FORM_HOSTS = ['https://www.mercadopago.com.br'] as const;
const PHASE_B_FORM_HOSTS = [...PHASE_A_FORM_HOSTS, 'https://checkout.stripe.com'] as const;
const PHASE_C_FORM_HOSTS = [...PHASE_B_FORM_HOSTS, 'https://pay.empirecommunity.org'] as const;
const supportCsp = (hosts: readonly string[]): string =>
  `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action ${["'self'", ...hosts].join(' ')}; frame-ancestors 'none'`;
// SUPPORT_CSP and its two phase variants are the policies of the page with the form, now `contribute/form`; `contribute` itself is strict.
export const SUPPORT_CSP = supportCsp(PHASE_A_FORM_HOSTS);
export const SUPPORT_CSP_PHASE_B = supportCsp(PHASE_B_FORM_HOSTS);
export const SUPPORT_CSP_PHASE_C = supportCsp(PHASE_C_FORM_HOSTS);
/** The policy the site data asks for on the page with the form. */
export const formPageCsp = (openPhases: readonly string[] = []): string =>
  openPhases.includes('c') ? SUPPORT_CSP_PHASE_C : openPhases.includes('b') ? SUPPORT_CSP_PHASE_B : SUPPORT_CSP;
// SITE-IA: the same strict policy with no form at all (form-action 'none'), for `support` (it still receives the gateway returns), `transparency` and `planning`.
export const STRICT_CSP = supportCsp([]).replace("form-action 'self';", "form-action 'none';");
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()';

/**
 * HTML carries its encoding in the header (routing-locale section 6; the guard of the strict pages reads UTF-8): `text/html; charset=utf-8`.
 * Only a 2xx answer is held to it: nginx does not run its charset filter on redirect or error answers (small bodies no browser renders as a page).
 * Returns the problem, or `undefined` when the answer is fine. The HTTP test applies it to every response it fetches.
 *
 * Both gates are strict on purpose: the header (this function, nginx `charset`) and the first-element `<meta charset>` of the page
 * (`charsetFirst`) each say UTF-8 on their own, and neither is relaxed because the other is there; a page missing either one fails.
 */
export function htmlCharsetProblem(response: { status: number; headers: { get(name: string): string | null } }): string | undefined {
  const contentType = response.headers.get('content-type') ?? '';
  if (response.status >= 300 || !/^text\/html/i.test(contentType)) return undefined;
  return /;\s*charset=utf-8\s*$/i.test(contentType) ? undefined : `HTML is served without charset=utf-8: ${contentType}`;
}

/**
 * HSTS: exactly one `max-age` directive with a positive value. The deploy contract requires the header without prescribing a
 * duration; zero disables it (RFC 6797 section 6.1.1), so a present header is not enough. Shared by the HTTP test and the
 * public integrity monitor, which must never disagree about it. Returns the problem, or `undefined` when the header is fine.
 */
export function hstsProblem(value: string | null): string | undefined {
  const maxAgeDirectives = (value ?? '').split(';')
    .map((directive) => directive.trim()).filter((directive) => /^max-age(?:\s*=|$)/i.test(directive));
  const maxAge = maxAgeDirectives.length === 1 ? /^max-age\s*=\s*(?:"(\d+)"|(\d+))$/i.exec(maxAgeDirectives[0]!) : null;
  return maxAge === null || !(Number(maxAge[1] ?? maxAge[2]) > 0) ? 'HSTS requires a positive max-age' : undefined;
}
