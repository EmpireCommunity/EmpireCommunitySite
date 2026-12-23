# Contract: site data and content schemas

- Version: 1.10 (MS-1, 2026-12-23, D-154 and D-151: section 10.2 takes `pendingCents`, the amount still promised to the Project Fund,
  in its own panel line and in one sentence of its form; the fixed 10 % is approved; last month's excess is bounded, not recomputed. 1.9, MB-0, D-150: section 10.2, monthly contributions: three forms, snapshot schema 5, the cancel link, the
  legal constants of phases a, b and c, and a closed release that shows the public nothing. It replaces what section 10 says about `[a, c]`).
  1.8, CONTRACT-BACKLOG-1 and SITE-BACKLOG-1, 2026-12-12: section 10.1 says the fee figure is in the balance block,
  not in the head, and that `audit.head` is `null` exactly when `audit.entries` is 0.
  1.7, AUTO-RECON-LEGAL-BUILD, 2026-12-11: section 10 moves path A to Terms and Privacy 3.2 and phase (c) to
  3.3 (Legal P3 draft rev 19, section 3), with the service's consent versions and checkout off between them as in 1.4.
  1.6, AUTO-RECON, 2026-12-11: section 10.1 parses snapshot schema 4 (donations 6.40): fees rounded down to
  R$ 50 (D-143), the net and who checked the balance, with no owner-recorded share; the monthly fee row and the running balance are
  dropped. 1.5, FORM-AMOUNT-MASK, 2026-12-11: section 10 lets the page format the typed amount; the service's parse stays
  the only authority. 1.4, LEGAL-3.1-NOW, 2026-12-09: path A builds against Terms and Privacy 3.1 from site 1.4.0, with the
  service's consent versions in Donations 0.1.8 and checkout off between them; phase (c) needs 3.2. 1.3, PLAN-INKIND,
  2026-12-09: section 10 gains `receivedParts`, the parts received in kind, listed apart from `parts` with no price and
  never counted in any figure. 1.2, SITE-IA-FORM, 2026-12-09: section 10.1 gains the form page `contribute-form`; `contribute` keeps the
  figures and the return notes and carries no donations block. 1.1, SITE-IA, 2026-12-08: section 10.1, the money pages and the contribution month; 1 was the launch). Owner: Alicerce. Consumers: Vitral (pages and components), Forja (loaders, build checks, CI), Ensaio
  (C-1 to C-4), Sentinela (money and personal data surfaces), Regente (content intake from the owner).
- Decisions: D-2, D-3, D-5, D-6, D-7, D-14, D-21, D-22, D-23, D-28, D-29, D-33, D-41, D-44, D-50, D-51, D-62, D-65, D-78 (D-16 is superseded by D-21; D-41 amends D-29; D-78 amends D-41: one gate page per language, `/discord` redirects by country; D-50 raises `support.yaml` to High; D-65 sets the legal `effectiveDate` in the launch PR). Stack: [ADR-0001](../adr/0001-stack.md). Routes and locales:
  [routing-locale](routing-locale.md). Member count endpoint: [members-json](members-json.md).
- Risk: **High** for `team.yaml` (personal data) and for `support.yaml` and the support module (D-50: the project risk
  map in `AGENTS.md` puts any support, donation or payment code and data at High, which overrides the Medium this
  contract first gave it). At launch the page carries public goal figures and a "donations not open" state, no payment
  instruction (D-28). The change that opens donations has its own contract. The other files are Low or Medium.
- Examples below are **illustrative placeholders**, not facts. Real values come from the owner; nothing is invented
  and a section with no real data is not rendered (C-4).

## 1. Layout

```
src/
  content.config.ts            # collections and Zod schemas below (Zod as exposed by Astro)
  i18n/messages/pt-br.json     # master locale for UI strings
  i18n/messages/en-us.json     # same key set as pt-br.json (type assertion in i18n/index.ts, plus a test)
  i18n/index.ts                # Messages type, t() helper
  data/site.yaml               # one document
  data/community.yaml          # one document
  data/projects.yaml           # collection
  data/game-servers.yaml       # collection
  data/join-channels.yaml      # collection
  data/community-rules.yaml    # one document (rules text and date shown on the two gate pages, D-41, D-78), section 14
  data/team.yaml               # collection
  data/support.yaml            # one document (goal, parts, donations state), read only through src/lib/support.ts
  content/legal/pt-br/terms-of-service.md   privacy-policy.md
  content/legal/en-us/terms-of-service.md   privacy-policy.md
  lib/routes.ts  lib/members.ts  lib/support.ts
  assets/                      # images referenced by data files
```

Every YAML file goes through the custom `yamlLoader` in `src/lib/yaml-loader.ts`, **not** Astro's `file()` loader:
`file()` only logs an error and carries on when a file is malformed, has no ids or is missing, and only warns on a
duplicate id, so a broken data file could still produce a green build. `yamlLoader` fails the build on each of those
(a missing file fails unless the collection is declared `optional`), takes per-entry schema errors from the
collection's Zod schema through `parseData`, and runs a cross-entry `validate` callback after every load. Collections
are parsed by `parseEntryList` and one-document files (`site.yaml`, `community.yaml`, `community-rules.yaml`) by
`parseSingleDocument`, both in `src/lib/yaml-entries.ts`. **Any schema error fails the build** with the file, the
entry id and the field.

## 2. Common types and rules

```ts
const Locale = z.enum(['pt-br', 'en-us']);
const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);          // unique per collection, never renamed
const PersonId = z.string().regex(/^p-[0-9a-f]{12}$/);            // opaque, random, never derived from a name or nickname
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Cents = z.number().int().min(0).max(100_000_000);           // money is integer cents, currency BRL
const Text = (max: number) => z.string().trim().min(1).max(max).refine(noHtml);   // plain text, no markup
const Localized = (max: number) => z.object({ 'pt-br': Text(max), 'en-us': Text(max) }).strict();
const LocalizedFor = (audience, max) => /* keys exactly equal the entry's audience */;
const HttpsUrl = z.string().url().startsWith('https://').refine(noUserinfoNoTrackingParams);
const Image = z.object({ src: z.string(), alt: Localized(140), decorative: z.boolean().default(false) });
```

- `Localized` always carries **both** locales; a missing translation fails the build (C-3).
- An entry with an `audience` uses `LocalizedFor`: the translation keys must equal the audience, so a pt-BR-only entry
  cannot be rendered in en-US by mistake (C-1).
- Plain text only. Rich text exists only in the legal Markdown files.
- `HttpsUrl` rejects `http:`, credentials in the URL and tracking parameters (`utm_*`, `fbclid`, `gclid`, `ref`).
- `Image.src` points to `src/assets/**`; formats webp, avif, jpg, png (the CI metadata check parses only PNG, ICO and SVG today and rejects every other format: the PR that commits the first webp, avif or jpg adds its parser and fixtures); at most 2 MB; `alt` required unless
  `decorative`.
- **Metadata is removed before the file is first committed, not after.** A published repository keeps every commit,
  so a check in CI alone is too late. Required: a repository script (`strip-metadata`, re-encodes without EXIF, GPS
  or other metadata) that the contributor runs before `git add`, wired as a local pre-commit hook that rejects staged
  images that still carry metadata; the original is never committed. CI repeats the check as a backstop and fails if
  any image in the tree carries metadata. The same rule covers every image (parts, team, logo, social card).
- Dates are `YYYY-MM-DD`. Dates are never shown on the member count (D-14); other dates are shown only where a
  section says so.
- Display of money: `Intl.NumberFormat(locale, { style: 'currency', currency: 'BRL' })` from cents.

## 3. UI strings

`src/i18n/messages/pt-br.json` and `en-us.json` are flat JSON objects (dotted namespaces in the keys). `pt-br.json` is the
master: `src/i18n/index.ts` derives `Messages` and `MessageKey` from it. **Key parity is enforced twice**: a
compile-time assertion in `index.ts` (a missing or extra key in `en-us.json` is a type error) and a unit test in
`tests/i18n.test.ts`, so a JSON file that bypasses the type check still fails CI.

- Value is a `string`. Placeholders are `{name}`; a unit test checks both locales use the same placeholder set per
  key. A plural form (`{ one: string; other: string }`, selected with `Intl.PluralRules`) is allowed only when a
  message first needs it, together with the change to `t()` and the parity test.
- Required namespaces: `nav.*`, `selector.*`, `a11y.*`, `status.live`, `status.inDevelopment`, `status.comingSoon`,
  `meta.<routeKey>.title`, `meta.<routeKey>.description` (one pair per route key), `home.*`, `projects.*`,
  `servers.*`, `join.*`, `support.*`, `organization.*`, `team.*`, `legal.*`, `footer.*`, `notFound.*`, and `discord.*`
  (the gate pages `/pt-br/discord/` and `/en-us/discord/`: headings, the agreement label, the updated-date line; their
  `<head>` strings are the page's own locale, through `meta.discord.title` and `meta.discord.description`, since `discord`
  is a route key, D-78). The join buttons on the gate pages take their label from `join-channels.yaml`, so no
  `discord.*` key names WhatsApp. The `/discord` chooser has no message keys: like the root chooser it prints the two
  language names in their own language, hardcoded.
- **No key name mentions WhatsApp**, so the two locales always have the same key set (C-1). WhatsApp content comes
  from the `whatsapp` entry of `join-channels.yaml`, which has `audience: [pt-br]`. **One exception for text, not
  for keys:** the pt-BR **value** of `meta.join.description` may name WhatsApp, because it describes the join page,
  whose pt-BR content lists that channel. It is the only message allowed to, the en-US value of the same key must
  not (C-1 scan of the built en-US output), and no other key, in either locale, names WhatsApp in its value. The
  two values of that key therefore differ in content, as the join page does by audience (routing-locale section 1).
  The i18n test enforces the allowlist on the JSON files.
- A `t(locale, key, params)` helper returns the string; an unknown key is a type error, not a runtime fallback.

## 4. `site.yaml`

```yaml
origin: https://empirecommunity.org
organization: EmpireCommunity
currency: BRL
contact:
  general: contact@empirecommunity.org
  legal: legal@empirecommunity.org
links:
  discord: https://empirecommunity.org/discord      # literal; the public address for links outside the site (D-49) and the path of rules R3/R4; not the target of any join button on the site (D-78)
  github: https://github.com/EmpireCommunity
  contributing: https://github.com/EmpireCommunity/.github/blob/main/CONTRIBUTING.md   # the organization's contribution guide, linked from Projects
  cloud: https://empirecommunity.cloud              # game-server status site
linksNotLive: [cloud]                               # optional; names of links that do not answer yet (see below)
discord:                                            # the one place the invite is defined (D-29)
  inviteCode: <approved invite code>                # 2 to 32 characters, letters, digits and hyphen
  guildId: "<server id>"                            # 17 to 20 digits, quoted so it stays a string
analytics:                                          # Cloudflare Web Analytics, manual snippet (D-52, routing-locale section 5)
  webAnalyticsToken: <32 hex characters>            # public: it is printed in the HTML, so it lives here and not in an environment variable
```

`linksNotLive` lists the `links` names that are not live yet. Only `cloud` is allowed, because it is the one link with a
not-live rendering (`github` and `contributing` are plain links on several pages; allowing them needs that rendering
first). A missing key, an emptied one (`linksNotLive:` is null in YAML) and `[]` all mean no link is pending. A link on the
list is not probed by `verify-links` (section 6, C-2), and Organization shows `cloud`'s host without a link and as coming
soon. The address stays in `links` only, so going live is one edit: delete the item, or the whole key when it is the last one.

`links.discord` is a literal in the schema. `discord.inviteCode` and `discord.guildId` are the **only** place the
approved invite is defined **in this repository**: the two gate pages ([routing-locale](routing-locale.md)) and the integrity
check read them. The Worker repository holds its own copy of the two public values, and a scheduled check compares them
([members-json](members-json.md) 2.6, D-55). A search over `src/` fails the build if any
Discord invite URL (`discord.gg/...`, `discord.com/invite/...`) or any other copy of the code appears. The built
two gate pages are the only places an invite URL exists in `dist/`, and every join button elsewhere links to the gate
page of its locale (`routePath(locale, 'discord')`, D-41, D-78), not to the invite and not to `links.discord`.

## 5. `community.yaml`

```yaml
foundedYear: 2020                         # ILLUSTRATIVE; owner supplies, optional
purpose:                                  # owner is writing it; optional
  pt-br: ...
  en-us: ...
discord:
  membersBuiltIn: 880                     # required; the value the HTML and the origin members.json carry
whatsapp:                                 # pt-BR only; optional
  members: 100                            # ILLUSTRATIVE; manual, set by the owner
  asOf: 2026-11-08                        # review trail only, never displayed (D-14)
```

- `discord.membersBuiltIn`: integer 1 to 1,000,000, set from a verified reading (never invented). It feeds the HTML
  and `dist/data/members.json` (see members-json, section 4).
- `whatsapp` is read only by pt-BR pages. The build scan for C-1 also checks that no en-US output contains it. The
  build warns (not fails) if `asOf` is older than 180 days.
- Absent optional fields mean the section or line is not rendered.

## 6. `projects.yaml` (D-7)

```yaml
- id: empiremuse
  name: EmpireMuse                        # brand name, not translated
  kind: bot                               # bot | game-hosting | site | mod | infrastructure | tool
  status: live                            # live | in-development
  summary:
    pt-br: ...                            # max 160
    en-us: ...
  url: https://muse.empirecommunity.org   # only if status is live
  repo: EmpireCommunity/EmpireMuse        # only if the repository is public
  order: 10
```

- `url` is allowed **only** when `status: live` (D-7: link only what works today). `repo` is allowed only for a
  **public** repository; EmpireBot and other private repositories carry no `repo`.
- A separate CI job `verify-links` (network allowed) checks every `url` answers 2xx or 3xx and every `repo` is public
  through the GitHub API; it also covers C-2 for all external links. The offline build does not depend on the network.
- Sorted by `order`, then `name`. Status badge text comes from `status.*` messages. The color of a badge is a design
  decision (Vitral, impeccable).
- Which projects appear, and their statuses, is the owner's content. This contract does not decide them.

## 7. `game-servers.yaml`

```yaml
- id: minecraft
  name: Minecraft
  status: live                            # live | coming-soon
  summary: { pt-br: ..., en-us: ... }     # max 160
  howToJoin: { pt-br: ..., en-us: ... }   # max 200; required when live, forbidden otherwise
  order: 10                               # required; integer 0 to 10000; unique in the file
```

- Live today: Minecraft. Coming soon: Palworld, Project Zomboid, Factorio (owner's list), **in that order**.
- **`order` (B-T60).** The order of the list is the owner's and is written in the data, because a collection has no
  order of its own (`getCollection` returns entries by id, which put Factorio first).
  - **Schema** (`src/schemas/game-servers.ts`, `GameServerSchema`): `order: z.number().int().min(0).max(10_000)`, the
    same type as `projects.yaml`. It is **required on every entry**, live or coming soon. A missing value, a string, a
    fraction or a value out of range is a schema error, and the build fails with the file, the entry id and the field
    (section 1).
  - **Unique in the file.** Two entries with the same `order` fail the build: a cross-entry rule passed as `validate`
    to the collection's `yamlLoader` in `src/content.config.ts` (as `team.yaml` does for the founder), whose message
    names both ids and the value. A duplicate would silently bring the alphabetical order back, which is the defect
    this field removes. Projects still allow a tie; this file does not.
  - **How pages sort.** Every page that lists servers (the Home section and the game servers page) uses the one
    function `sortGameServers` in `src/lib/site-data.ts`: **live servers first, then ascending `order`**. Because
    `order` is unique there is no tie; the comparator still ends with `name`, so the result can never depend on the
    order of the file or of the loader. No page sorts servers on its own.
  - **Values today:** `minecraft` 10, `palworld` 20, `project-zomboid` 30, `factorio` 40. Steps of 10 leave room; a
    new server takes any free value, and nothing else is renumbered.
  - **Tests:** the schema case of `tests/schemas.test.ts` gains `order` (missing and non-integer refused); one case
    for the sort (live first, then `order`, whatever the input order) and one for the duplicate rule.
- No server address, IP or port is published unless the owner approves it. Default: not in the schema (exposure and
  attack surface; live status belongs to `empirecommunity.cloud`, out of scope).
- The sentence about requesting games ("on Discord or WhatsApp", en-US "on Discord") is built from the
  `join-channels` entries and `join.*` messages, not hardcoded.

## 8. `join-channels.yaml` (D-3)

```yaml
- id: discord
  audience: [pt-br, en-us]                          # no url (D-78): a button's href is the gate page of the page's locale

  label: { pt-br: Discord, en-us: Discord }
  description: { pt-br: ..., en-us: ... }          # max 200
- id: whatsapp
  url: https://chat.whatsapp.com/GfCtl35a7MwKfDvI1MzK8n
  audience: [pt-br]
  label: { pt-br: WhatsApp }
  description: { pt-br: ... }
```

- Rules: `discord` audience is both locales and the entry has **no `url`** (the schema rejects one: the destination is
  derived from the route key, so nothing can drift from `routes.ts`); `whatsapp` audience is exactly `[pt-br]` and its
  `url` is the community link from EMPIRECOMMUNITY.md. A channel is rendered in a locale only if the locale is in its `audience`.
- **Where each link goes (D-41, D-78).** Every join button on a locale page (home, join, game servers, support,
  organization, footer) links to the gate page of the page's own locale, `/{locale}/discord/`, whichever channel it
  names: the visitor reads the rules and ticks the box before the real links appear. The destination comes from
  `routePath(locale, 'discord')`, not from the data, and never from `links.discord` (the public address, kept for
  links outside the site). The `whatsapp` entry's `url` (the community link, D-37) is **read only by the pt-BR gate
  page**; no other page, component, head tag or data file renders it, and no other application source holds it
  (`src/` outside `join-channels.yaml`, and `scripts/`). Documentation examples, such as the one above, are not
  sources and may show it; in `dist/` it appears only in `pt-br/discord/index.html` (section 12). That is its one source. The Discord invite has one source too (`site.yaml`, section 4). Whether the
  pt-BR join page shows one button or one per channel is a layout choice (Bússola); either way every `href` is
  the gate page of the locale.
- Equal weight in pt-BR (D-3): the two channels share the same component, size, and prominence, Discord first, then the
  others by id. Visual treatment is Vitral's.
- WhatsApp never appears in en-US output, including head tags, JSON-LD, sitemap and `llms.txt` (post-build scan). On
  the gate pages it appears only on the pt-BR one (section 12); the en-US gate page is scanned like the rest of `en-us/`.

## 9. `team.yaml` (personal data, High)

```yaml
- id: p-3f9a1c7d2b40                     # opaque random id (PersonId); never a name, nickname or e-mail
  isFounder: true                         # optional, default false; at most one entry; shown in the Founder block, the others in Team
  name: ...                               # optional; allowed ONLY if consent.scope contains name
  nickname: ...                           # optional; allowed ONLY if consent.scope contains nickname
  role: { pt-br: Fundador, en-us: Founder }
  bio: { pt-br: ..., en-us: ... }         # optional, max 240
  photo: { src: ../assets/team/p-3f9a1c7d2b40.webp, alt: { pt-br: ..., en-us: ... } }   # optional; file named by the opaque id
  links:                                  # optional
    - { kind: github, url: https://github.com/... }
  consent:                                # REQUIRED, no default
    given: true                           # literal true
    isAdult: true                         # literal true
    recordedOn: 2026-11-10                # ILLUSTRATIVE
    evidenceRef: CONS-0001                # id of the private record kept outside the repository
    scope: [nickname, role, bio, photo, links]   # what the person agreed to publish
    historyNoticeGiven: true              # the person was told removal does not erase public git history
    reviewOn: 2027-11-10                  # yearly review date
```

- **The build fails** if an entry has no `consent`, `given` or `isAdult` is not `true`, `evidenceRef` or
  `recordedOn` is missing, or `historyNoticeGiven` is not `true` (C-4).
- **Opaque identity.** `id` and the photo file name are random and carry no personal data (they are permanent in the
  public history). The person's `name` and `nickname` are separate optional fields.
- **Nickname-only consent works.** The renderer shows **only** the fields listed in `consent.scope`. A field present
  in the entry but absent from `scope` fails the build, so data cannot ride along unconsented; in particular `name` is
  rejected unless `scope` contains `name`. `scope` must contain `name` or `nickname`. Free text of a nickname-only
  person (`role`, `bio`, `alt`) must not contain the real name; this is a review item for every change to this file.
- **Dist without a consent block is impossible.** Team data is read only through one module that returns validated
  entries; the build fails before emitting anything if one entry is invalid. A post-build check also fails if `dist/`
  contains a person marker (`data-person-id`) with no valid entry, any `name` or `nickname` string of `team.yaml`
  outside such a marker, or a team image not referenced by a validated entry. The runtime image contains `dist/`
  only, never `src/`.
- `evidenceRef` is an opaque reference; the consent record itself (and any personal contact data) lives outside the
  repository, with the owner. The repository must never hold ID documents, addresses, phone numbers or e-mails of
  team members.
- A warning (not a failure) is raised when `reviewOn` is in the past.
- Photos: metadata removed before the first commit (section 2), real `alt`, no photo of anyone not in the list.
- More than one entry with `isFounder: true` fails the build. The Organization page shows the founder entry in its
  Founder block and the rest in Team; an empty block is not rendered.
- Nothing is rendered about the team if the collection is empty.

### 9.1 Withdrawal runbook (consent withdrawn or data removal requested)

Deadlines are targets proposed here; **the owner confirms them with the legal review** (depends on the owner).
Target: live removal within 72 hours of a valid request, and purge of published artifacts within 7 days.

1. Receive the request at the legal contact address; record it in the private register (outside the repository) with
   the date; acknowledge it to the requester.
2. Open a pull request that removes the entry, the photo file and any mention elsewhere (other data files, legal
   text). It follows the normal PR-only merge path with the required checks; it is prioritized, not skipped.
3. Merge, publish and deploy the new image by digest, with the owner's approval as for any deploy ([deploy](deploy.md)).
4. **Test on the new digest:** run, locally by the owner or Guindaste, a search of the new image's served files and of
   `dist/` for the person's name, nickname, photo file name and photo content hash. The search terms come from the
   private register; they are never written to the repository, to workflow inputs or to CI logs. The test passes only
   with zero matches.
5. Purge the Cloudflare cache for the affected pages and image URLs.
6. **Delete the affected Docker Hub tags** (`empirecommunity/empirecommunity-site-org`) published before the removal that still contain the data (they are public). Delete tags or manifests one by one (Docker Hub Tags or Image Management tab, or the tag-delete API); **never delete the repository**, which would also delete the clean image deployed in step 3 and every rollback image. If a tag is immutable, it cannot be deleted until an admin makes it mutable ([release runbook](../runbook/release.md#purging-an-affected-tag)).
   Docker's docs do not say whether a deleted tag's digest stays pullable until garbage collection, so check by anonymous pull (`docker logout`) of **each** affected digest. The request stays **open** until every affected digest has a confirmed removal: a pull that fails with a rate limit (429) or a service error (5xx) is inconclusive, and so is waiting on the owner or Docker support. Then confirm that the clean digest from step 3 still pulls.
   After this step a rollback may only target a version that does not contain it.
7. Git history and forks: the entry remains in the commit history and in any clone or fork already made; the person
   was told so beforehand (`historyNoticeGiven`). Rewriting history is **not** the default; it needs the owner's
   explicit OK and is never a force-push to `main` without that OK.
8. Close the request in the private register with the completion dates and answer the requester.

## 10. `support.yaml` and the support module (High per D-50; D-6, D-21, D-22, D-28)

**At launch the site receives no money and shows no way to send any (D-28).** The Support page shows the community
goal, the server parts and a plain "donations are not open yet" state. Opening donations, the payment gateway, the
transparency panel and anything about a ledger are a **later contract**, written after the site launches and subject
to its own threat model and legal review. This document designs none of them, and nothing in it may be read as a
payment instruction.

The Support page reads **only** `getSupport()` from `src/lib/support.ts`, never the YAML. The module loads
`support.yaml`, validates it and derives the totals. It holds no payment, account or donor data of any kind.

`getSupport(locale)` returns strings already resolved for the locale, not `Localized` objects:

```ts
type SupportSnapshot = {
  donations: { status: 'not-open' | 'open'; openPhases: readonly ('a' | 'b' | 'c')[] /* [] when absent; 'b': 1.9 */;
               portalUrl: string | null /* 1.9, section 10.2 */ };
  goal: { id: string; title: string; description: string; targetCents: number;
          securedCents: number; remainingCents: number; progress: number /* 0..1 */ };
  parts: { id: string; name: string; quantity: number; totalCents: number /* quantity x unit price */;
           status: 'needed' | 'purchased' | 'donated' }[];
  partDonations: { accepted: boolean; how: string } | null;
  receivedParts: { id: string; name: string; quantity: number; receivedOn: string | null;
                   supporter: string | null /* the consented nickname */ }[];   /* 1.3; [] when absent */
};
```

`specs` (optional highlights, below) is validated by the schema but not part of the snapshot yet, and no page renders it.
A `support.yaml` with `specs` fails the build for now ("rendering specs is not built yet"), like a part with a `photo`
("rendering a photo is not built yet"), so owner data never vanishes silently and no photo can be published before the
image pipeline exists.

`support.yaml`:

```yaml
schemaVersion: 1
verified: { on: 2026-11-11, by: owner }       # REQUIRED; review trail, not displayed
donations:
  status: not-open                             # `not-open` until the opening (P2-12); `open` shows the donation form (P2-09)
  openPhases: []                               # optional; [a] is the path A form of phase 3, [a, b] adds monthly (10.2, 1.9); [] or absent: phase 2 form
  # portalUrl: https://billing.stripe.com/p/login/...   # optional, 1.9: absent until monthly first opens (10.2)
goal:
  id: xeon-server
  title: { pt-br: ..., en-us: ... }
  description: { pt-br: ..., en-us: ... }
  targetCents: 538499                          # R$ 5,384.99, the first milestone (D-6, D-22, D-62)
specs:                                         # optional
  - { label: { pt-br: Memória RAM, en-us: RAM }, value: 128 GB }
parts:
  - id: example-part
    name: { pt-br: ..., en-us: ... }
    category: memory                           # cpu | memory | storage | motherboard | cooling | psu | chassis | network | other
    quantity: 1                                # integer 1 to 99
    unitPriceCents: 0
    status: needed                             # needed | purchased | donated
    # acquiredOn: 2026-11-10                   # required iff purchased or donated, forbidden if needed (a needed part has none)
    photo: { src: ../assets/xeon/part.jpg, alt: { pt-br: ..., en-us: ... } }   # optional
partDonations:                                 # optional; a physical part, not money
  accepted: true
  how: { pt-br: ..., en-us: ... }              # route to offer a part (Discord or e-mail), max 200
receivedParts:                                 # optional (1.3); parts received in kind; no price, never in a figure
  - id: hd-1tb-a
    name: { pt-br: HD 1 TB, en-us: 1 TB HDD }
    quantity: 2                                # integer 1 to 99
    # receivedOn: 2026-12-01                   # optional; a real day, not after the build day
    # supporter:                               # optional; the nickname and its consent, or nothing
    #   nickname: ...
    #   consent: { given: true, isAdult: true, recordedOn: ..., evidenceRef: CONS-..., scope: [nickname],
    #              historyNoticeGiven: true, reviewOn: ... }
```

Rules:

- **Money:** integer cents only (`Cents`). Derived at load, never stored: `securedCents = sum(quantity * unitPriceCents)`
  over parts with status `purchased` or `donated`; `remainingCents = max(0, targetCents - securedCents)`;
  `progress = min(1, securedCents / targetCents)`. `targetCents` is greater than 0. Currency is BRL (site.yaml).
  `quantity` is an integer from 1 to 99.
- **Donations state.** `donations.status` is `not-open` or `open` (P2-09, donations contract section 2); any other value
  fails the build. The value stays `not-open` until the opening (P2-12): the build refuses `open` while Privacy and Terms
  are still pending (`PENDING.legalPages`, donations contract section 10). The schema is **strict**: an unknown key
  (`pix`, a gateway or payment field, a recipient) fails the build, so payment data cannot enter the file without changing
  this contract. While `not-open`, the Support page renders one block marked `data-donations="not-open"` with the message
  `support.donations.notOpen` (required in both locales) and no form, panel or script. While `open`, it renders instead one
  block marked `data-donations="open"` holding one form: `method="post"`, `action="/donations/api/v1/checkout"` (the
  donations service on the same origin), the fields `amount` (text in reais, `inputmode="decimal"`, `required`,
  `maxlength="14"`), `locale` (hidden, the page locale) and `display_name` (`maxlength="20"`), one submit button and
  optional nameless `type="button"` quick-fill buttons written by script; no radio, no other field, no external address,
  no payment host (the redirect to the payment page is the service's, and the host is in the CSP `form-action`, a header).
  That is the **phase 2 form**; `donations.openPhases` (below) swaps in the path A form.
  **Amount mask (FORM-AMOUNT-MASK, Design Site IA 17):**
  - The page's script may format what the person types in `amount`. In pt-BR the cents use a comma, in en-US a dot,
    with no thousands separator, so the value reads like `1234,56` or `1234.56`.
  - The mask only arranges the typed ASCII digits and one decimal separator with at most two digits after it. It never
    adds a currency symbol, a sign, a thousands separator or any space, never goes over `maxlength`, and never blocks
    the submit: there is still no `pattern` attribute and no client check.
  - **What is posted is exactly what the field shows**: no hidden field, no conversion on submit.
  - The service's `parseDonationAmount`, the minimum and its rules stay the only authority and do not change. Without
    the script the field works as before.
  - This holds for the phase 2 form and the path A form alike.
  The Support page also sends `<meta name="referrer" content="no-referrer">` in both states. The not-open message gives **no payment instruction, no
  account data and no link to a payment provider**. No other page, `llms.txt` or structured data states or suggests
  that a donation can be made now; that part is a human review of the copy in the PR. The owner-approved descriptive
  phrase that the community "runs on voluntary donations" (D-33, D-44) is allowed on Home, Join, Organization and
  Support, because it describes how the community is funded and not a way to give; `home.funding.body` states in the
  same text that money donations are not open yet.
  The support page is read with **parse5** (`scripts/lib/donations-checks.ts`, a pinned devDependency: MIT, the HTML Standard's tree
  construction) in the build and in the live monitor, so every rule applies to the tree a browser builds, never to a hand-made
  reading of the text (two hand-written scanners were bypassed one after the other, which is why none is kept). The page is parsed
  twice, scripting on and off, because a `noscript` element is text in one reading and markup in the other; a finding in either
  counts. Any parse error named by the standard is a finding. The rules, on the tree: no `form` attribute and no `formaction`,
  `formmethod`, `formtarget`, `formenctype` or `formnovalidate` on any element; no named control and no form outside the block;
  inside the open block an address attribute (`href`, `src`, `action` and the like, the decoded value) holds no `&` and no
  control or space character and starts with one slash that is not followed by a slash or a backslash, or with `#`; no `script`,
  `iframe`, `object`, `embed`, `base`, `meta`, `link` and no svg `animate`, `set`, `animateTransform` or `animateMotion` in the block;
  no `select` element anywhere on the page; the referrer meta and `<meta charset="utf-8">` (first element of `head`) are checked in both readings (nginx also sends `charset utf-8`). Other pages: the words
  `data-donations` and a `Donations*.js` script name must not appear at all (a raw text check).
  **Limits of the gate, written down so nobody reads more into it (P2-09 review):**
  - `PENDING.legalPages` is a **proxy** for "Privacy and Terms carry their new version": it turns false when the legal files
    have an `effectiveDate`, not when their text covers donations. The text that covers donations (donations contract
    section 10) is a **human gate at P2-12**; the owner approves it before the flip.
  - CI builds the not-open state only. The open markup is checked by unit tests on HTML strings (`tests/donations-checks.test.ts`),
    never on a real open build, so a **build and `check-dist` run with `status: open` (and a legal-texts flag set for the
    test) belongs to P2-11**, together with the browser test of the form.
  - The not-open build still emits two orphan script bundles, `DonationsOpen...js` and `DonationsPanel...js`, in `dist/_astro`
    (the bundler builds every component script; a conditional import did not remove them). No page references them: the build
    refuses any not-open page, and any page but Support, that loads a `Donations*` script or carries a panel marker.
  - **P2-11 browser e2e list:** Sentinela's crafted pages (an unquoted value ending in a quote, a no-break space or a vertical tab after
    a tag name, markup inside an svg `script` or `style`, a `noscript` or `template` holding a form-tied control, a protocol-relative
    address spelled with a character reference or a tab, a second referrer meta inside a `noscript` in `head`) run in a real browser,
    to confirm the tree the guard reads is the one the browser builds. The unit tests prove the guard on parse5 only.
  - **P2-11 checklist: the checkout host (`www.mercadopago.com.br`) is written in four places** that must stay equal, and equal
    to the service's `303` allowlist: `nginx/nginx.conf` (the support map line), `scripts/lib/security-headers.ts`
    (`SUPPORT_CSP`), the support row of the routing-locale CSP table, and `tests/integrity.test.ts`. The HTTP test and the
    live monitor compare the first two with the header; the tests compare the rest by hand, so P2-11 checks all four.
- **Phase 3 paths (`donations.openPhases`; donations contract phase 3 v1.9, sections 0 and a; Design P3 1.4 and 2; P3-SITE-A).**
  Optional list, absent or `[]` by default; the values built on the site are `a` and `c` (`c` only together with `a`; b and
  d fail the build until each is built). It is presentation only: the service's `OPEN_PHASES` is the authority, and while `a` is closed there the service
  refuses any submission carrying a phase 3 key. So `[a]` is set **only by the site release that opens phase a**, together
  with the service release that adds `a` to `OPEN_PHASES` (the opening window of contract (a), behind `checkout off`), and
  the site goes back to `[]` in the same step if that window fails. The build (`check-dist`, `supportStatus`) refuses `[a]`
  unless `status` is `open` **and** all four Terms and Privacy files carry exactly the version of `PATH_A_LEGAL_VERSION`
  (C10: phase a opens only after Privacy and Terms 3.0; C11: the consent names those texts, and the service stores the
  fixed `consent_versions` of the same version). A later legal version fails the build while `[a]` is set, until the site
  constant and the service's `consent_versions` change together.
  - **1.4 (LEGAL-3.1-NOW):** `PATH_A_LEGAL_VERSION` is `"3.1"` from the site release that publishes Terms and Privacy 3.1
    (site 1.4.0), and the service's `CONSENT_VERSIONS` becomes `terms-3.1;privacy-3.1` in Donations 0.1.8.
  - **Order:** checkout is switched **off** before site 1.4.0 goes live. Donations 0.1.8 follows, and checkout goes
    back on only after both are live. While the page names 3.1 and the service still records 3.0, no checkout can be
    written.
  - **1.7 (AUTO-RECON-LEGAL-BUILD):** `PATH_A_LEGAL_VERSION` is `"3.2"` from the site release that publishes Terms and
    Privacy 3.2, and the service's `CONSENT_VERSIONS` becomes `terms-3.2;privacy-3.2` in the next Donations release. The
    order is the one of 1.4: checkout **off** before the site release goes live, then the Donations release, then checkout
    back on once both are live. The daily balance check of donations 5.2 goes to mode `on` only after that, since 3.2 is
    the text that describes it (D-142).
  With `[a]` the open block holds the **path A form** instead of the phase 2 form: the same `amount`, `locale` and
  `display_name` fields and the same form rules, plus `method` (three native radios `pix`, `credit`, `debit` in one
  `fieldset` with a `legend`, each `required`, none pre-checked; the only radios allowed), hidden `kind=one_off` and
  `currency=BRL` (`routeDonation` has no default), `email` (`type="email"`, `required`, `maxlength="254"`; the server is the
  only validator) and `consent` (one native checkbox, `value="1"`, `required`, never pre-ticked, never ticked by script; the
  only checkbox allowed), whose one wrapping label links the locale Terms and Privacy Policy pages once each, in a new tab
  (`target="_blank"`, `rel` holding `noopener`; C11, D-121). No path A control is `disabled` (a disabled control is left out of
  the post). No `box` (the server sets the box of a one-off, D-120), no `cycles`, no
  `discord`: each is an unknown field. A nameless method `fieldset` is the one more form-associated element allowed (never
  `disabled`). The block also holds three return notes, `#obrigado`, `#pendente` and `#nao-concluido` (each with the `thanks-note` class,
  shown only by `:target`, `role="status"`), the fragments of the service's path A return URLs; they say nothing about the
  donor or a payment, and the page never reads the query string. The guard reads the shape the way the service does: any
  phase 3 key makes the form a phase 3 form, so the phase 2 form never carries one, and the build compares the shape with
  `openPhases`; the live monitor accepts either shape. Script, only as enhancement: the consent error line (icon and words,
  `aria-describedby` set only while it shows) instead of the browser bubble, and a summary line (`aria-live="polite"`, rewritten only when its text changes) that
  repeats the amount as typed and the chosen method, never the e-mail and never a figure of its own. Words live in
  `donations.pathA.*`; the phase 2 words stay in `donations.open.*` until the phase 2 form is removed after the opening.
- **Phase 3 (b), monthly: section 10.2 (1.9).** It comes before (c), so (c) will open as `[a, b, c]` at legal version 3.4, by its own
  amendment; until then the build refuses any list with `c`.
- **Phase 3 (c) (`openPhases: [a, c]`; donations contract phase 3 v2.2, sections G6 and (c); P3-C-8).** The path A form
  with one more `method` radio, `card_intl` (international card through Stripe, priced in BRL; the service checks the R$ 20
  minimum) and the words of `donations.pathC.*` that no longer name Mercado Pago as the only place to pay; the return notes
  stay the three of path A (the Stripe `cancel_url` returns to `#nao-concluido`). Every other field and rule of path A holds. The guard reads a form with a
  `card_intl` radio as path C. The support CSP `form-action` then also lists `https://checkout.stripe.com` and
  `https://pay.empirecommunity.org` (routing-locale section 6), and **only then**: the opening release changes
  `donations.openPhases`, `nginx/nginx.conf` and the legal texts together. The build refuses `[a, c]` unless all four Terms
  and Privacy files are at exactly `version: "3.3"` (`PATH_C_LEGAL_VERSION`; 1.7: 3.2 before rev 14 of the Legal draft, where
  3.2 became the automatic balance check and (c) moved to 3.3; 1.4: 3.1 before the Legal split of rev 12, where
  3.1 became the small text with no phase and (c) moved to 3.2; the service's `consent_versions` moves in the
  same window); the HTTP test compares the served header with `openPhases`; the live monitor accepts the two hosts only on a
  live page that carries the path C form. No payment host is written in the page. Both hosts are tied to `c` (1.9: `checkout.stripe.com` already comes with `b`), whatever
  product each route uses at the moment, so a route switch needs no site release (donations contract 2.2, G6 and G4).
- **Goal is a milestone, not an end (D-22).** Reaching it (`remainingCents` is 0) switches the progress text to the
  required message `support.goal.reached`; nothing is hidden, closed or marked as complete. Ongoing community costs
  (power, upgrades, hosting, domains) are part of the same later donation contract.
- **Progress criterion.** The required message `support.progress.criterion` (both locales) states that the progress
  counts the value of parts already acquired, bought or donated, not money received.
- **Payment guard (build and CI).** The build fails if the content files or `dist/` contain: the attribute `data-pix`;
  a payment-provider host or short link (`mercadopago`, `mpago.la`); the Pix BR Code marker `br.gov.bcb.pix` (case-insensitive); a string
  shaped like a random Pix key (UUID) or a CNPJ; or an e-mail address outside the `site.yaml` contact allowlist. The
  word "Pix" and "Mercado Pago" in any page text are reported as a **warning** with their locations, for the PR
  reviewer to confirm they do not suggest a donation can be made now. The scheduled integrity check applies the same
  rules to the delivered pages ([deploy](deploy.md) section 8).
  The phase (c) hosts `checkout.stripe.com` and `pay.empirecommunity.org` are markers too; the one exception is `pay.empirecommunity.org` written as plain text in the four legal sources and their built pages (never in `href`, `action`, `src` or any other attribute).
- **No analytics beacon on the support pages**, and their CSP omits the Cloudflare analytics hosts (routing-locale
  section 6); Cloudflare HTML-rewriting features are off site-wide (routing-locale section 5). This setting is kept
  from launch so that the later donation contract starts from the strict baseline; any change to it belongs to that
  contract.
- **No payment or donor data anywhere:** no keys, accounts, donor names, amounts per person, receipts or messages.
- **Verification:** `verified.on` and `verified.by` are required (never publish unverified data). A warning is raised
  when `verified.on` is older than 90 days. Neither is displayed.
- **Change control (public repository):** every change to any path reaches `main` only through a pull request, with
  the required status checks of [deploy](deploy.md) passing, and with no direct or force push to `main`. A
  `CODEOWNERS` file naming the owner for the whole tree is kept for future use; **no approval count is specified**
  (D-17). Compensating controls: the payment guard above, the scheduled integrity check, and the owner's strong
  authentication on the accounts involved. Residual risk is accepted by the owner.
- **Part donations are not money.** `partDonations` is the route to offer a physical part (Discord or e-mail) and
  **stays available at launch by default**, because a physical part handles no money. The owner can reverse this by
  setting `accepted: false` or omitting the key. Part photos and `alt` follow
  section 2. Part names are Localized; `acquiredOn` is not displayed unless the owner asks.
- **Parts received in kind (1.3, PLAN-INKIND; Design Site IA 14).** `receivedParts` is its own list, apart from
  `parts`. Each item is strict: `id`, `name` (Localized), `quantity` (1 to 99), an optional `receivedOn` and an
  optional `supporter`.
  - **No price, no money.** The item has no price or amount field, and the strict schema refuses one. A received part
    is **never counted** in `securedCents`, `remainingCents`, `progress`, the donations snapshot's totals, the
    balance, the month figure or any other figure. It is a list, not a value.
  - **`receivedOn`** is a real `YYYY-MM-DD` day, not after the build day. Absent means the day is not shown.
  - **`supporter`** is `{nickname, consent}`. The consent block is the one of `team.yaml` (section 9): `given` and
    `isAdult` literal `true`, `recordedOn`, `evidenceRef`, `historyNoticeGiven: true`, `reviewOn`. Its `scope` is
    exactly `[nickname]`.
    - There is never a `name` field, a contact or any other personal datum.
    - The build fails on a supporter without a valid consent block.
    - The build fails on **any** supporter while the site's Privacy text is below 3.1, the version that covers
      in-kind supporters. Until then every item is anonymous.
    - The page renders only the nickname. The same review item as section 9 applies: free text must not carry a
      real name.
  - The page shows the list under its own heading, apart from the parts bought with money and from the goal progress.
    An item with no `supporter` shows no name, and one with no `receivedOn` shows no date.
- The page shows: goal title and description, progress (secured of target), parts with status, what was bought, part
  donation route (if shown), and the donations-not-open block. Same content in both locales (C-3).

### 10.1 The money pages and the contribution month (1.1, SITE-IA; owner decisions 2026-12-08; 1.2, SITE-IA-FORM)

Routes and serving rules: [routing-locale](routing-locale.md) 1.2 (`support`, `contribute`, `contribute-form`,
`transparency`, `planning`; no beacon and `no-referrer` on all five; the form CSP on `contribute-form` only, the same
policy with `form-action 'none'` on the other four). Structure and copy outline: the note "Design Site IA"
(Bússola). This section moves what section 10 says about "the Support page" and fixes the one figure the site computes.
Where section 10 above names the Support page for the donations block, the form, the panel or their scripts, read the
page of the table below; every other rule of section 10 (the strict schema, the parse5 guard and its rules, the
`openPhases` gate, the four places of the checkout host) is unchanged.

| Page | Carries | Never carries |
|---|---|---|
| `contribute-form` (1.2) | The one donations block (`data-donations`, `not-open` or `open`) and the form of the phase in `openPhases`, with the form script | a return note, the panel |
| `contribute` | Open: a link to `contribute-form`, the head figures read from the snapshot (`data-donations-panel` and the panel script), and the return notes (`.thanks-note:target`; phase 2: `#obrigado` only; path A: `#obrigado`, `#pendente` and `#nao-concluido`). Not open: the "soon" notice and the not-open sentence, with no marker and no link to the form. The gateways return here (`/<locale>/contribute/` and its fragments) | a `data-donations` block marker in any state, a form, a named control |
| `transparency` | The panel (`DonationsPanel`): the head figures and the statement rows from the snapshot | a form, a named control, a return note |
| `planning` | What was already done, read from the snapshot's `out[]` (the owner's recorded expenses, as published), and the goal from `support.yaml`; monthly costs and next steps marked as coming soon until the owner supplies them (C-4: nothing invented) | a form, a figure not in the snapshot or the site data |
| `support` | Help channels; one line pointing to Contribute. **Until the Donations release that moves the return addresses to `/<locale>/contribute/`, plus 7 days** (older checkouts: Mercado Pago 30 min, Stripe up to 73 h 1 min), and only while `donations.status` is `open` (no checkout can return while it is `not-open`), it also keeps the three return notes, with the same ids and class, outside any block and with no `data-donations` marker | a form, a named control, the panel |

- **The payment guard follows the table.** `check-dist` and the live monitor: the donations block and the form only on
  `contribute-form` (1.2); a `Donations*.js` script only on `contribute-form` (the form) and on `contribute`,
  `transparency` and `planning` (the panel); the `data-donations` block marker on no other page (the
  `data-donations-panel` root is the panel's, allowed where the panel is); on `support`, during the window above, the three notes and nothing else of the block. The guard,
  the HTTP test and the integrity monitor change in the same release as the pages (the monitor runs from `main`).
- **Legal texts are not changed by this version.** Terms and Privacy still name "the Support page"; the page-name
  references move in Legal 3.1, approved by the owner. Until then the Support page's pointer line is what links the
  two.
- **Donor rows.** Every donation row shows its `seq` ("nº 12"); a row with no name reads "Contribuição anônima nº 12" /
  "Anonymous contribution no. 12". Nothing else about a donation is shown (section 6 of the donations contract: no
  method, time of day, gateway or fee).
- **Fees.** The snapshot publishes the fees only as one all-time figure (`received.feesCents`). The page shows that
  figure in the balance block ("Saldo" / "Balance"), not among the figures at the head of the panel, and never a fee per
  row or per month. The monthly fee row is dropped (owner, D-141 and D-142).
- **No running balance.** A "balance after" column would need a fee per row, which is never published, so it is not
  built.
- **Balance wording.** The balance is `balance.calculatedCents`, labelled as calculated. It is never called the account
  balance alone. Under schema 2 it is "checked monthly by the owner", with `reconciledOn` when it is not null. Under
  schema 4 the wording follows `reconciledBy` (below).
- **Audit head (1.8; donations contract section 6, "Empty history"), schemas 2 and 4.** `audit.head` is `null` exactly when
  `audit.entries` is 0, and the hex hash of the last entry otherwise. The parser must accept that empty case, so the
  first snapshot of a new service does not blank the panel, and must refuse both mismatches: `null` with entries, and a
  hash with 0 entries. The service's own schema already enforces the same rule. The parser change and a test for each of
  the three cases are built in SITE-BACKLOG-1.

**Snapshot schema 4 (1.6, AUTO-RECON; donations contract 6.40, section 6; D-142).**
- **The site releases first.** The panel's parser accepts schema 2 and schema 4, each strictly by its own shape, before
  the service publishes 4. Schema 5 (phase 3 b2, the former "schema 3") is added by a later amendment. An unknown
  `schema` value is refused as today.
- **Schema 4 fields and the checks the parser runs on them** (any failure refuses the snapshot, and the panel shows
  nothing invented):
  - `received.feesCents`: an integer of at least 0 and a multiple of `FEE_STEP_CENTS` (5000, R$ 50, D-143, which replaced
    the R$ 10 of D-142; one constant shared with the service).
  - `received.feesThrough`: a `YYYY-MM-DD` date, no later than the São Paulo day of `generatedAt`.
  - `received.netCents` equals `totalCents − feesCents`.
  - `balance.calculatedCents` equals `totalCents − feesCents − sum(out) + sum(adjustments)`.
  - `balance.reconciledBy`: `"owner"`, `"report"` or `null`, and `null` exactly when `reconciledOn` is `null`.
- **What the page shows under schema 4** (the copy is Bússola's, in both locales, with the owner's approval):
  - **Fees:** `feesCents`, said to be rounded down to the step (R$ 50) and updated daily up to `feesThrough`, with the words
    "taxas a lançar" for the rest. The rest is never a number.
  - **Net:** "entrou líquido" = `netCents`.
  - **Balance:** `calculatedCents`, said to include fees not yet posted: "pode ficar acima do saldo real em até R$ 50,
    mais as taxas ainda não lançadas, como as dos pagamentos aprovados depois de DD/MM" (D-143; Legal P3 draft rev 19,
    section 3). The fees not yet posted are the rounding remainder plus every fee outside the last daily figure: those
    of payments approved after `feesThrough`, and a fee read that landed after the daily job for a payment approved on
    or before it. The date the page gives there is `feesThrough`, never `reconciledOn`.
  - **Who checked it:**
    - `report`: "saldo disponível conferido com o relatório de liberações do Mercado Pago até DD/MM" (D-142), with the
      date from `reconciledOn`;
    - `owner`: the monthly wording above;
    - `null`: no date.
  - **No owner-recorded share.** Schema 4 has none (Sentinela Q2: a count that moves marks the new row). The strict
    parser refuses `recordedCount` and `recordedCents`.
- **Tests:**
  - a valid schema 4;
  - each check above failing (a fee that is not a multiple of the step, such as 3000, a wrong net, a broken identity, a
    `recordedCount` key, `reconciledBy` without a date);
  - schema 2 still accepted;
  - schema 3 and 5 refused until their amendment (5: section 10.2, from the release that carries it).

**The contribution month (owner decision).** A month starts on the last business day of the previous calendar month
and ends the day before the last business day of its own month. Business days are Monday to Friday except the
national bank holidays below. Days are calendar days in `America/Sao_Paulo`.

- `lastBusinessDay(year, month)`: the last day of the calendar month that is Monday to Friday and not a holiday.
- Holidays: the fixed days 01-01, 04-21, 05-01, 09-07, 10-12, 11-02, 11-15, 11-20, 12-25, and, from Easter Sunday `E`
  (Gregorian computus), `E − 48` and `E − 47` (Carnival Monday and Tuesday), `E − 2` (Good Friday) and `E + 60`
  (Corpus Christi). The list changes only by an amendment of this contract. **Open for the owner:** 31 December (a
  business day under this list).
- `contributionMonth(day)`: when `day >= lastBusinessDay(year and month of day)`, the next calendar month, otherwise
  the calendar month of `day`; the result is `YYYY-MM`. `startsOn(M)` is `lastBusinessDay` of the month before `M`;
  `endsOn(M)` is the day before `lastBusinessDay(M)`.
- One pure function in `src/lib` (no clock inside; the caller passes the day), with these test values:
  `lastBusinessDay` 2026-11 → 2026-11-30, 2026-12 → 2026-12-31, 2027-01 → 2027-01-29, 2028-02 → 2028-02-25
  (Carnival), 2029-03 → 2029-03-29 (Good Friday), 2029-05 → 2029-05-30 (Corpus Christi), 2033-02 → 2033-02-25;
  `contributionMonth` 2026-11-29 → 2026-11, 2026-11-30 → 2026-12, 2028-02-24 → 2028-02, 2028-02-25 → 2028-03,
  2026-12-31 → 2027-01; Easter 2027-03-28 and 2029-04-01. The Donations service will implement the same rule when it
  publishes the figure itself (a later snapshot schema; schema 4 does not carry it), from the same list and the same test values.

**"Raised this month", computed by the site until a later snapshot schema publishes it:**

- The open month is `contributionMonth` of the São Paulo day of the snapshot's `generatedAt` (never the visitor's
  clock: the figure then always matches the data it was computed from).
- `raised` = the sum of `cents` of the `donations[]` rows whose `date` is from `startsOn` to `endsOn` (string
  comparison of `YYYY-MM-DD`), and `count` the number of those rows.
- **Rendered only when the list is complete:** `received.count === donations.length` (the parser already requires
  `donations.length === min(count, 100)`, so this means at most 100 donations since opening). Otherwise the figure is
  not rendered (C-4), because rows of the open month can sit beyond the latest 100: the list is ordered by `seq`, and a
  late approval (a Stripe payment credited by the backstop up to 73 hours later) has a higher `seq` than rows with a
  later date, so the date of the oldest listed row does not bound the month.
- What the figure means, said with it: the contributions approved in the period, before fees; a partial refund
  lowers its row and a full refund or chargeback removes it, so the figure can go down after the fact. A later snapshot schema may
  change this when the service publishes the figure (refunds counted in the month they happen); the page then reads
  the service's value and drops this computation.
- The period is always written out ("dezembro de 2026, de 30/11 a 30/12"; "December 2026, from Nov 30 to Dec 30").
- Tests: the boundary days above, an empty month (0 shown when the list is complete), a list of 100 with
  `received.count` 101 (not rendered), and a `generatedAt` of 02:59Z on a boundary day (still the previous São Paulo
  day).

### 10.2 Monthly contributions: phase 3 (b) (1.9, MB-0; D-150)

Service side: donations contract phase 3, version 2.14, section "(b) First opening" (MO-1 to MO-12). Everything of section
10 and 10.1 that this section does not name still holds.

**Two values in `support.yaml` decide everything the visitor sees:**

| Key under `donations` | Decides | Rule |
|---|---|---|
| `openPhases` holds `b` | the two monthly forms, the CSP host, the words that name monthly | needs `status: open`, `a`, `portalUrl` and the legal version below |
| `portalUrl` (new, optional) | the cancel link on Support, the boxes in the panel | set once, when monthly first opens, and **kept if `b` is ever removed**: closing new contributions never takes the way to cancel from the people who already contribute |

**S1, the closed release, shows the public nothing.** It has `openPhases: [a]` and no `portalUrl`. The pages, routes, sitemap, links,
words, headers and legal texts are those of the release before it; only the names and the content of the script and style files change.
The code is in the public repository, so it is not a secret. Build check: without both keys, no built page holds a control named
`box` or `cycles`, a `kind` other than `one_off`, the marker `data-block="boxes"`, or the portal host.

**The legal constants and the phase lists** (`scripts/lib/donations-checks.ts`, `src/schemas/support.ts`):

| `openPhases` | Form shape | All four legal files at exactly | Constant |
|---|---|---|---|
| `[a]` | `path-a` | 3.2 in S1, **3.3 from S2** | `PATH_A_LEGAL_VERSION` |
| `[a, b]` | `path-b` (new) | **3.3** | `PATH_B_LEGAL_VERSION` (new) |
| `[a, b, c]` | belongs to (c), refused until its own release | **3.4** | `PATH_C_LEGAL_VERSION` (was 3.3) |

- `[a, c]` and any list with `b` but not `a` are refused: D-150 puts (c) after (b).
- `PATH_B` and `PATH_C` ship in S1. `PATH_A` moves in S2, together with the 3.3 texts. The service's `CONSENT_VERSIONS` becomes
  `terms-3.3;privacy-3.3` in its next release (D2), with checkout **off** from just before S2 until the opening window ends.

**Three complete forms, one per kind of contribution.** With `b` open, the one `data-donations="open"` block holds the one-off form of path A,
unchanged, and two more. Each is a full `<form>` with its own submit button, so nothing depends on JavaScript: the browser
posts only the form that was submitted, and no choice can post a key that the service refuses (`cycles` with Cost Help, `box` with a
one-off).

| Field | Project Fund form (`id="monthly-project-form"`) | Cost Help form (`id="monthly-cost-form"`) |
|---|---|---|
| `kind`, `currency`, `locale` | hidden: `monthly`, `BRL`, the page locale | the same |
| `box` | hidden: `project_fund` | hidden: `cost_help` |
| `cycles` | one `type="number"`, `required`, `min="2"`, `max="12"`, `step="1"`, empty at first | **absent** |
| `method` | two radios, `pix` and `credit`, each `required`, none checked | the same |
| `amount`, `display_name`, `email`, `consent` | as the path A form, the consent links included | the same |

- No other key: no `debit`, `card_intl` or `discord`. Ids are unique on the page.
- How the visitor chooses between the three (tabs, sections, `details`) is Bússola's and Vitral's. With JavaScript off, all three can be
  reached and sent.
- The guard reads each form by itself and requires exactly these three in `path-b`. The block stays free of any external address.
- The summary line of path A also works here, per form: amount as typed, "por mês", the number of months for the Project Fund, and the
  method. It computes no total; the service's confirmation page shows it above R$ 5,000.

**What the page must say** (required messages in both locales; the words are Bússola's, approved by the owner):

1. Limits, next to the amount: from **R$ 5 by Pix**, from **R$ 20 by credit card**. The page does not check them; the service answers with its own
   pages.
2. The first charge is made now and then once a month, for the same amount.
3. Project Fund: ends by itself after the chosen 2 to 12 charges. Cost Help: continues until it is cancelled.
4. The payment is made on Stripe's page. Stripe asks for the e-mail and, on Pix, the CPF or CNPJ; we do not store the CPF, the CNPJ or the card.
5. On Pix, the bank app shows a limit equal to the monthly amount, under the account's business name, and may name Ebanx.
6. How to cancel, with a local link to Support.
7. The e-mail is erased 180 days after the contribution **ends** (path A counts from its approval).
8. The public list shows each monthly payment, so with few contributors someone can tell that it is monthly, which box it went to and, below
   R$ 20, that it was by Pix. A name can be hidden on request.
9. **In the Project Fund form only, next to its submit button and with no click to see it** (D-154): the site shows the total still
   promised, and with few contributors someone may work out how many months one person chose and when they stopped. One message per locale.

The return notes do not change: `#obrigado` and `#nao-concluido` already fit, and they never confirm a payment.

**The cancel link (the one external payment address the site writes).**

- `portalUrl` is Stripe's portal login link, given by the owner after the live Dashboard step. The schema accepts only
  `https://billing.stripe.com/p/login/` followed by 1 to 100 letters or digits: no query, no fragment, and no `test_` link.
  The live form of the link is **not verified** (Stripe's page shows a test one); if it differs, this rule changes first.
- It is rendered on `support` only, once per locale, as the `href` of one `<a>` with `rel="noopener noreferrer"`, equal to `portalUrl` character for character.
- `billing.stripe.com` becomes a payment marker. The guard and the live monitor allow it in two places: that key of `support.yaml`, and that
  one `href`. Everywhere else it fails, legal texts included; they say "the link on the Support page".
- The text beside it says: sign in with **the e-mail given to Stripe**; the cancellation takes effect at the end of the paid period; a Pix
  can also be cancelled in the bank app; `contact@` or a Discord ticket also work; a refund is a separate request. It also says that, **with more
  than one contribution under the same e-mail, the portal may show only the newest**, and that `contact@` cancels the others.

**Snapshot schema 5.**

- The parser accepts 2, 4 and 5, each strictly by its own shape, and **ships before the service publishes 5** (S1 before D1). After D1 the site never
  goes back to a release without it. Any other `schema` is refused.
- Schema 5 is schema 4 plus `boxes`, with `sources.received` exactly `"gateways"`. `donations[]` does not change: no `kind`, `box` or method.

```json
"boxes": {
  "costHelp": { "month": "2027-01", "targetCents": 50000, "creditedCents": 0, "missingCents": 50000,
                "previous": { "month": "2026-12", "creditedCents": 0, "excessCents": 0 } },
  "projectFund": { "givenCents": 0, "pendingCents": 0, "fromCostHelpCents": 0 }
}
```

- Checks, any failure refusing the whole snapshot as today:
  - exact keys at every level; every figure an integer of at least 0, and `targetCents` at least 1;
  - `costHelp.month` is the calendar month of `received.feesThrough`;
  - `missingCents = max(0, targetCents − creditedCents)`;
  - `previous` is `null`, or its `month` is the calendar month just before and `0 <= excessCents <= creditedCents`. The excess is
    **not** recomputed: the target may change by month, `targetCents` is the current month's, and the snapshot does not carry the old one;
  - `fromCostHelpCents >= previous.excessCents`;
  - `projectFund.pendingCents` is required (D-154): it is promised, not received, so it enters no sum and no other check;
  - `givenCents + costHelp.creditedCents + previous.creditedCents <= received.totalCents`.
- The boxes are drawn on `transparency` only, inside the panel, and only when `portalUrl` is set (a display rule: the JSON itself is public): without it the frame is not in the HTML, so the script has
  nowhere to draw. Other pages do not change.
- What the panel says with them:
  - figures are updated once a day, up to `feesThrough`;
  - Cost Help: credited, target and what is missing this month; last month's figure and what passed to the Project Fund;
  - a contribution counts in **the month it is paid**, so a Pix charged late in the month may count in the next one;
  - Project Fund: what was given is **before fees**; what came from Cost Help is its own line.
  - Project Fund, **its own line apart from what was received** (D-154): `pendingCents`, the amount still promised by the monthly
    contributions that have a number of months. It is expected, not received, is never added to what was given or to any other figure,
    moves once a day and can fall if someone stops. The page computes nothing from it. Cost Help has no projected figure, and the parser
    refuses one there.
- **This month is the calendar month** (1st to last day, São Paulo), not the contribution month of 10.1. The panel writes the period out in both
  places, and never uses `contributionMonth` for a box.
- While `portalUrl` is set, the fee words of the panel name payment providers in general, because the figure then includes Stripe's fees.

**Approved by the owner (D-151)**, contract MO-12, decision 1. Cost Help counts each contribution less a **fixed 10 % set
aside for fees**, the same for every method. On the site this is **one message per locale**, beside the credited figure, which also says that
the 10 % is an allowance and not the fee charged. The parser does not know the number.

**Tests.**

- Status: every list of the table above, each with the right and a wrong legal version; `b` without `portalUrl`; `portalUrl` without `b`.
- Forms: a valid `path-b`; a missing form; `cycles` in the Cost Help form; `box` in the one-off form; `debit` in a monthly form; a checked method; a
  form that posts elsewhere.
- Closed state: a build with `[a]` and no `portalUrl` passes the check above, and draws no box from a schema 5 snapshot.
- Portal: a `test_` link, a query, another host; the link on a second page, twice on Support, or in a legal text.
- Parser: a valid 5 with `previous` set and `null`; each check failing alone; `pendingCents` missing or negative, and a projected figure on Cost Help, refused; December to January; 2 and 4 still accepted; 3 and 6 refused.
- Browser, before the opening: each form sent with JavaScript off posts exactly its keys.

## 11. Legal pages (Terms and Privacy)

Files `src/content/legal/<locale>/<slug>.md`, slug `terms-of-service` or `privacy-policy`.

```yaml
---
title: ...
slug: terms-of-service          # must equal the file name
locale: pt-br                   # must equal the folder
version: "1.0"                  # identical in both locales
effectiveDate: <launch day>     # YYYY-MM-DD, identical in both locales; absent until the launch PR (D-51, D-65)
---
```

- **`effectiveDate` has no placeholder.** There is no launch date (D-65): the launch PR sets the launch day in all four
  files and flips `PENDING.legalPages` to `false` in the same change. The schema keeps the field optional; while the
  flag is `true` an absent date renders nothing and `check-dist` only warns, and once the flag is `false` the build
  fails on a file without it (and on any difference between the two locales).
- **The launch PR carries the Privacy text at version 2.0 before it sets the dates and flips the flag (D-91).** The
  version 1.0 Privacy files were written under D-20 and say that no access log is kept, so they MUST NOT receive an
  `effectiveDate`. Version 1.1 (D-93, 2026-11-15) corrects the live v1 text in both locales: it declares the host
  proxy's access log (address, time, requested address with its query, security and abuse prevention, legitimate
  interest, up to 90 days from each line's write time, the provider's image, Cloudflare as processor) and still has no
  `effectiveDate`; it does not replace version 2.0, which the launch PR still carries. Order inside the launch PR: (1) the Privacy text of both locales is replaced by version 2.0, which
  covers the access log as the "Logs" item below requires, and the owner approves it; (2) the 90-day bound of that log
  is in place and checked on the host (routing-locale section 6); (3) only then the launch day is set in all four
  files and `PENDING.legalPages` becomes `false`. The flag itself checks only that an `effectiveDate` exists, so
  steps 1 and 2 are a **human gate** of the launch PR, with the owner as required reviewer. A build check that refuses
  the flip while the Privacy `version` is below 2.0 is a backlog item (Vitral), not built here.
- Both locales exist for both slugs (C-3). **Headings carry explicit ids** (`## Controller {#controller}`); the build
  fails unless both locales have the same heading ids in the same order, the same `version` and the same
  `effectiveDate`. Semantic equality of the text ("identical content in both languages") is a human review in the PR
  with the owner as required reviewer; it cannot be automated.
- Rendered with `version` and `effectiveDate` visible. Markdown is rendered **without raw HTML** (parser option),
  and a fixture test with an embedded `<script>` proves it is escaped or dropped.
- **Logs (D-20, amended by D-91 on 2026-11-15).** The site container keeps **no access log** and only a minimal,
  short-rotated error log (see ADR-0001 and routing-locale section 6). **The proxy on the host, in front of it, keeps
  an access log (D-91).** For every request to the site it records the visitor's address, the time and the address
  requested with its query string, and no request header (no User-Agent, no Referer, no cookie). Purpose: security and
  abuse handling. Basis: legitimate interest. Retention: **up to 90 days, counted from the moment each line is
  written**, in our own copy. That bound is in place since D-94 (a line lives about 81 days) and a daily check on
  the host verifies it; the mechanism is in routing-locale section 6, and the bound and its check MUST hold while the
  Privacy text states the figure. The VPS provider's weekly image copies the host disk and may hold lines for the
  provider's own retention, outside this site's control. It is read only on the host and is never exported or used for analytics. On the Support page the query string of a
  donor's return carries Mercado Pago identifiers, so a line can tie an address to a payment (donations contract
  section 7.5). **The Privacy text, from version 2.0 on, MUST say this, with the figure ("up to 90 days") and the provider's
  image, and MUST NOT say that no access log is kept.** It also says that a removal request does not reach these
  lines, which expire by age. The earlier rule that no text or contract may state a retention period for access logs
  is withdrawn. Version 1.0 was written under D-20 alone; version 1.1 (D-93) already declared the host proxy access
  log, and version 2.0 (D-108, approved by the owner) carries the launch wording covering the donation routes above;
  versions 3.0 and 3.1 (3.1 in force since site 1.4.0) keep it in items 3, 7 and 10.
  D-20 was decided by the owner, and a legal review of the log-keeping obligations that may apply to the site (Marco Civil da Internet) is to be done before
  donations open (D-28; depends on the owner).
- Cloudflare, as processor of the connection, keeps its own records outside this site's control; the Privacy text
  names it and says so plainly without describing its internals (D-91). The proxy on the host is not such a third
  party: its log is ours and is the one described above.
- Content requirements for the drafter (the drafter is not the architect and the owner is not a lawyer, so Regente
  explains in plain language): contacts, forum Goiânia-GO, LGPD and Marco Civil da Internet, what the site collects (no
  accounts, no forms, no cookies set by the site; the access log of the host proxy described above), Cloudflare as processor of the
  connection (CDN, country detection at the edge for the language redirect, Web Analytics on the pages that carry it),
  a generic clause that external services linked from the site have their own terms and privacy policies, how to ask
  for removal of personal data, and the team member consent and the public git history notice.
- **The legal text does not name WhatsApp** (Regente ruling). The two locales carry identical content and WhatsApp
  appears only in pt-BR (C-1), so any WhatsApp mention would break one of the two rules. External services are
  covered by the generic clause above; Discord may be named because it is offered in both locales. The C-1 scan
  covers `src/content/legal/**` and, in the built legal pages of both locales, the `<main>` element only: the legal
  text itself, not the shared site footer or header, which the pt-BR pages may use to list WhatsApp. The en-US pages
  stay covered whole by the en-US rule below.
- **Controller identification (D-23).** The controller is the owner as a natural person. The Privacy text shows the
  legal name and a contact e-mail address **only**; the owner supplies both in the pull request for the text, and the
  legal name may differ from the public name used elsewhere on the site. The **tax identification is never written in
  the repository, in a note or in a message, and the text does not print it.** Publishing the Privacy page waits for
  the owner to supply the name and the e-mail (depends on the owner).
- **No payments at launch (D-28).** The Privacy and Terms texts at launch do not describe donations, a payment
  provider or payment data, because the site neither receives money nor offers a way to send it. The later donation
  contract updates both texts, with a new `version` and `effectiveDate`, before donations open (the build refuses
  `donations.status: open` until `PENDING.legalPages` is false).
- Cloudflare Web Analytics is described as cookieless by Cloudflare; the drafter confirms the statement against
  Cloudflare's current documentation before publishing (not verified here).
- JSON-LD and any other JSON embedded in HTML is serialized with `<`, `>`, `&`, U+2028 and U+2029 escaped; a fixture
  test with such characters in a field proves the output cannot close the script element.

## 12. Build and CI checks (summary)

| Check | Fails build | Ref |
|---|---|---|
| Zod validation of every file above | yes | all |
| `Localized` complete, `audience` keys exact, `pt-br`/`en-us` message type parity and placeholder parity | yes | C-3 |
| Route keys exist in both locales | yes | C-3 |
| Team consent rules, empty collections not rendered | yes | C-4 |
| WhatsApp absent from en-US output, `llms.txt`, root page **and from the legal Markdown and the `<main>` element of the built legal pages in both locales** (the legal text, not the shared footer, which lists WhatsApp in pt-BR; en-US pages are scanned whole by the en-US rule; scope otherwise unchanged by D-41); no join button `href` other than the gate page of its locale (`links.discord` may still be printed as text, never as a button target); in `dist/` the invite URL appears only in `pt-br/discord/index.html` and `en-us/discord/index.html`, only with the configured code, once per page. **Terms URL exception:** the exact string `https://discord.com/terms` (rule 5, section 14) is accepted only as text content, never inside an attribute, only in the two gate pages, and at most once per page; it is rejected in any attribute and on every other page, and every other Discord URL on any page still fails; the WhatsApp community URL appears in `dist/` only in `pt-br/discord/index.html`, only once, only as `join-channels.yaml` defines it, and no WhatsApp reference there sits in the `<head>`; `dist/discord/index.html` (the chooser) holds no invite, no WhatsApp reference and no rules text | yes | C-1 |
| Gate pages and chooser structure (D-41, D-78): `pt-br/discord/index.html` has `<html lang="pt-BR">` and `en-us/discord/index.html` has `<html lang="en-US">`; each has exactly one gate group (one checkbox with no `name`, `autocomplete="off"` and a matching `<label for>`, followed by that page's join links); the en-US page has the Discord link and no WhatsApp, the pt-BR page has the Discord and the WhatsApp link; no `<script>`, `<form>`, `<noscript>`, `style=` or `http-equiv="refresh"`; `noindex`; own canonical and reciprocal `hreflang`; rules text and `updatedOn` rendered from `community-rules.yaml` in the page's language; both pages absent from the sitemap. `dist/discord/index.html` (the chooser): `<html lang="en-US">`, `noindex`, exactly two links to `/pt-br/discord/` and `/en-us/discord/` each with its own `lang`, no script and none of the contents listed in the row above. Blocking from the PR that builds the pages: until then it only warns through `PENDING.discordPage` ([deploy](deploy.md)) | yes | C-1, C-5 |
| Legal parity (ids, version, effective date) | yes | C-3 |
| No inline executable script or `style=` in built HTML; inline `ld+json` allowed | yes | C-5 |
| `hreflang` reciprocity, sitemap content, canonical present | yes | C-5 |
| Images: metadata absent (backstop; the primary control is the pre-commit step), size, alt | yes | privacy |
| Team: opaque ids, scope rules, `dist` person markers and team images only from validated entries | yes | C-4, privacy |
| Support: strict keys, `donations.status` is `not-open` or `open` (open refused while the legal texts are pending), cents, derived totals, `verified` present, required messages (`support.donations.notOpen`, `support.goal.reached`, `support.progress.criterion`), payment guard on sources and `dist/` (section 10) | yes | money |
| Legal Markdown has no raw HTML; JSON-LD escaping fixtures | yes | security |
| `verify-links`: external URLs answer, repos public (network job) | yes in CI, not in local build | C-2 |
| Stale `whatsapp.asOf`, `verified.on`, `reviewOn`; the words "Pix" or "Mercado Pago" in page text | warning | review |

## 13. Open questions (content, none blocks implementation)

1. Donations (gateway, transparency panel, ledger): **not a launch question**. A later contract after the site launches
   (D-28); it also takes the accountant guidance and the legal review (D-26).
2. Xeon parts, prices, what was bought, photos (owner).
3. Team: members, nicknames, roles and consent records (owner).
4. Projects list and statuses for each of the Empire projects (owner confirms; EmpireBot and EmpireHub are not live).
5. Publish game server addresses? Default no.
6. GitHub activity as a credibility item: source not decided (build-time public data or static).
7. Year the community started and its purpose text (owner is writing).
8. The community rules text in both languages for `community-rules.yaml` (the text valid on 2025-02-27; the en-US
   version is owner or Bússola content, never invented here). The rules cannot name WhatsApp (section 14); if the
   owner's text does, Regente decides where that wording goes.
9. Depends on the owner: legal name and contact e-mail for the Privacy page (section 11, D-23); withdrawal deadlines
   (9.1); confirming the approved invite code (section 4); strong authentication on the accounts involved; the legal review
   of log obligations before donations open.

## 14. `community-rules.yaml` (D-41)

The text and the date shown on the `/discord` page ([routing-locale](routing-locale.md)). One document, optional until
the owner supplies the rules (the page is not built without it, so `PENDING.discordPage` stays true), validated whenever
the file exists, and **required once that flag is false**. It is the **one source** of the rules text and of the "last
updated" date; no other file holds either.

```yaml
updatedOn: 2025-02-27                     # IsoDate; when the rules text last changed (shown on /discord, formatted per locale)
intro: { pt-br: ..., en-us: ... }         # optional, max 400
rules:                                    # 1 to 40 entries, shown in file order
  - id: respect                           # Id, unique, never renamed
    title: { pt-br: ..., en-us: ... }     # max 80
    body: { pt-br: ..., en-us: ... }      # max 600; a newline is a line break, not markup
closing: { pt-br: ..., en-us: ... }       # optional, max 200; the final sentence of the rules (copy key rules.closing)
```

- Strict keys. `Localized` on every text, so a missing translation fails the build (C-3). Plain text only (`Text`
  rule, no markup): the page renders it as text, never as HTML.
- **Plain-text address.** A rule may carry an address inside its `body` (rule 5 carries `https://discord.com/terms`).
  It is text: there is no `url` field, the page renders no link or autolink for it, and it is not in an `href`. It is
  written exactly as `https://discord.com/terms`, with no trailing punctuation (the scan's URL match would take a
  trailing character into the URL and fail the page). The Discord URL scan accepts it under the **Terms URL
  exception** of the section 12 C-1 row (text only, `/discord` only); any other Discord URL in the rules text fails the
  build. The `src/` invite search of section 4 matches invite URLs only, so this address does not trigger it.
- **No text names WhatsApp, in either locale** (a schema refinement), for the reason the legal text does not
  (section 11): the two locales carry identical content and WhatsApp appears only in pt-BR (C-1).
- `updatedOn` changes only when the rules text changes, in the same pull request. The page shows this date, not a build
  date. It is the date of the rules, and the project does not claim it is verified against the server's own rules
  channel; the owner is the source for both.
- The page shows the date because this section says so (section 2: other dates are shown only where a section says
  so). A stale-date warning is not defined: an old date is normal for rules that rarely change.
