// Usage: node scripts/pay-monitor/monitor.ts reach <dir>    fetch every target of baseline.json and store the observations in <dir>
//        node scripts/pay-monitor/monitor.ts compare <dir>  judge the stored observations
// Two steps so that the workflow tells a transient failure (reach) from a page change (compare). Exit 0 only when the step passed.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ORIGIN, pageFindings, parseBaseline, reachProblem, sha256, type Answer, type Baseline, type Observation } from './lib.ts';

const TIMEOUT_MS = 20_000;
const BODY_CAP = 2_000_000;

export type Get = (url: string) => Promise<Answer>;

export const get: Get = async (url) => {
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += (chunk as Uint8Array).length;
    if (size > BODY_CAP) throw new Error('body too large');
    chunks.push(chunk as Uint8Array);
  }
  return { status: response.status, headers: Object.fromEntries(response.headers), bodySha256: sha256(Buffer.concat(chunks)) };
};

export async function reach(baseline: Baseline, fetchOne: Get): Promise<{ findings: string[]; observations: Observation[] }> {
  const findings: string[] = [];
  const observations: Observation[] = [];
  for (const target of baseline.targets) {
    try {
      const page = await fetchOne(`${ORIGIN}${target.path}`);
      const assets: Record<string, Answer> = {};
      for (const path of new Set(target.accept.flatMap((variant) => Object.keys(variant.assets ?? {})))) assets[path] = await fetchOne(`${ORIGIN}${path}`);
      const problem = [page, ...Object.values(assets)].map(reachProblem).find((found) => found !== undefined);
      if (problem !== undefined) findings.push(`${problem} ${target.id}`);
      else observations.push({ id: target.id, page, assets });
    } catch {
      findings.push(`unreachable ${target.id}`);
    }
  }
  return { findings, observations };
}

export function compare(baseline: Baseline, observations: readonly Observation[]): string[] {
  return baseline.targets.flatMap((target) => {
    const seen = observations.find((item) => item.id === target.id);
    return seen === undefined ? [`${target.id} not-observed`] : pageFindings(target, seen);
  });
}

async function main(step: string | undefined, dir: string | undefined): Promise<number> {
  if ((step !== 'reach' && step !== 'compare') || dir === undefined) { console.error('usage: monitor.ts reach|compare <dir>'); return 2; }
  let baseline: Baseline;
  try { baseline = parseBaseline(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8')); }
  catch { console.log('::error::invalid or empty baseline'); return 1; }
  const file = join(dir, 'pay-monitor-observations.json');
  let findings: string[];
  if (step === 'reach') {
    const result = await reach(baseline, get);
    writeFileSync(file, JSON.stringify(result.observations));
    findings = result.findings;
  } else {
    findings = compare(baseline, JSON.parse(readFileSync(file, 'utf8')) as Observation[]);
  }
  for (const finding of findings) console.log(`::error::${finding}`);
  console.log(`pay-monitor ${step}: ${baseline.targets.length} target(s), ${findings.length} finding(s).`);
  return findings.length === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(await main(process.argv[2], process.argv[3]));
