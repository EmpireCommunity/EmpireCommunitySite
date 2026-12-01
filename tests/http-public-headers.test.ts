import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

// B-P209b and B-T23-HSTS: scripts/http-test.ts applies the charset rule and the HSTS rule to the answers it fetches. The pure
// functions are tested elsewhere (http-charset.test.ts, integrity.test.ts); this pins the CALLS, with a throwaway server that
// answers every path with the same HTML page and the headers under test, run at the public URL (PUBLIC=1). Every other contract
// header is wrong on purpose and ignored: only the two problems of interest are looked for in the output.
async function httpTestOutput(headers: Record<string, string>): Promise<string> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', ...headers });
    response.end('<!doctype html><title>x</title>');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const child = spawn(process.execPath, ['scripts/http-test.ts'], { env: { ...process.env, BASE_URL: `http://127.0.0.1:${port}`, PUBLIC: '1' }, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    await new Promise(resolve => child.on('close', resolve));
    return output;
  } finally { await new Promise(resolve => server.close(resolve)); }
}

// The run must have reached the checks: a crash of http-test would otherwise pass every "is not reported" assertion.
const reachedChecks = (output: string) => output.includes('http-test:') && output.includes('::error::GET /pt-br/');

const CHARSET = 'GET /pt-br/: HTML is served without charset=utf-8: text/html';
const HSTS = 'GET /pt-br/: HSTS requires a positive max-age at the public URL';

test('http-test fails HTML served without charset=utf-8 and HSTS that is absent or has no positive max-age', async () => {
  const bare = await httpTestOutput({ 'content-type': 'text/html' });
  assert.ok(reachedChecks(bare), 'the run reached the checks');
  assert.ok(bare.includes(CHARSET), 'the charset rule is applied to the home page');
  assert.ok(bare.includes(HSTS), 'a missing HSTS header fails');
  const off = await httpTestOutput({ 'content-type': 'text/html', 'strict-transport-security': 'max-age=0' });
  assert.ok(off.includes(HSTS), 'max-age=0 switches HSTS off and fails');
});

test('http-test accepts charset=utf-8 and a positive HSTS max-age', async () => {
  const good = await httpTestOutput({ 'content-type': 'text/html; charset=utf-8', 'strict-transport-security': 'max-age=31536000; includeSubDomains' });
  assert.ok(reachedChecks(good), 'the run reached the checks, so the absence below means something');
  assert.equal(good.includes('without charset=utf-8'), false);
  assert.equal(good.includes('HSTS requires'), false);
});
