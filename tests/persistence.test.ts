import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// This file runs in its own process, so the environment can be set before the server module is loaded.
const file = join(mkdtempSync(join(tmpdir(), 'venom-')), 'feed.json');
writeFileSync(file, JSON.stringify([{ species: 'Naja_naja', lat: 10.12, lng: 20.34, at: Date.now() }]));
process.env.SIGHTINGS_FILE = file;
const { default: app } = await import('../api/server.ts');

let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise((r) => server.close(r)));

test('reports saved earlier are loaded when the server starts', async () => {
  const body = await (await fetch(base + '/api/sightings?hours=1')).json();
  assert.ok(body.bySpecies.some((s: { species: string }) => s.species === 'Naja_naja'));
});

test('a new report is written to the file shortly afterwards', async () => {
  await fetch(base + '/api/sightings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ species: 'Daboia_russelii', location: { lat: 1.111, lng: 2.222 } }) });
  for (let i = 0; i < 30 && !readFileSync(file, 'utf8').includes('Daboia_russelii'); i++) await new Promise((r) => setTimeout(r, 100));
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(saved.some((s: { species: string; lat: number }) => s.species === 'Daboia_russelii' && s.lat === 1.11));
  assert.ok(!existsSync(file + '.tmp'));
});
