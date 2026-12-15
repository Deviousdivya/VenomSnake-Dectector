import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import app from '../api/server.ts';

const lines: string[] = [];
const realLog = console.log;
let server: Server;
let base = '';
before(async () => {
  console.log = (...a: unknown[]) => { lines.push(a.map(String).join(' ')); };
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { console.log = realLog; await new Promise((r) => server.close(r)); });

const logged = () => lines.filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));

test('each request logs one JSON line with method, path, status and time', async () => {
  lines.length = 0;
  await fetch(base + '/api/health');
  await new Promise((r) => setTimeout(r, 50));
  const entry = logged().find((e) => e.path === '/api/health');
  assert.ok(entry);
  assert.equal(entry.method, 'GET');
  assert.equal(entry.status, 200);
  assert.ok(Number.isFinite(entry.ms));
  assert.match(entry.id, /^[0-9a-f-]{36}$/);
});

test('query strings and request bodies never reach the log', async () => {
  lines.length = 0;
  await fetch(base + '/api/sightings?hours=1&secret=abc');
  await fetch(base + '/api/sightings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ species: 'Naja_naja', location: { lat: 12.345678, lng: 77.654321 } }) });
  await new Promise((r) => setTimeout(r, 50));
  const text = lines.join('\n');
  assert.ok(!text.includes('secret'));
  assert.ok(!text.includes('12.345678') && !text.includes('77.654321'));
  assert.ok(logged().some((e) => e.method === 'POST' && e.path === '/api/sightings' && e.status === 200));
});

test('LOG_REQUESTS=false turns the log off', async () => {
  process.env.LOG_REQUESTS = 'false';
  lines.length = 0;
  await fetch(base + '/api/health');
  await new Promise((r) => setTimeout(r, 50));
  delete process.env.LOG_REQUESTS;
  assert.equal(logged().length, 0);
});
