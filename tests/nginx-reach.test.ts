import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const exit = (config: string) => spawnSync('bash', ['scripts/check-nginx-reach.sh'], { input: config }).status;

test('the shipped kind of configuration passes, comments and MIME types included', () => {
  assert.equal(exit('# listen 443 ssl;\nhttp { types { video/quicktime mov; } server { listen 8080; gzip_static on; gzip off; } }\n'), 0);
});

test('every feature the triage relies on being off fails the check, however it is laid out', () => {
  const on = ['listen 443 ssl;', 'listen 8080 http2;', 'listen 443 quic;', 'http2 on;', 'http3 on;', 'mail {}', 'stream\n{ }', 'resolver 1.1.1.1;',
    'location / { proxy_pass http://a; }', 'ssi on;', 'mirror /m;', 'gzip\n  "on";', 'ssl_early_data on;',
    'gzip ON;', 'http2 On;', 'ssi ON;', 'listen 443 SSL;', 'fastcgi_pass a:9000;', 'grpc_pass a:1;', 'uwsgi_pass a:1;', 'scgi_pass a:1;',
    'memcached_pass a:1;', 'load_module modules/x.so;'];
  for (const line of on) assert.equal(exit(`server { ${line} }\n`), 1, line);
});

test('an empty dump is a failure, never a pass', () => {
  assert.equal(exit(''), 1);
});
