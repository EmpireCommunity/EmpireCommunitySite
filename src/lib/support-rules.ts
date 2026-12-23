// Pure rules of the support module (docs/contracts/site-data.md section 10). Kept free of Astro imports so they run
// under `node --test`. Money is integer cents; nothing here stores or derives anything about donors or payments.
import type { Locale } from './routes.ts';
import type { PartStatus, SupportData } from '../schemas/support.ts';

const ACQUIRED: ReadonlySet<PartStatus> = new Set(['purchased', 'donated']);

export interface SupportTotals {
  securedCents: number;
  remainingCents: number;
  /** 0 to 1. */
  progress: number;
}

/** Secured value is the sum of quantity x unit price over parts already bought or donated, not money received. */
export function deriveTotals(parts: SupportData['parts'], targetCents: number): SupportTotals {
  const securedCents = parts
    .filter((part) => ACQUIRED.has(part.status))
    .reduce((sum, part) => sum + part.quantity * part.unitPriceCents, 0);
  return {
    securedCents,
    remainingCents: Math.max(0, targetCents - securedCents),
    progress: Math.min(1, securedCents / targetCents),
  };
}

/**
 * Stripe's customer portal login link, where a monthly contribution is cancelled (site-data 10.2). Only the live form of that one
 * address: no query, no fragment, and no `test_` link (the underscore is outside the allowed set).
 */
export const PORTAL_URL = /^https:\/\/billing\.stripe\.com\/p\/login\/[A-Za-z0-9]{1,100}$/;
export const PORTAL_URL_MESSAGE = 'donations.portalUrl is https://billing.stripe.com/p/login/ followed by 1 to 100 letters or digits, with no query or fragment and never a test link (site-data 10.2)';

/** The first Privacy Policy version that covers showing a supporter's name (Design Site IA 14.1, Legal 3.1). */
export const SUPPORTER_PRIVACY_VERSION = '3.1';

const atLeast = (version: string, floor: string): boolean => {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  const [floorMajor = 0, floorMinor = 0] = floor.split('.').map(Number);
  return major > floorMajor || (major === floorMajor && minor >= floorMinor);
};

/** No supporter name is built unless the Privacy Policy of every locale is at least that version; an unreadable one refuses too. */
export function assertSupportersAllowed(receivedParts: SupportData['receivedParts'], privacyVersions: readonly (string | undefined)[]): void {
  const named = (receivedParts ?? []).filter((part) => part.supporter !== undefined).map((part) => part.id);
  if (named.length === 0) return;
  const covered = privacyVersions.length > 0 && privacyVersions.every((version) => version !== undefined && atLeast(version, SUPPORTER_PRIVACY_VERSION));
  if (!covered) throw new Error(`support receivedParts ${named.join(', ')}: a supporter name needs Privacy ${SUPPORTER_PRIVACY_VERSION} or later in both locales`);
}

/** The `data-person-id` of a named received part: the page writes it and `check-dist` expects it (C-4). */
export const supporterMarker = (partId: string): string => `received-${partId}`;

/** `receivedOn` is never after the build day (site-data section 10), counted in the owner's time zone. */
export function assertReceivedByToday(receivedParts: SupportData['receivedParts'], now: Date): void {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const late = (receivedParts ?? []).filter((part) => part.receivedOn !== undefined && part.receivedOn > today).map((part) => part.id);
  if (late.length > 0) throw new Error(`support receivedParts ${late.join(', ')}: receivedOn is after the build day (${today})`);
}

/** BRL as `Intl.NumberFormat` writes it per locale ("R$ 3.000" in pt-BR, "R$3,000" in en-US); cents appear only when the value has them. */
export function formatBrl(cents: number, locale: Locale): string {
  const digits = cents % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(locale === 'pt-br' ? 'pt-BR' : 'en-US', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(cents / 100);
}
