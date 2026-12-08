// Rules of the payment-page monitor (Donations contract phase 3, G6 and G7; Threat Model P3-GW, PC-R3 to PC-R7). Node built-ins only.
// Everything printed is a fixed finding word plus an id from our own baseline: never page text, a header value or a URL of the answer.
import { createHash } from 'node:crypto';

export const ORIGIN = 'https://pay.empirecommunity.org';
// Every 200 variant of the baseline says what each of these must be: an exact value, or null for "not sent".
export const PINNED_HEADERS = ['content-security-policy', 'content-security-policy-report-only', 'permissions-policy', 'cache-control',
  'referrer-policy', 'x-content-type-options', 'strict-transport-security', 'x-robots-tag', 'content-type'] as const;

export interface Script { src: string; integrity: string | null }
/** What a reviewer can read about a page: its script files in order, and how much script is anything else (always 0 in a baseline). */
export interface Facts { scripts: Script[]; inline: number }
export interface Variant { status: number; headers?: Record<string, string | null>; bodySha256?: string; scripts?: Script[]; inline?: number; assets?: Record<string, string> }
export interface Target { id: string; path: string; accept: Variant[] }
export interface Baseline { targets: Target[] }
export interface Answer extends Facts { status: number; headers: Record<string, string>; bodySha256: string; oversized?: boolean }
/** `error`: the monitor itself failed on this target for a reason that is not the network. Judged as a page change. */
export interface Observation { id: string; page?: Answer; assets?: Record<string, Answer>; error?: boolean }

const HASH = /^[0-9a-f]{64}$/;
const ID = /^[a-z0-9-]{1,40}$/;
const PATH = /^\/(?!\/)[A-Za-z0-9._~/-]{0,200}$/;

/** The reviewed baseline, or an error: an empty or loose baseline never passes. */
export function parseBaseline(text: string): Baseline {
  const data = JSON.parse(text) as Baseline;
  const bad = (): never => { throw new Error('invalid baseline'); };
  if (!Array.isArray(data.targets) || data.targets.length === 0) bad();
  for (const target of data.targets) {
    if (!ID.test(target.id) || !PATH.test(target.path) || !Array.isArray(target.accept) || target.accept.length === 0) bad();
    for (const variant of target.accept) {
      if (variant.status === 404) continue;
      if (variant.status !== 200 || !HASH.test(variant.bodySha256 ?? '')) bad();
      if (variant.inline !== 0 || !Array.isArray(variant.scripts)) bad();
      for (const script of variant.scripts ?? []) if (typeof script?.src !== 'string' || script.src === '' || (script.integrity !== null && typeof script.integrity !== 'string')) bad();
      if (PINNED_HEADERS.some((name) => variant.headers?.[name] === undefined)) bad();
      for (const [path, hash] of Object.entries(variant.assets ?? {})) if (!PATH.test(path) || !HASH.test(hash)) bad();
    }
  }
  if (new Set(data.targets.map((target) => target.id)).size !== data.targets.length) bad();
  return data;
}

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const SCRIPT_ELEMENT = /^<script((?:\s+[a-z][a-z0-9-]*(?:="[^"<>]*")?)*)\s*><\/script>/;
const ATTRIBUTE = /\s+([a-z][a-z0-9-]*)(?:="([^"<>]*)")?/g;

/**
 * Not an HTML parser, and strict on purpose: **every** `<script` in the bytes (comments included) must be an empty element with one
 * `src` in the plain form, or it counts as inline. Event handler attributes, `javascript:` and a body that is not plain UTF-8 count too.
 * A script element cannot be written without those characters, so a page cannot carry one the list does not show.
 */
export function pageFacts(bytes: Uint8Array): Facts {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return { scripts: [], inline: 1 }; }
  if (text.includes('\u0000')) return { scripts: [], inline: 1 };
  const scripts: Script[] = [];
  let inline = (text.match(/[\s/"']on[a-z]+\s*=|javascript:/gi) ?? []).length;
  for (const found of text.matchAll(/<script/gi)) {
    const element = SCRIPT_ELEMENT.exec(text.slice(found.index));
    const attributes = [...(element?.[1] ?? '').matchAll(ATTRIBUTE)].map((match) => [match[1]!, match[2] ?? ''] as const);
    const names = attributes.map(([name]) => name);
    const src = attributes.find(([name]) => name === 'src')?.[1];
    if (element === null || !src || new Set(names).size !== names.length) { inline += 1; continue; }
    scripts.push({ src, integrity: attributes.find(([name]) => name === 'integrity')?.[1] ?? null });
  }
  return { scripts, inline };
}

/** The kind of a transient failure (PC-R5), or undefined for an answer the page-change step can judge. */
export function reachProblem(answer: Answer): 'edge-challenge' | 'unreachable' | undefined {
  if (answer.headers['cf-mitigated'] !== undefined || answer.status === 403 || answer.status === 429) return 'edge-challenge';
  if (answer.status >= 500) return 'unreachable';
  return undefined;
}

function variantFindings(target: Target, variant: Variant, seen: Observation): string[] {
  const found: string[] = [];
  if (seen.page?.status !== variant.status) return [`${target.id} status`];
  if (variant.status !== 200) return found;
  for (const name of PINNED_HEADERS) if ((seen.page.headers[name] ?? null) !== variant.headers?.[name]) found.push(`${target.id} header ${name}`);
  if (seen.page.bodySha256 !== variant.bodySha256) found.push(`${target.id} body`);
  const listed = (scripts: readonly Script[]) => JSON.stringify(scripts.map((script) => [script.src, script.integrity]));
  if (listed(seen.page.scripts) !== listed(variant.scripts ?? [])) found.push(`${target.id} scripts`);
  if (seen.page.inline !== 0) found.push(`${target.id} inline`);
  Object.entries(variant.assets ?? {}).forEach(([path, hash], index) => {
    const asset = seen.assets?.[path];
    if (asset?.status !== 200 || asset.bodySha256 !== hash) found.push(`${target.id} asset ${index + 1}`);
  });
  return found;
}

/** Page-change findings: none when one accepted variant matches in full (a release accepts old and new for a while). */
export function pageFindings(target: Target, seen: Observation): string[] {
  if (seen.error === true || seen.page === undefined) return [`${target.id} monitor-error`];
  if (seen.page.oversized === true || Object.values(seen.assets ?? {}).some((asset) => asset.oversized === true)) return [`${target.id} oversized`];
  const always: string[] = [];
  if (seen.page.headers['set-cookie'] !== undefined) always.push(`${target.id} cookie`);
  // The cache rule bypasses every path of this host: anything but these means the edge kept the page.
  if (!/^(|dynamic|bypass)$/i.test(seen.page.headers['cf-cache-status'] ?? '')) always.push(`${target.id} cached`);
  const perVariant = target.accept.map((variant) => variantFindings(target, variant, seen));
  const closest = perVariant.reduce((best, next) => (next.length < best.length ? next : best));
  return [...always, ...closest];
}
