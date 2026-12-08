// Usage: node scripts/pay-monitor/monitor.ts check            parse baseline.json (workflow step "Baseline")
//        node scripts/pay-monitor/monitor.ts reach <dir>      fetch every target and store the observations in <dir>
//        node scripts/pay-monitor/monitor.ts compare <dir>    judge the targets that were reached
//        node scripts/pay-monitor/monitor.ts describe <file>  print the hash and the scripts of a page body, to write or review a baseline
// "Reachability" fails only for edge-challenge and unreachable; every other problem is left to "Page change". Exit 0 only when the step passed.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ORIGIN, pageFacts, pageFindings, parseBaseline, reachProblem, sha256, type Answer, type Baseline, type Observation } from './lib.ts';

const TIMEOUT_MS = 20_000;
export const BODY_CAP = 2_000_000;

export type Get = (url: string) => Promise<Answer>;
/** The answer did not arrive: connection, TLS, DNS or timeout. The only errors that are transient. */
export class NetworkError extends Error {}

const network = async <T>(work: () => Promise<T>): Promise<T> => {
  try { return await work(); } catch { throw new NetworkError('network'); }
};

export const get: Get = async (url) => {
  const response = await network(() => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) }));
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader !== undefined && size <= BODY_CAP) {
    const { done, value } = await network(() => reader.read());
    if (done) break;
    size += value.length;
    chunks.push(value);
  }
  const oversized = size > BODY_CAP;
  if (oversized) await reader?.cancel().catch(() => undefined);
  const body = oversized ? new Uint8Array() : Buffer.concat(chunks);
  return { status: response.status, headers: Object.fromEntries(response.headers), bodySha256: sha256(body), ...pageFacts(body), ...(oversized ? { oversized } : {}) };
};

export interface Reached { transient: string[]; findings: string[]; observations: Observation[] }

export async function reach(baseline: Baseline, fetchOne: Get): Promise<Reached> {
  const result: Reached = { transient: [], findings: [], observations: [] };
  const transient = (kind: string, id: string) => { result.transient.push(id); result.findings.push(`${kind} ${id}`); };
  for (const target of baseline.targets) {
    try {
      const page = await fetchOne(`${ORIGIN}${target.path}`);
      const assets: Record<string, Answer> = {};
      for (const path of new Set(target.accept.flatMap((variant) => Object.keys(variant.assets ?? {})))) assets[path] = await fetchOne(`${ORIGIN}${path}`);
      const problem = [page, ...Object.values(assets)].map(reachProblem).find((found) => found !== undefined);
      if (problem !== undefined) transient(problem, target.id);
      else result.observations.push({ id: target.id, page, assets });
    } catch (error) {
      if (error instanceof NetworkError) transient('unreachable', target.id);
      else result.observations.push({ id: target.id, error: true });
    }
  }
  return result;
}

/** Page-change findings of every target but the ones the reach step already reported as transient. */
export function compare(baseline: Baseline, reached: Pick<Reached, 'transient' | 'observations'>): string[] {
  return baseline.targets.filter((target) => !reached.transient.includes(target.id)).flatMap((target) => {
    const seen = reached.observations.find((item) => item.id === target.id);
    return seen === undefined ? [`${target.id} not-observed`] : pageFindings(target, seen);
  });
}

async function main(step: string | undefined, arg: string | undefined): Promise<number> {
  if (step === 'describe' && arg !== undefined) {
    const body = readFileSync(arg);
    console.log(JSON.stringify({ bodySha256: sha256(body), ...pageFacts(body) }, null, 2));
    return 0;
  }
  if (step !== 'check' && ((step !== 'reach' && step !== 'compare') || arg === undefined)) {
    console.error('usage: monitor.ts check | reach <dir> | compare <dir> | describe <file>');
    return 2;
  }
  let baseline: Baseline;
  try { baseline = parseBaseline(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8')); }
  catch { console.log('::error::invalid or empty baseline'); return 1; }
  let findings: string[] = [];
  if (step === 'reach') {
    const result = await reach(baseline, get);
    writeFileSync(join(arg!, 'pay-monitor-observations.json'), JSON.stringify(result));
    findings = result.findings;
  } else if (step === 'compare') {
    findings = compare(baseline, JSON.parse(readFileSync(join(arg!, 'pay-monitor-observations.json'), 'utf8')) as Reached);
  }
  for (const finding of findings) console.log(`::error::${finding}`);
  console.log(`pay-monitor ${step}: ${baseline.targets.length} target(s), ${findings.length} finding(s).`);
  return findings.length === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await main(process.argv[2], process.argv[3]));
