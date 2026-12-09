// Single source of URLs (docs/contracts/routing-locale.md section 1). Nothing else hardcodes a path.

export const LOCALES = ['pt-br', 'en-us'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'pt-br';

/** `lang` attribute and hreflang values. */
export const HTML_LANG = { 'pt-br': 'pt-BR', 'en-us': 'en-US' } as const satisfies Readonly<Record<Locale, string>>;
/** Open Graph locale values. */
export const OG_LOCALE: Readonly<Record<Locale, string>> = { 'pt-br': 'pt_BR', 'en-us': 'en_US' };

export const ROUTE_KEYS = [
  'home',
  'projects',
  'game-servers',
  'join',
  'discord',
  'contribute',
  'contribute-form',
  'transparency',
  'planning',
  'support',
  'organization',
  'terms',
  'privacy',
] as const;
export type RouteKey = (typeof ROUTE_KEYS)[number];

/** The money group: the pages of the local nav. */
export const MONEY_GROUP = ['contribute', 'transparency', 'planning'] as const satisfies readonly RouteKey[];
/** The header marks `contribute` on the money group and on its form page, which is a step of Contribute and not a tab. */
export const CONTRIBUTE_SECTION: readonly RouteKey[] = [...MONEY_GROUP, 'contribute-form'];
/**
 * The money pages (routing-locale 1.1): no analytics beacon and no Referer. Privacy promises no statistics on the old
 * Support page, whose content now spans these, and `contribute` and `support` receive the gateway returns, with
 * identifiers in the address. Only `contribute-form` takes input (site-data 10.1).
 */
export const MONEY_PAGES: readonly RouteKey[] = [...CONTRIBUTE_SECTION, 'support'];

/** Slugs are English and identical in both locales; the home slug is empty. */
const SLUGS: Readonly<Record<RouteKey, string>> = {
  home: '',
  projects: 'projects',
  'game-servers': 'game-servers',
  join: 'join',
  discord: 'discord',
  contribute: 'contribute',
  // A step of Contribute, so its slug sits under it (routing-locale 1.2: two segments are allowed).
  'contribute-form': 'contribute/form',
  transparency: 'transparency',
  planning: 'planning',
  support: 'support',
  organization: 'organization',
  terms: 'terms-of-service',
  privacy: 'privacy-policy',
};

export type InnerRouteKey = Exclude<RouteKey, 'home'>;
export const INNER_ROUTE_KEYS = ROUTE_KEYS.filter((key): key is InnerRouteKey => key !== 'home');

/** The member-count JSON: the origin fallback built by the site, and what the browser asks first (members-json section 3). */
export const MEMBERS_JSON_PATH = '/data/members.json';

export function slugOf(key: RouteKey): string {
  return SLUGS[key];
}

export function routeKeyFromSlug(slug: string): InnerRouteKey | undefined {
  return INNER_ROUTE_KEYS.find((key) => SLUGS[key] === slug);
}

/** Path with leading and trailing slash, for example `/pt-br/projects/`. */
export function routePath(locale: Locale, key: RouteKey): string {
  const slug = SLUGS[key];
  return slug === '' ? `/${locale}/` : `/${locale}/${slug}/`;
}

/** Reciprocal alternates for a route, one per locale (itself included). */
export function alternates(key: RouteKey): { locale: Locale; hreflang: string; path: string }[] {
  return LOCALES.map((locale) => ({ locale, hreflang: HTML_LANG[locale], path: routePath(locale, key) }));
}

/**
 * `x-default`: the root on the two home pages, the en-US page on inner pages
 * (everyone who is not Brazilian is served English, D-15).
 */
export function xDefaultPath(key: RouteKey): string {
  return key === 'home' ? '/' : routePath('en-us', key);
}

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** Discovery lists locale pages except the noindex Discord gate (D-78). */
export function isSitemapPath(path: string): boolean {
  return LOCALES.some((locale) => path.startsWith(routePath(locale, 'home')) && path !== routePath(locale, 'discord'));
}
