// Post-build scans (docs/contracts/site-data.md section 12, routing-locale sections 4 and 5).
// Usage: node scripts/check-dist.ts [distDir]   (run from the repository root; Node 24 runs TypeScript natively)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { parse } from 'yaml';
import { parseEntryList } from '../src/lib/yaml-entries.ts';
import { formatRulesDate, inviteUrl } from '../src/lib/community-rules.ts';
import { CommunityRulesSchema } from '../src/schemas/community-rules.ts';
import { ReceivedPartSchema } from '../src/schemas/support.ts';
import { TeamMemberSchema } from '../src/schemas/team.ts';
import { assertSupportersAllowed, supporterMarker } from '../src/lib/support-rules.ts';
import {
  FIXTURE_MARK, analyticsBeacon, discordChooser, internalDiscordLinks, discordLinks, discordPage, gateCss, hasEffectiveDate, legalMarkdownHtml, legalVersion, headerLogoLink, hreflangReciprocity, htmlLang, inlineExecutable, languageSelector, mainContent, membersFallback, paymentGuard, paymentWords, personData,
  staleDates, whatsappAbsent, whatsappInviteLink,
  type Finding,
} from './lib/dist-checks.ts';
import { contributePage, donationsBlockElsewhere, formPage, ledgerPage, monthlyClosed, reservedDonationsPath, supportOnlyPage, supportStatus } from './lib/donations-checks.ts';
import { PENDING } from './lib/pending.ts';
import { LOCALES, MONEY_PAGES, routePath, slugOf, type Locale } from '../src/lib/routes.ts';

const distDir = process.argv[2] ?? 'dist';
const ORIGIN = 'https://empirecommunity.org';
const TEXT_EXTENSIONS = /\.(html|txt|xml|json|webmanifest|js|svg)$/;
const LEGAL_SLUGS = ['terms-of-service', 'privacy-policy'];

const findings: Finding[] = [];
const add = (...items: Finding[]) => findings.push(...items);
const pending = (isPending: boolean, file: string, message: string): Finding => ({
  level: isPending ? 'warning' : 'error',
  file,
  message: isPending ? `${message} (pending in the scaffold, see scripts/lib/pending.ts)` : message,
});

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split('\\').join('/'));
}
const read = (dir: string, rel: string) => readFileSync(join(dir, rel), 'utf8');

if (!existsSync(distDir)) {
  console.error(`::error::${distDir}/ does not exist; run the build first.`);
  process.exit(1);
}

const site = parse(read('src/data', 'site.yaml')) as { contact?: Record<string, string>; discord?: { inviteCode?: string }; analytics?: { webAnalyticsToken?: string } };
const allowedEmails = new Set(Object.values(site.contact ?? {}).map((email) => email.toLowerCase()));
const inviteCode = site.discord?.inviteCode;
const webAnalyticsToken = site.analytics?.webAnalyticsToken;
if (webAnalyticsToken === undefined || webAnalyticsToken === '') {
  console.log('::error file=src/data/site.yaml::analytics.webAnalyticsToken is not set in src/data/site.yaml: the Web Analytics beacon cannot be checked (D-52)');
  process.exitCode = 1;
}
// Only `analyticsBeacon` gets the empty fallback; the error above already fails the run.
const beaconToken = webAnalyticsToken ?? '';

const files = listFiles(distDir);
const htmlFiles = files.filter((file) => file.endsWith('.html'));
const localePages = htmlFiles.filter((file) => /^(pt-br|en-us)\//.test(file) && file.endsWith('/index.html'));

// Brand set (D-40, D-42): the files the head links and the Open Graph image point to are built.
for (const file of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'og-image.png']) {
  if (!files.includes(file)) add({ level: 'error', file, message: 'brand file is not built (public/)' });
}

// C-3: the same pages exist in both locales.
const stripLocale = (file: string) => file.replace(/^(pt-br|en-us)\//, '');
for (const locale of ['pt-br', 'en-us']) {
  const other = locale === 'pt-br' ? 'en-us' : 'pt-br';
  const have = new Set(localePages.filter((f) => f.startsWith(`${other}/`)).map(stripLocale));
  for (const page of localePages.filter((f) => f.startsWith(`${locale}/`))) {
    if (!have.has(stripLocale(page))) add({ level: 'error', file: page, message: `no ${other} counterpart (C-3)` });
  }
}

// C-5: no inline executable script or style; hreflang reciprocity and canonical on locale pages.
for (const file of htmlFiles) add(...inlineExecutable(read(distDir, file), file));
const pageMap = new Map(localePages.map((file) => [`/${file.replace(/index\.html$/, '')}`, read(distDir, file)] as const));
// x-default of the home pages is the root chooser page (not a locale page, so no reciprocity is asked of it).
add(...hreflangReciprocity(pageMap, ORIGIN, new Set(files.includes('index.html') ? ['/'] : [])));

// WCAG 3.1.1 and the language selector (routing-locale sections 1 to 3): locale pages carry their locale and a selector
// to the equivalent page; the chooser, the 404 and /discord are en-US.
for (const file of localePages) {
  const [locale, ...rest] = file.replace(/index\.html$/, '').split('/');
  const html = read(distDir, file);
  add(...htmlLang(html, file, locale === 'pt-br' ? 'pt-BR' : 'en-US'));
  add(...languageSelector(html, file, locale === 'pt-br' ? 'pt-br' : 'en-us', rest.join('/')));
  add(...headerLogoLink(html, file, `/${locale}/`));
}
if (!files.includes('404.html')) add({ level: 'error', file: '404.html', message: 'the 404 page is not built' });
for (const file of ['index.html', '404.html', 'discord/index.html'].filter((f) => files.includes(f))) {
  const html = read(distDir, file);
  add(...htmlLang(html, file, 'en-US'));
  add(...headerLogoLink(html, file, '/'));
}

// C-1: WhatsApp absent from en-US output, llms.txt, the root page and the legal pages of both locales.
const whatsappScope = files.filter(
  (file) => file.startsWith('en-us/') || file === 'llms.txt' || file === 'index.html' || file === 'discord/index.html' ||
    LEGAL_SLUGS.some((slug) => file.startsWith(`pt-br/${slug}/`)),
);
// The pt-BR legal pages are scanned on their own text (<main>): the pt-BR footer, shared on every page, lists WhatsApp.
for (const file of whatsappScope) {
  const html = read(distDir, file);
  add(...whatsappAbsent(file.startsWith('pt-br/') ? mainContent(html) : html, file));
}
for (const file of listFiles('src/content/legal')) add(...whatsappAbsent(read('src/content/legal', file), `src/content/legal/${file}`));

// D-41: the WhatsApp community link is read only by the /discord page.
// Stylesheets are scanned here too (a URL in `content:` or `url()` would publish the link); the other scans keep TEXT_EXTENSIONS.
for (const file of files.filter((f) => TEXT_EXTENSIONS.test(f) || f.endsWith('.css'))) {
  add(...whatsappInviteLink(read(distDir, file), file, file === 'pt-br/discord/index.html'));
}

// C-4: personal data of team.yaml appears only inside validated person blocks.
// Same list parser and schema as the `team` collection, so a non-list or a bad entry fails naming the file.
const TEAM_FILE = 'src/data/team.yaml';
const team = parseEntryList(read('src/data', 'team.yaml'), TEAM_FILE).map((entry) => {
  const result = TeamMemberSchema.safeParse(entry);
  if (!result.success) throw new Error(`${TEAM_FILE}: entry "${entry.id}" is invalid: ${result.error.message}`);
  return result.data;
});
// Supporters named on received parts are held to the same marker rule and yearly consent review (site-data section 10).
// `CHECK_DIST_SUPPORT_DATA` points the run at another support data file. It is a TEST HOOK for the spawn tests in
// tests/dist-checks.test.ts (donations gate, supporters), and it is never set in a workflow or a script: a release run reads
// the repository file. Unset, the run reads `src/data/support.yaml`.
const supportDataFile = process.env.CHECK_DIST_SUPPORT_DATA ?? 'src/data/support.yaml';
const { receivedParts } = (parse(readFileSync(supportDataFile, 'utf8')) ?? {}) as { receivedParts?: unknown };
const received = ReceivedPartSchema.array().parse(receivedParts ?? []);
const supporters = received.flatMap(({ id, supporter }) =>
  supporter === undefined ? [] : [{ id: supporterMarker(id), nickname: supporter.nickname, reviewOn: supporter.consent.reviewOn }]);
const people = [
  ...team.map((person) => ({
    id: person.id,
    names: [person.name, person.nickname].filter((name): name is string => typeof name === 'string' && name !== ''),
  })),
  ...supporters.map((supporter) => ({ id: supporter.id, names: [supporter.nickname] })),
];
for (const file of files.filter((f) => TEXT_EXTENSIONS.test(f))) add(...personData(read(distDir, file), file, people));

// Stale dates only warn (site-data section 12).
const dateOf = (text: string, ...path: string[]): string | undefined => {
  let node: unknown = parse(text);
  for (const key of path) node = typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[key] : undefined;
  return typeof node === 'string' ? node : undefined;
};
add(...staleDates({
  whatsappAsOf: dateOf(read('src/data', 'community.yaml'), 'whatsapp', 'asOf'),
  supportVerifiedOn: dateOf(read('src/data', 'support.yaml'), 'verified', 'on'),
  reviewOns: [
    ...team.map((person) => ({ id: person.id, on: person.consent.reviewOn })),
    ...supporters.map((supporter) => ({ id: supporter.id, on: supporter.reviewOn, file: 'src/data/support.yaml' })),
  ],
}, new Date()));

// D-78: localized rules gates, plus a neutral chooser at the public address.
const gateFiles = new Map<string, Locale>(LOCALES.map((locale) => [`${routePath(locale, 'discord').slice(1)}index.html`, locale] as const));
const rulesResult = CommunityRulesSchema.safeParse(parse(read('src/data', 'community-rules.yaml')));
if (!rulesResult.success) throw new Error(`src/data/community-rules.yaml is invalid: ${rulesResult.error.message}`);
const rules = rulesResult.data;
const channels = parse(read('src/data', 'join-channels.yaml')) as { id: string; url?: string }[];
const whatsappUrl = channels.find((channel) => channel.id === 'whatsapp')?.url ?? '';
for (const file of [...gateFiles.keys(), 'discord/index.html']) {
  if (!files.includes(file)) add(pending(PENDING.discordPage, file, 'the gate page or chooser is not built'));
}
for (const file of htmlFiles) {
  const locale = gateFiles.get(file);
  const html = read(distDir, file);
  if (locale && inviteCode === undefined) add(pending(PENDING.discordPage, 'src/data/site.yaml', 'discord.inviteCode is not set'));
  else add(...discordLinks(html, file, inviteCode ?? '', locale !== undefined));
  if (/^(pt-br|en-us)\//.test(file)) add(...internalDiscordLinks(html, file, file.startsWith('pt-br/') ? 'pt-br' : 'en-us'));
  if (locale && inviteCode !== undefined) {
    add(...discordPage(html, file, {
      locale, inviteUrl: inviteUrl(inviteCode), whatsappUrl, date: formatRulesDate(rules.updatedOn, locale),
      rules: rules.rules.map((rule) => ({ title: rule.title[locale], body: rule.body[locale] })),
      closing: rules.closing?.[locale],
    }));
    const stylesheets = [...html.matchAll(/<link\b[^>]*>/gi)]
      .filter((tag) => /\brel=["']?stylesheet\b/i.test(tag[0]))
      .flatMap((tag) => /\bhref=["']?\/([^"'\s>?#]+\.css)/i.exec(tag[0])?.[1] ?? [])
      .filter((href) => files.includes(href));
    if (stylesheets.length === 0) add({ level: 'error', file, message: 'no built stylesheet linked for gate CSS validation' });
    else add(...gateCss(stylesheets.map((href) => read(distDir, href)).join('\n'), stylesheets.join(', ')));
  }
}
if (files.includes('discord/index.html')) {
  add(...discordChooser(read(distDir, 'discord/index.html'), 'discord/index.html', rules.rules.flatMap((rule) => LOCALES.flatMap((locale) => [rule.title[locale], rule.body[locale]]))));
}
// Invite values and the WhatsApp group have one source each; generated URLs must never be copied elsewhere.
for (const dir of ['src', 'scripts']) {
  for (const file of listFiles(dir).filter((name) => /\.(?:astro|ts|js|json|yaml|md|css)$/.test(name))) {
    const path = `${dir}/${file}`;
    const text = read(dir, file);
    if (path !== 'src/data/site.yaml' && inviteCode && text.includes(inviteCode)) add({ level: 'error', file: path, message: 'copied Discord invite code outside site.yaml' });
    if (path !== 'src/data/join-channels.yaml' && whatsappUrl && text.includes(whatsappUrl)) add({ level: 'error', file: path, message: 'copied WhatsApp community URL outside join-channels.yaml' });
  }
}

// D-52: the Web Analytics beacon on every locale page except the money pages and the gate, and on no other page (root
// chooser, 404, /discord).
const noBeacon = new RegExp(`^(pt-br|en-us)/(?:${[...MONEY_PAGES, 'discord' as const].map(slugOf).join('|')})/`);
for (const file of htmlFiles) {
  const expected = localePages.includes(file) && !noBeacon.test(file);
  add(...analyticsBeacon(read(distDir, file), file, expected, beaconToken));
}

// D-28, P2-09: the form pages carry one donations block in the state the site data asks for (`not-open` until the opening,
// P2-12; `open` is the form that posts to the donations service, in the shape `donations.openPhases` asks for: the phase 2 form,
// path A of phase 3, or that with the two monthly forms of phase b); contribute, support, transparency and planning have their
// own rules (site-data 10.1); the payment guard runs on dist/ and on the content sources.
// A pending flag counts unless it is exactly false (the same reading as the release guard); the parameter type is widened so the
// flag is not narrowed to its current literal.
const stillPending = (flag: boolean): boolean => flag !== false;
// Path A (`donations.openPhases: [a]`) needs Terms and Privacy at `PATH_A_LEGAL_VERSION` in both locales, and `[a, b]` at
// `PATH_B_LEGAL_VERSION` (scripts/lib/donations-checks.ts): the four front matter versions, read here.
const legalVersions = (['pt-br', 'en-us'] as const).flatMap((locale) => (['terms', 'privacy'] as const).map((key) => {
  const source = `src/content/legal/${locale}/${slugOf(key)}.md`;
  return existsSync(source) ? legalVersion(readFileSync(source, 'utf8')) : undefined;
}));
// The supporter name gate of the page loader, held here too: Privacy 3.1 in both locales (site-data section 10). The list
// above is terms then privacy per locale, so the two Privacy versions are at 1 and 3.
try {
  assertSupportersAllowed(received, [legalVersions[1], legalVersions[3]]);
} catch (error) {
  add({ level: 'error', file: 'src/data/support.yaml', message: (error as Error).message });
}
const supportStatusResult = supportStatus(parse(readFileSync(supportDataFile, 'utf8')), stillPending(PENDING.legalPages), legalVersions);
add(...supportStatusResult.findings);
const donationsStatus = supportStatusResult.status;
const moneyFiles = new Set<string>();
const open = donationsStatus === 'open';
for (const locale of LOCALES) {
  const messages = JSON.parse(read('src/i18n/messages', `${locale}.json`)) as Record<string, string>;
  const notOpenMessage = messages['support.donations.notOpen'] ?? '';
  const shape = supportStatusResult.shape;
  for (const key of MONEY_PAGES) {
    const file = `${routePath(locale, key).slice(1)}index.html`;
    moneyFiles.add(file);
    if (!files.includes(file)) {
      add({ level: 'error', file, message: `the ${key} page is not built` });
      continue;
    }
    const html = read(distDir, file);
    const expected = { status: open ? ('open' as const) : ('not-open' as const), notOpenMessage, locale, ...(shape === undefined ? {} : { shape }) };
    if (key === 'contribute-form') add(...formPage(html, file, expected));
    else if (key === 'contribute') add(...contributePage(html, file, expected));
    else if (key === 'support') add(...supportOnlyPage(html, file, open, supportStatusResult.portalUrl));
    else add(...ledgerPage(html, file, open));
  }
}
// `/donations/` belongs to the donations service (routing-locale, reserved paths): the site builds nothing under it.
add(...reservedDonationsPath(files));
for (const file of htmlFiles.filter((f) => !moneyFiles.has(f))) add(...donationsBlockElsewhere(read(distDir, file), file));
// The customer portal address is allowed in two places only (site-data 10.2): its key of support.yaml and the one link on Support.
const { portalUrl } = supportStatusResult;
const supportPages: ReadonlySet<string> = new Set(LOCALES.map((locale) => `${routePath(locale, 'support').slice(1)}index.html`));
const portalLink = (file: string): string | RegExp | undefined => {
  if (portalUrl === undefined) return undefined;
  if (supportPages.has(file)) return `href="${portalUrl}"`;
  // `PORTAL_URL` leaves only `.` as a pattern character in the address.
  return file === 'src/data/support.yaml' ? new RegExp(`^[ \\t]+portalUrl: (["']?)${portalUrl.replaceAll('.', '\\.')}\\1[ \\t]*$`, 'm') : undefined;
};
const openedMonthly = supportStatusResult.shape === 'path-b';
for (const file of htmlFiles) add(...monthlyClosed(read(distDir, file), file, { monthly: openedMonthly, portal: portalUrl !== undefined }));
// The open-forms fixture is scanned under another folder name; in `dist/`, the folder that ships, its sample link is a leak.
const ships = basename(resolve(distDir)) === 'dist';
for (const file of files.filter((f) => TEXT_EXTENSIONS.test(f))) {
  const text = read(distDir, file);
  if (ships && text.includes(FIXTURE_MARK)) add({ level: 'error', file, message: `the CI fixture value ${FIXTURE_MARK} is in the folder that ships` });
  add(...paymentGuard(text, file, allowedEmails, portalLink(file)));
  if (file.endsWith('.html')) add(...paymentWords(text, file));
}
for (const dir of ['src/data', 'src/content', 'src/i18n/messages']) {
  for (const file of listFiles(dir)) add(...paymentGuard(read(dir, file), `${dir}/${file}`, allowedEmails, portalLink(`${dir}/${file}`)));
}

// Legal pages (site-data section 11): the four pages need a built page, their Markdown text and, from the launch PR on, an
// `effectiveDate` (D-51: the launch date, the same in all four files). While `PENDING.legalPages` is true each gap only warns,
// which keeps the release guard shut; once it is false the same gaps are errors. The Markdown carries no raw HTML.
for (const locale of ['pt-br', 'en-us'] as const) {
  for (const key of ['terms', 'privacy'] as const) {
    const page = `${routePath(locale, key).slice(1)}index.html`;
    const source = `${locale}/${slugOf(key)}.md`;
    const sourcePath = `src/content/legal/${source}`;
    if (!files.includes(page)) add(pending(PENDING.legalPages, page, 'the legal page is not built'));
    if (!existsSync(sourcePath)) {
      add(pending(PENDING.legalPages, sourcePath, 'the legal text is missing, the page is a placeholder'));
      continue;
    }
    const markdown = read('src/content/legal', source);
    add(...legalMarkdownHtml(markdown, sourcePath));
    if (!hasEffectiveDate(markdown)) add(pending(PENDING.legalPages, sourcePath, 'effectiveDate is not set (the launch PR sets the launch date in all four files)'));
  }
}

// Origin fallback of the member count (members-json section 4).
if (!files.includes('data/members.json')) {
  add(pending(PENDING.membersFallback, 'data/members.json', 'the member-count fallback is not generated by the build'));
} else {
  add(...membersFallback(read(distDir, 'data/members.json'), 'data/members.json'));
}

// Discovery files (routing-locale section 5).
for (const file of ['sitemap-index.xml', 'sitemap-0.xml', 'robots.txt', 'llms.txt']) {
  if (!files.includes(file)) add(pending(PENDING.discoveryFiles, file, 'not built'));
}
if (files.includes('sitemap-0.xml')) {
  const sitemap = read(distDir, 'sitemap-0.xml');
  for (const url of [...pageMap.keys()].filter((path) => !LOCALES.some((locale) => path === routePath(locale, 'discord')))) {
    if (!sitemap.includes(`<loc>${ORIGIN}${url}</loc>`)) add({ level: 'error', file: 'sitemap-0.xml', message: `missing ${url}` });
  }
  for (const excluded of ['/', '/404.html', '/discord/', ...LOCALES.map((locale) => routePath(locale, 'discord'))]) {
    if (sitemap.includes(`<loc>${ORIGIN}${excluded}</loc>`)) add({ level: 'error', file: 'sitemap-0.xml', message: `must not list ${excluded}` });
  }
}
if (files.includes('robots.txt') && !read(distDir, 'robots.txt').includes(`Sitemap: ${ORIGIN}/sitemap-index.xml`)) {
  add({ level: 'error', file: 'robots.txt', message: 'missing the Sitemap line' });
}

if (files.includes('robots.txt')) {
  const robots = read(distDir, 'robots.txt');
  if (!/^User-agent: \*$/m.test(robots) || !/^Allow: \/$/m.test(robots)) add({ level: 'error', file: 'robots.txt', message: 'expected "User-agent: *" and "Allow: /"' });
  if (/^Disallow:/m.test(robots)) add({ level: 'error', file: 'robots.txt', message: 'nothing is disallowed (routing-locale section 5)' });
}
if (files.includes('llms.txt')) {
  // English file that links the en-US pages only (routing-locale section 5).
  for (const url of read(distDir, 'llms.txt').match(/https?:\/\/[^\s)]+/g) ?? []) {
    if (!url.startsWith(`${ORIGIN}/en-us/`) || url === `${ORIGIN}${routePath('en-us', 'discord')}`) add({ level: 'error', file: 'llms.txt', message: `links outside the en-US pages: ${url}` });
  }
}

for (const finding of findings) {
  console.log(`::${finding.level} file=${finding.file}::${finding.message}`);
}
const errors = findings.filter((f) => f.level === 'error').length;
const warnings = findings.length - errors;
console.log(`check-dist: ${files.length} files scanned, ${errors} error(s), ${warnings} warning(s).`);
process.exit(errors > 0 ? 1 : 0);
