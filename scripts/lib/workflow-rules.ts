// Workflow hygiene rules of docs/contracts/deploy.md section 3, as pure checks over a parsed workflow.
export type WorkflowFinding = { file: string; message: string };

type Step = { uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, unknown> };
type Job = { uses?: string; permissions?: unknown; steps?: Step[]; 'timeout-minutes'?: unknown; environment?: unknown; env?: Record<string, unknown> };
export type Workflow = { on?: unknown; true?: unknown; permissions?: unknown; jobs?: Record<string, Job> };

const SHA_PINNED = /^[^@\s]+@[0-9a-f]{40}$/;
// Any ${{ }} expression in a shell step that reaches event data (also through functions such as
// fromJSON(toJSON(github.event.x)) or toJSON(github)) is untrusted input: pass it through env instead.
const EXPRESSION = /\$\{\{([\s\S]*?)\}\}/g;
const EVENT_DATA = /\bgithub\s*(?:\.\s*(?:event|head_ref|base_ref|ref(?:_name)?)\b|\[)|\btoJSON\(\s*github\s*\)/i;
const unsafeInRun = (run: string) => [...run.matchAll(EXPRESSION)].some((match) => EVENT_DATA.test(match[1] ?? ''));

// The BuildKit builder image of every setup-buildx-action step, and the SBOM generator image of every build-push-action that
// attaches an SBOM, must equal the references of the tracker Dockerfile (deploy/buildkit/Dockerfile): the file Dependabot's
// docker ecosystem updates.
export const trackerRefs = (dockerfile: string): string[] => [...dockerfile.matchAll(/^FROM\s+(\S+)\s*$/gm)].map((match) => match[1] ?? '');

export function checkBuildkitPin(file: string, workflow: Workflow, tracked: string[]): WorkflowFinding[] {
  const builder = tracked.find((ref) => ref.startsWith('moby/buildkit:'));
  const generator = tracked.find((ref) => ref.startsWith('docker/buildkit-syft-scanner:'));
  const steps = Object.values(workflow.jobs ?? {}).flatMap((job) => job.steps ?? []);
  const problems: WorkflowFinding[] = [];
  const attached = (sbom: unknown) => sbom !== undefined && sbom !== false && sbom !== 'false';
  for (const job of Object.values(workflow.jobs ?? {})) {
    const jobSteps = job.steps ?? [];
    const attachesSbom = jobSteps.some((step) => step.uses?.startsWith('docker/build-push-action@') && attached(step.with?.['sbom']));
    if (attachesSbom && !jobSteps.some((step) => step.uses?.startsWith('docker/setup-buildx-action@'))) {
      problems.push({ file, message: 'a job whose build-push-action attaches an SBOM needs a setup-buildx-action step (the pinned builder)' });
    }
  }
  for (const step of steps) {
    if (step.uses?.startsWith('docker/build-push-action@') && /type=sbom/.test(String(step.with?.['attests'] ?? ''))) {
      problems.push({ file, message: 'build-push-action attests must not carry type=sbom: it brings back the default SBOM generator; use the sbom input' });
    }
    for (const [, value] of (step.run ?? '').matchAll(/docker\s+buildx\s+build\b[^\n]*?--sbom(?:=(\S*))?/g)) {
      if (value !== 'false' && (generator === undefined || value !== `generator=${generator}`)) {
        problems.push({ file, message: 'a docker buildx build run step must use --sbom=false or --sbom=generator=<the tracked generator>' });
      }
    }
    if (step.uses?.startsWith('docker/setup-buildx-action@') && (builder === undefined || step.with?.['driver-opts'] !== `image=${builder}`)) {
      problems.push({ file, message: 'setup-buildx-action driver-opts must be image=<the moby/buildkit FROM reference of deploy/buildkit/Dockerfile>' });
    }
    const sbom = step.with?.['sbom'];
    if (step.uses?.startsWith('docker/build-push-action@') && attached(sbom)
      && (generator === undefined || sbom !== `generator=${generator}`)) {
      problems.push({ file, message: 'build-push-action sbom must be generator=<the buildkit-syft-scanner FROM reference of deploy/buildkit/Dockerfile>' });
    }
  }
  return problems;
}

// Every workflow that runs the image scanner (CI, release, scheduled scan) pins the same Grype archive: a bump moves all.
export function checkScannerPin(workflows: { file: string; workflow: Workflow }[]): WorkflowFinding[] {
  const pins = workflows.flatMap(({ file, workflow }) =>
    Object.values(workflow.jobs ?? {})
      .flatMap((job) => [job.env, ...(job.steps ?? []).map((step) => step.env)])
      .filter((env) => env?.['GRYPE_VERSION'] !== undefined || env?.['GRYPE_SHA256'] !== undefined)
      .map((env) => ({ file, pin: `${String(env?.['GRYPE_VERSION'])} ${String(env?.['GRYPE_SHA256'])}` })));
  return pins
    .filter(({ pin }) => pin !== pins[0]?.pin)
    .map(({ file }) => ({ file, message: `GRYPE_VERSION and GRYPE_SHA256 must equal those of ${pins[0]?.file}` }));
}

export function checkWorkflow(file: string, workflow: Workflow): WorkflowFinding[] {
  const problems: WorkflowFinding[] = [];
  const fail = (message: string) => problems.push({ file, message });

  // A YAML 1.1 parser turns an unquoted `on` key into boolean true (JS key "true"): read it as `on`. With neither key
  // the triggers cannot be checked, so the workflow fails closed.
  const onValue = workflow.on ?? workflow.true;
  const usable = typeof onValue === 'string' || Array.isArray(onValue) || (typeof onValue === 'object' && onValue !== null);
  if (!usable) fail('no usable on key: the triggers cannot be checked');
  const triggers = typeof onValue === 'string' ? [onValue] : Array.isArray(onValue) ? onValue.map(String) : Object.keys((usable ? onValue : {}) as object);
  for (const forbidden of ['pull_request_target', 'workflow_run']) {
    if (triggers.includes(forbidden)) fail(`trigger ${forbidden} is not allowed`);
  }
  if (workflow.permissions === undefined) fail('top-level permissions block is missing');
  for (const [name, job] of Object.entries(workflow.jobs ?? {})) {
    // A job-level `uses` calls a reusable workflow: it is pinned like a step action. Local ones (./) are this repository.
    if (job.uses !== undefined && !job.uses.startsWith('./') && !SHA_PINNED.test(job.uses)) {
      fail(`job ${name}: ${job.uses} is not pinned to a full commit SHA`);
    }
    if (job['timeout-minutes'] === undefined && job.uses === undefined) fail(`job ${name}: timeout-minutes is missing`);
    for (const step of job.steps ?? []) {
      if (step.uses !== undefined && !step.uses.startsWith('./') && !SHA_PINNED.test(step.uses)) {
        fail(`job ${name}: ${step.uses} is not pinned to a full commit SHA`);
      }
      if (step.uses?.startsWith('actions/checkout@') && step.with?.['persist-credentials'] !== false) {
        fail(`job ${name}: actions/checkout needs persist-credentials: false`);
      }
      if (step.run !== undefined && unsafeInRun(step.run)) {
        fail(`job ${name}: event data is interpolated into a shell step; pass it through env`);
      }
    }
  }
  return problems;
}
