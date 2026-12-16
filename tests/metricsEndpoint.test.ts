import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import app from '../api/server.ts';

let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise((r) => server.close(r)));

test('metrics count requests by route pattern, not by raw URL', async () => {
  await fetch(base + '/api/species/Naja_naja');
  await fetch(base + '/api/species/Echis_carinatus');
  await fetch(base + '/api/nope-1');
  await new Promise((r) => setTimeout(r, 50));
  const text = await (await fetch(base + '/api/metrics')).text();
  assert.match(text, /http_requests_total\{method="GET",route="\/api\/species\/:id",status="2xx"\} 2/);
  assert.ok(!text.includes('Naja_naja'), 'raw ids must not become labels');
  assert.ok(!text.includes('nope-1'), 'unknown paths must not become labels');
  assert.match(text, /route="unmatched",status="4xx"/);
  assert.match(text, /\nsightings_stored \d+\n/);
});

test('the metrics endpoint is plain text', async () => {
  const res = await fetch(base + '/api/metrics');
  assert.match(res.headers.get('content-type') ?? '', /text\/plain/);
});

test('with METRICS_TOKEN set, a missing or wrong token is refused and the right one works', async () => {
  process.env.METRICS_TOKEN = 's3cret-token';
  try {
    assert.equal((await fetch(base + '/api/metrics')).status, 401);
    assert.equal((await fetch(base + '/api/metrics', { headers: { Authorization: 'Bearer nope' } })).status, 401);
    assert.equal((await fetch(base + '/api/metrics', { headers: { Authorization: 'Bearer s3cret-token' } })).status, 200);
  } finally {
    delete process.env.METRICS_TOKEN;
  }
});
