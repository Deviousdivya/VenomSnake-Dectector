import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import app from '../api/server.ts';

// Own process (node --test runs each file separately), so the per-IP counter starts at zero.
let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise((r) => server.close(r)));

test('the 101st API request in a window is refused with a JSON 429 and rate-limit headers', async () => {
  let last: Response | undefined;
  for (let i = 0; i < 101; i++) last = await fetch(base + '/api/health');
  assert.equal(last!.status, 429);
  assert.deepEqual(await last!.json(), { error: 'Too many requests, please try again later.' });
  assert.ok(last!.headers.get('ratelimit-limit') || last!.headers.get('ratelimit'));
});
