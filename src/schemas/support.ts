// docs/contracts/site-data.md section 10. The site receives no money (D-28): `donations.status` is `not-open` until the
// opening (P2-12), `open` shows the form that posts to the donations service (P2-09); the payment page is never ours. The schema is strict, so a payment field (`pix`, a gateway, a recipient) fails the build instead of riding
// along. Money is integer cents only; totals are derived at load (`src/lib/support-rules.ts`), never stored.
import { z } from 'astro/zod';
import { PORTAL_URL, PORTAL_URL_MESSAGE } from '../lib/support-rules.ts';
import { Image, IsoDate, Localized, Text } from './common.ts';
import { ConsentSchema } from './team.ts';

export const DONATIONS_STATUSES = ['not-open', 'open'] as const;
export type DonationsStatus = (typeof DONATIONS_STATUSES)[number];
export const STATUS_MESSAGE = 'donations.status must be "not-open" or "open" (site-data section 10; "open" waits for P2-12)';
/**
 * Phase 3 paths the site renders (donations contract phase 3, section 0 "Per-phase open flag"). Presentation only: the service's
 * `OPEN_PHASES` is the authority. The site builds `a` (one-off Pix, credit and debit) and `b` (monthly, on top of `a`). `c` (the
 * international card) comes after `b` (D-150) and is refused until its own release; `d` fails the build.
 */
export const SITE_PHASES = ['a', 'b', 'c'] as const;
export type SitePhase = (typeof SITE_PHASES)[number];
export const PHASES_MESSAGE = 'donations.openPhases holds only "a", "b" and "c" (site-data sections 10 and 10.2; phase d is not built on the site)';

const Cents = z.number().int().min(0).max(100_000_000);

export const PART_CATEGORIES = ['cpu', 'memory', 'storage', 'motherboard', 'cooling', 'psu', 'chassis', 'network', 'other'] as const;
export const PART_STATUSES = ['needed', 'purchased', 'donated'] as const;
export type PartStatus = (typeof PART_STATUSES)[number];

export const PartSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    name: Localized(80),
    category: z.enum(PART_CATEGORIES),
    quantity: z.number().int().min(1).max(99),
    unitPriceCents: Cents,
    status: z.enum(PART_STATUSES),
    acquiredOn: IsoDate.optional(),
    photo: Image.optional(),
  })
  .superRefine((part, ctx) => {
    const acquired = part.status !== 'needed';
    if (acquired && part.acquiredOn === undefined) {
      ctx.addIssue({ code: 'custom', path: ['acquiredOn'], message: 'acquiredOn is required for a purchased or donated part' });
    }
    if (!acquired && part.acquiredOn !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['acquiredOn'], message: 'a needed part has no acquiredOn' });
    }
  });
export type Part = z.infer<typeof PartSchema>;

/**
 * A part received from a supporter (site-data section 10, Design Site IA 14). Separate from the goal's `parts`: it has no
 * price, so it never touches any figure, and the strict object refuses one. `supporter` is personal data: only with the
 * consent block of site-data section 9, scoped to the nickname, the one field ever rendered. The Privacy version gate and
 * the day check are in `src/lib/support-rules.ts`.
 */
export const ReceivedPartSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  name: Localized(80),
  quantity: z.number().int().min(1).max(99),
  receivedOn: IsoDate.optional(),
  supporter: z
    .strictObject({ nickname: Text(40), consent: ConsentSchema })
    .refine(({ consent }) => consent.scope.length === 1 && consent.scope[0] === 'nickname', { path: ['consent', 'scope'], message: 'scope must be exactly [nickname]' })
    .optional(),
});

export const SupportSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    // Review trail, never displayed. Unverified data is never published.
    verified: z.strictObject({ on: IsoDate, by: z.literal('owner') }),
    donations: z
      .strictObject({
        status: z.enum(DONATIONS_STATUSES, { error: STATUS_MESSAGE }),
        // Absent or empty: the phase 2 form. `[a]`: the path A form; `[a, b]`: that form and the two monthly ones. The service
        // accepts each only once its phase is in its OPEN_PHASES.
        openPhases: z.array(z.enum(SITE_PHASES, { error: PHASES_MESSAGE })).max(SITE_PHASES.length).optional(),
        // Set once, when monthly first opens, and kept if `b` is ever removed: whoever already contributes can still cancel.
        portalUrl: z.string().regex(PORTAL_URL, { error: PORTAL_URL_MESSAGE }).optional(),
      })
      .superRefine((donations, ctx) => {
        const phases = donations.openPhases ?? [];
        if (new Set(phases).size !== phases.length) ctx.addIssue({ code: 'custom', path: ['openPhases'], message: 'donations.openPhases lists a phase twice' });
        if (phases.includes('c')) ctx.addIssue({ code: 'custom', path: ['openPhases'], message: 'donations.openPhases "c" is refused until its own release, after "b" (D-150)' });
        if (phases.includes('b') && !phases.includes('a')) ctx.addIssue({ code: 'custom', path: ['openPhases'], message: 'donations.openPhases "b" needs "a"' });
        if (phases.includes('b') && donations.portalUrl === undefined) ctx.addIssue({ code: 'custom', path: ['portalUrl'], message: 'donations.openPhases "b" needs donations.portalUrl: monthly never opens without a way to cancel' });
        if (phases.length > 0 && donations.status !== 'open') ctx.addIssue({ code: 'custom', path: ['openPhases'], message: 'donations.openPhases needs donations.status "open"' });
      }),
    goal: z.strictObject({
      id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      title: Localized(60),
      description: Localized(400),
      targetCents: Cents.min(1),
    }),
    specs: z.array(z.strictObject({ label: Localized(40), value: z.string().trim().min(1).max(40) })).max(8).optional(),
    parts: z.array(PartSchema).max(40),
    receivedParts: z.array(ReceivedPartSchema).max(40).optional(),
    // A physical part, not money: the route to offer one (Discord or e-mail).
    partDonations: z.strictObject({ accepted: z.boolean(), how: Localized(200) }).optional(),
  })
  .superRefine((support, ctx) => {
    for (const list of ['parts', 'receivedParts'] as const) {
      const seen = new Set<string>();
      (support[list] ?? []).forEach((part, index) => {
        if (seen.has(part.id)) ctx.addIssue({ code: 'custom', path: [list, index, 'id'], message: `duplicate part id "${part.id}"` });
        seen.add(part.id);
      });
    }
  });
export type SupportData = z.infer<typeof SupportSchema>;
