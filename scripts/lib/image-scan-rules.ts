// Decision rules of the image vulnerability scan (D-98). Pure: the report of the scanner (Grype JSON), the committed ignore
// file and today's date go in, the verdict and the markdown summary come out. The workflow step only runs the scanner and this file.
// A finding blocks when its severity is High or Critical AND a fixed version exists AND no valid ignore entry covers it.
// Unfixed findings are listed, never blocking. An ignore entry that is malformed or expired is itself a failure (fail closed).

export interface IgnoreEntry {
  readonly id: string;
  readonly package?: string;
  readonly reason: string;
  readonly expires: string;
}

// A triaged unfixed id (B-IMG3): ids only, the triage itself lives in the private backlog entry named by ref.
export interface TriageEntry {
  readonly id: string;
  // The Debian source package the triage is about (one entry covers all binary packages of that source): a triage is about one copy
  // of the code, so the same id on another package (the app's own bundled SQLite, say) is not triaged by it.
  readonly package: string;
  readonly ref: string;
  readonly review: string;
}

export interface Finding {
  readonly id: string;
  readonly aliases: readonly string[];
  readonly severity: string;
  readonly fixState: string;
  readonly fixVersions: readonly string[];
  readonly packageName: string;
  readonly packageVersion: string;
  readonly source: string;
}

export interface Verdict {
  readonly blocking: readonly Finding[];
  readonly ignored: readonly { readonly finding: Finding; readonly entry: IgnoreEntry }[];
  readonly unfixedHigh: readonly Finding[];
  readonly untriaged: readonly Finding[];
  readonly unusedTriage: readonly TriageEntry[];
  readonly counts: Readonly<Record<string, number>>;
  readonly unusedEntries: readonly IgnoreEntry[];
  readonly problems: readonly string[];
  readonly distro: string;
  readonly dbBuilt: string;
}

// An entry never silences a finding for longer than this, so a decision is revisited.
export const MAX_IGNORE_DAYS = 90;
const DAY_MS = 86_400_000;
const GATED = new Set(['high', 'critical']);
// The scanner's own limit is five days; the rules judge it too, so a configuration cannot switch the bound off.
export const MAX_DB_AGE_DAYS = 5;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function dayNumber(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return null;
  return ms / DAY_MS;
}

export function parseIgnoreFile(raw: unknown, today: string): { entries: IgnoreEntry[]; problems: string[] } {
  const problems: string[] = [];
  const entries: IgnoreEntry[] = [];
  const todayNumber = dayNumber(today);
  if (!isRecord(raw) || !Array.isArray(raw.ignore) || todayNumber === null) {
    return { entries, problems: ['ignore file must be {"ignore": [ ... ]}'] };
  }
  raw.ignore.forEach((item: unknown, index: number) => {
    const label = `ignore entry ${index + 1}`;
    if (!isRecord(item)) return void problems.push(`${label} is not an object`);
    const id = text(item.id);
    const reason = text(item.reason).trim();
    const expires = text(item.expires);
    const pkg = item.package === undefined ? undefined : text(item.package);
    const expiresNumber = dayNumber(expires);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(id)) return void problems.push(`${label} has no valid vulnerability id`);
    if (reason.length < 15) return void problems.push(`${label} (${id}) needs a reason of at least 15 characters`);
    if (pkg !== undefined && pkg.length === 0) return void problems.push(`${label} (${id}) has an empty package`);
    if (expiresNumber === null) return void problems.push(`${label} (${id}) has no valid expiry date (YYYY-MM-DD)`);
    if (expiresNumber < todayNumber) return void problems.push(`${label} (${id}) expired on ${expires}: fix the finding or renew the entry with a new reason`);
    if (expiresNumber - todayNumber > MAX_IGNORE_DAYS) return void problems.push(`${label} (${id}) expires more than ${MAX_IGNORE_DAYS} days ahead`);
    entries.push(pkg === undefined ? { id, reason, expires } : { id, package: pkg, reason, expires });
  });
  return { entries, problems };
}

export function parseTriageFile(raw: unknown, today: string): { entries: TriageEntry[]; problems: string[] } {
  const problems: string[] = [];
  const entries: TriageEntry[] = [];
  const todayNumber = dayNumber(today);
  if (!isRecord(raw) || !Array.isArray(raw.triaged) || todayNumber === null) {
    return { entries, problems: ['triage file must be {"triaged": [ ... ]}'] };
  }
  raw.triaged.forEach((item: unknown, index: number) => {
    const label = `triage entry ${index + 1}`;
    if (!isRecord(item)) return void problems.push(`${label} is not an object`);
    const id = text(item.id);
    const ref = text(item.ref);
    const pkg = text(item.package);
    const review = text(item.review);
    const reviewNumber = dayNumber(review);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(id)) return void problems.push(`${label} has no valid vulnerability id`);
    if (!/^[a-z0-9][a-z0-9+.-]{0,63}$/.test(pkg)) return void problems.push(`${label} (${id}) needs the source package it is about`);
    if (!/^B-[A-Z0-9-]{2,30}$/.test(ref)) return void problems.push(`${label} (${id}) needs the backlog ref of its triage (B-...)`);
    if (reviewNumber === null) return void problems.push(`${label} (${id}) has no valid review date (YYYY-MM-DD)`);
    if (reviewNumber < todayNumber) return void problems.push(`${label} (${id}) is past its review date ${review}: triage it again or remove it`);
    if (reviewNumber - todayNumber > MAX_IGNORE_DAYS) return void problems.push(`${label} (${id}) has a review date more than ${MAX_IGNORE_DAYS} days ahead`);
    entries.push({ id, package: pkg, ref, review });
  });
  return { entries, problems };
}

const sourceName = (artifact: Record<string, unknown>): string => {
  const first = Array.isArray(artifact.upstreams) ? artifact.upstreams[0] : undefined;
  return (isRecord(first) && text(first.name)) || text(artifact.name);
};

export function readFindings(report: unknown): { findings: Finding[]; distro: string; dbBuilt: string; ignoredByScanner: number } {
  if (!isRecord(report) || !Array.isArray(report.matches)) throw new Error('the scanner report has no matches list');
  const distro = isRecord(report.distro) ? text(report.distro.name) : '';
  // Without a recognised operating system the scanner cannot match the distribution's advisories: that is a failed scan, not a clean one.
  if (distro === '') throw new Error('the scanner did not recognise the image operating system');
  const descriptor = isRecord(report.descriptor) ? report.descriptor : {};
  const database = isRecord(descriptor.db) ? descriptor.db : {};
  const db = isRecord(database.status) ? database.status : {};
  const findings = report.matches.map((match: unknown): Finding => {
    if (!isRecord(match) || !isRecord(match.vulnerability) || !isRecord(match.artifact)) throw new Error('a match of the scanner report is malformed');
    const vulnerability = match.vulnerability;
    const fix = isRecord(vulnerability.fix) ? vulnerability.fix : {};
    const related = Array.isArray(match.relatedVulnerabilities) ? match.relatedVulnerabilities : [];
    return {
      id: text(vulnerability.id),
      aliases: related.map((item: unknown) => (isRecord(item) ? text(item.id) : '')).filter((id: string) => id !== ''),
      severity: text(vulnerability.severity).toLowerCase() || 'unknown',
      fixState: text(fix.state) || 'unknown',
      fixVersions: Array.isArray(fix.versions) ? fix.versions.map((v: unknown) => text(v)).filter((v: string) => v !== '') : [],
      packageName: text(match.artifact.name),
      packageVersion: text(match.artifact.version),
      source: sourceName(match.artifact),
    };
  });
  const ignoredByScanner = Array.isArray(report.ignoredMatches) ? report.ignoredMatches.length : 0;
  return { findings, distro, dbBuilt: text(db.built), ignoredByScanner };
}

const covers = (entry: IgnoreEntry, finding: Finding): boolean =>
  (entry.id === finding.id || finding.aliases.includes(entry.id)) && (entry.package === undefined || entry.package === finding.packageName);

export function evaluate(report: unknown, ignoreRaw: unknown, triageRaw: unknown, today: string): Verdict {
  const { entries, problems } = parseIgnoreFile(ignoreRaw, today);
  const triage = parseTriageFile(triageRaw, today);
  problems.push(...triage.problems);
  const usedTriage = new Set<TriageEntry>();
  const untriaged: Finding[] = [];
  const { findings, distro, dbBuilt, ignoredByScanner } = readFindings(report);
  // A scanner configuration (ignore rules, excludes) would accept findings outside the committed list with no reason or expiry.
  if (ignoredByScanner > 0) problems.push(`the scanner ignored ${ignoredByScanner} match(es) by its own configuration; only the committed ignore file may accept a finding`);
  const builtDay = dayNumber(dbBuilt.slice(0, 10));
  const todayDay = dayNumber(today);
  if (builtDay === null || todayDay === null || todayDay - builtDay > MAX_DB_AGE_DAYS) problems.push(`the vulnerability database has no build date or is older than ${MAX_DB_AGE_DAYS} days`);
  const blocking: Finding[] = [];
  const ignored: { finding: Finding; entry: IgnoreEntry }[] = [];
  const unfixedHigh: Finding[] = [];
  const counts: Record<string, number> = {};
  const used = new Set<IgnoreEntry>();
  for (const finding of findings) {
    counts[finding.severity] = (counts[finding.severity] ?? 0) + 1;
    if (!GATED.has(finding.severity)) continue;
    if (finding.fixState !== 'fixed' && finding.fixVersions.length === 0) {
      // B-IMG3: an unfixed High or Critical id nobody triaged stops the release, so someone is told the same day.
      const known = triage.entries.find((t) => (t.id === finding.id || finding.aliases.includes(t.id)) && t.package === finding.source);
      if (known === undefined) untriaged.push(finding);
      else {
        usedTriage.add(known);
        unfixedHigh.push(finding);
      }
      continue;
    }
    const entry = entries.find((candidate) => covers(candidate, finding));
    if (entry === undefined) blocking.push(finding);
    else {
      used.add(entry);
      ignored.push({ finding, entry });
    }
  }
  return { blocking, ignored, unfixedHigh, untriaged, unusedTriage: triage.entries.filter((t) => !usedTriage.has(t)), counts, unusedEntries: entries.filter((e) => !used.has(e)), problems, distro, dbBuilt };
}

export const failed = (verdict: Verdict): boolean => verdict.blocking.length > 0 || verdict.untriaged.length > 0 || verdict.problems.length > 0;

// Report values are printed in a markdown table and in workflow-command lines: no control character, pipe or backtick gets through.
export const clean = (value: string): string => value.replace(/[\p{Cc}|`]/gu, ' ').trim();
export function unique(findings: readonly Finding[]): Finding[] {
  const seen = new Set<string>();
  return findings.filter((f) => !seen.has(`${f.id}|${f.packageName}`) && seen.add(`${f.id}|${f.packageName}`));
}

const row = (f: Finding): string => `| ${clean(f.id)} | ${f.severity} | ${clean(f.packageName)} ${clean(f.packageVersion)} | ${clean(f.fixVersions.join(', ')) || clean(f.fixState)} |`;

export function summary(verdict: Verdict, image: string): string {
  const out: string[] = ['### Image vulnerability scan', '', `Image \`${image}\` (${clean(verdict.distro)}); scanner database built ${clean(verdict.dbBuilt) || 'unknown'}.`, ''];
  const order = ['critical', 'high', 'medium', 'low', 'negligible', 'unknown'];
  out.push(`Findings by severity: ${order.map((s) => `${s} ${verdict.counts[s] ?? 0}`).join(', ')}.`, '');
  out.push(failed(verdict) ? '**Result: FAILED.**' : '**Result: passed** (no High or Critical finding with a fix available outside the ignore list, and every unfixed one is triaged).', '');
  for (const problem of verdict.problems) out.push(`- ${clean(problem)}`);
  if (verdict.blocking.length > 0) out.push('Blocking (High or Critical, fix available): bump the base image digest or the package, or add a dated ignore entry with a reason.', '', '| Id | Severity | Package | Fixed in |', '|---|---|---|---|', ...unique(verdict.blocking).map(row), '');
  if (verdict.untriaged.length > 0) out.push('Untriaged (High or Critical with no fix, not in .github/image-scan-triaged.json): tell Sentinela and the owner the same day; triage it in the private backlog, then add its id with that ref and a review date.', '', '| Id | Severity | Package | State |', '|---|---|---|---|', ...unique(verdict.untriaged).map(row), '');
  if (verdict.ignored.length > 0) out.push('Ignored by a committed entry:', '', '| Id | Package | Expires | Reason |', '|---|---|---|---|', ...verdict.ignored.map(({ finding, entry }) => `| ${clean(finding.id)} | ${clean(finding.packageName)} | ${entry.expires} | ${clean(entry.reason)} |`), '');
  if (verdict.unusedEntries.length > 0) out.push(`Ignore entries that matched nothing (remove them): ${verdict.unusedEntries.map((e) => clean(e.id)).join(', ')}.`, '');
  if (verdict.unusedTriage.length > 0) out.push(`Triaged ids that no longer appear (remove them): ${verdict.unusedTriage.map((t) => clean(t.id)).join(', ')}.`, '');
  if (verdict.unfixedHigh.length > 0) {
    const rows = unique(verdict.unfixedHigh);
    out.push(`High or Critical with no fix available, triaged (listed, not blocking; ${rows.length}):`, '', '| Id | Severity | Package | State |', '|---|---|---|---|', ...rows.map(row), '');
  }
  return out.join('\n');
}
