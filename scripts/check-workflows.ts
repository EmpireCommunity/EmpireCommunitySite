// Workflow hygiene check (docs/contracts/deploy.md section 3). Usage: node scripts/check-workflows.ts
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { checkBuildkitPin, checkScannerPin, checkWorkflow, trackerRefs, type Workflow } from './lib/workflow-rules.ts';

const dir = '.github/workflows';
const files = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name));
const tracked = trackerRefs(readFileSync('deploy/buildkit/Dockerfile', 'utf8'));
const workflows = files.map((name) => ({ file: `${dir}/${name}`, workflow: parse(readFileSync(`${dir}/${name}`, 'utf8')) as Workflow }));
const problems = [
  ...workflows.flatMap(({ file, workflow }) => [...checkWorkflow(file, workflow), ...checkBuildkitPin(file, workflow, tracked)]),
  ...checkScannerPin(workflows),
];

for (const problem of problems) console.log(`::error file=${problem.file}::${problem.message}`);
console.log(`check-workflows: ${files.length} workflow(s), ${problems.length} problem(s).`);
process.exit(problems.length > 0 ? 1 : 0);
