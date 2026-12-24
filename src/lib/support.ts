// The only read of `support.yaml` (docs/contracts/site-data.md section 10). The collection schema has already refused
// any payment field and any donations state other than `not-open` or `open`; this adds the derived totals. No payment, account
// or donor data exists here, so none can reach a page.
import { getEntry } from 'astro:content';
import { assertReceivedByToday, assertSupportersAllowed, deriveTotals } from './support-rules.ts';
import type { SupportTotals } from './support-rules.ts';
import { LOCALES, slugOf } from './routes.ts';
import type { Locale } from './routes.ts';
import type { DonationsStatus, PartStatus, SitePhase } from '../schemas/support.ts';

export interface SupportPart {
  id: string;
  name: string;
  quantity: number;
  /** quantity x unit price, in cents. */
  totalCents: number;
  status: PartStatus;
}

/** A part received from a supporter. The consent record stays in the data: `supporter` is the consented nickname only. */
export interface ReceivedPart {
  id: string;
  name: string;
  quantity: number;
  receivedOn: string | null;
  supporter: string | null;
}

export interface SupportSnapshot {
  receivedParts: ReceivedPart[];
  /** `openPhases` holds `a` when the path A form replaces the phase 2 form, and `c` adds the international card (contract phase 3). */
  /** `portalUrl` draws the cancel link on Support and the boxes of the panel (site-data 10.2). */
  donations: { status: DonationsStatus; openPhases: readonly SitePhase[]; portalUrl: string | null };
  goal: { id: string; title: string; description: string; targetCents: number } & SupportTotals;
  parts: SupportPart[];
  partDonations: { accepted: boolean; how: string } | null;
}

export async function getSupport(locale: Locale): Promise<SupportSnapshot> {
  const entry = await getEntry('support', 'support');
  if (entry === undefined) throw new Error('src/data/support.yaml is missing');
  const { donations, goal, specs, parts, partDonations, receivedParts = [] } = entry.data;
  // The gate reads the Privacy Policy of this same build, so a name cannot ship ahead of the text that covers it.
  const privacy = await Promise.all(LOCALES.map((each) => getEntry('legal', `${each}/${slugOf('privacy')}`)));
  assertSupportersAllowed(receivedParts, privacy.map((document) => document?.data.version));
  assertReceivedByToday(receivedParts, new Date());
  // `specs` is valid in the schema and the contract but no page renders it yet: owner data fails the build instead of vanishing.
  if (specs !== undefined) throw new Error('support specs: rendering specs is not built yet (support.astro has no place for them)');
  return {
    donations: { status: donations.status, openPhases: donations.openPhases ?? [], portalUrl: donations.portalUrl ?? null },
    goal: { id: goal.id, title: goal.title[locale], description: goal.description[locale], targetCents: goal.targetCents, ...deriveTotals(parts, goal.targetCents) },
    parts: parts.map((part) => {
      if (part.photo !== undefined) throw new Error(`support part ${part.id}: rendering a photo is not built yet (needs the image pipeline)`);
      return { id: part.id, name: part.name[locale], quantity: part.quantity, totalCents: part.quantity * part.unitPriceCents, status: part.status };
    }),
    partDonations: partDonations === undefined ? null : { accepted: partDonations.accepted, how: partDonations.how[locale] },
    receivedParts: receivedParts.map((part) => ({
      id: part.id,
      name: part.name[locale],
      quantity: part.quantity,
      receivedOn: part.receivedOn ?? null,
      supporter: part.supporter?.nickname ?? null,
    })),
  };
}
