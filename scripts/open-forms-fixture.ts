// CI only: turns a throwaway checkout into the site with the monthly forms open, so that the build and `check-dist` see the
// forms the shipped data keeps closed (site-data 10.2). It writes `openPhases: [a, b]` and a sample portal link into
// support.yaml, and moves the four legal texts to the version that gate asks for, without changing their words. What is built
// from it is never uploaded or shipped. Usage: GITHUB_ACTIONS=true node scripts/open-forms-fixture.ts (from the root of a throwaway checkout).
// The Dockerfile and many shells set CI=true, so CI is not enough to say the checkout may be rewritten.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseDocument } from 'yaml';
import { LOCALES, slugOf } from '../src/lib/routes.ts';
import { FIXTURE_MARK } from './lib/dist-checks.ts';
import { PATH_B_LEGAL_VERSION } from './lib/donations-checks.ts';

const SAMPLE_PORTAL_URL = `https://billing.stripe.com/p/login/${FIXTURE_MARK}`;
const SAMPLE_DATE = '2000-01-01';

if (process.env.GITHUB_ACTIONS !== 'true') {
  console.error('::error::open-forms-fixture rewrites the site data and the legal texts: it runs only in a throwaway CI checkout');
  process.exit(1);
}

const supportFile = 'src/data/support.yaml';
const support = parseDocument(readFileSync(supportFile, 'utf8'));
support.setIn(['donations', 'openPhases'], support.createNode(['a', 'b'], { flow: true }));
support.setIn(['donations', 'portalUrl'], SAMPLE_PORTAL_URL);
writeFileSync(supportFile, support.toString({ lineWidth: 0, flowCollectionPadding: false }));

/** One front matter line, which must be there: a fixture that changed nothing would check the closed site and pass. */
const setLine = (text: string, file: string, key: string, value: string): string => {
  const line = new RegExp(`^${key}:.*$`, 'm');
  if (!line.test(text)) throw new Error(`${file}: no ${key} line in the front matter`);
  return text.replace(line, `${key}: ${value}`);
};
for (const locale of LOCALES) {
  for (const key of ['terms', 'privacy'] as const) {
    const file = `src/content/legal/${locale}/${slugOf(key)}.md`;
    const versioned = setLine(readFileSync(file, 'utf8'), file, 'version', `"${PATH_B_LEGAL_VERSION}"`);
    writeFileSync(file, setLine(versioned, file, 'effectiveDate', SAMPLE_DATE));
  }
}
console.log(`open-forms fixture: openPhases [a, b], sample portal link, legal texts at ${PATH_B_LEGAL_VERSION}`);
