// Usage: node scripts/image-scan.ts <grype-report.json> <image name> [ignore file] [triage file]
// Prints the markdown summary on stdout (the workflow appends it to the job summary) and exits 1 when the scan fails (D-98).
import { readFileSync } from 'node:fs';
import { clean, evaluate, failed, summary, unique } from './lib/image-scan-rules.ts';

const [reportPath, image, ignorePath = '.github/image-scan-ignore.json', triagePath = '.github/image-scan-triaged.json'] = process.argv.slice(2);
if (reportPath === undefined || image === undefined) {
  console.error('usage: node scripts/image-scan.ts <grype-report.json> <image name> [ignore file] [triage file]');
  process.exit(2);
}
try {
  const verdict = evaluate(JSON.parse(readFileSync(reportPath, 'utf8')), JSON.parse(readFileSync(ignorePath, 'utf8')), JSON.parse(readFileSync(triagePath, 'utf8')), new Date().toISOString().slice(0, 10));
  console.log(summary(verdict, image));
  for (const f of unique(verdict.blocking)) console.error(`::error::${clean(f.id)} (${f.severity}) in ${clean(f.packageName)} ${clean(f.packageVersion)}, fixed in ${clean(f.fixVersions.join(', ')) || 'a newer version'}`);
  for (const f of unique(verdict.untriaged)) console.error(`::error::${clean(f.id)} (${f.severity}) in ${clean(f.packageName)} has no fix and is not triaged (B-IMG3)`);
  // The annotation names the repository path, not the absolute one the script was given, so it attaches to the file.
  for (const problem of verdict.problems) {
    // The two parsers prefix their problems with the file they read; the scanner-config and database-age problems belong to no file.
    const file = problem.startsWith('triage ') ? '.github/image-scan-triaged.json' : problem.startsWith('ignore ') ? '.github/image-scan-ignore.json' : '';
    console.error(file === '' ? `::error::${clean(problem)}` : `::error file=${file}::${clean(problem)}`);
  }
  process.exit(failed(verdict) ? 1 : 0);
} catch (error) {
  console.error(`::error::The image scan could not be judged: ${error instanceof Error ? error.message : 'unknown error'}`);
  process.exit(1);
}
