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

const post = (path: string, body: unknown) =>
  fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('health endpoint reports ok', async () => {
  const res = await fetch(base + '/api/health');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('responses carry helmet security headers', async () => {
  const res = await fetch(base + '/api/health');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('a valid sighting is recorded', async () => {
  const res = await post('/api/sightings', { species: 'Naja_naja', location: { lat: 12.9, lng: 77.6 } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'recorded' });
});

for (const [name, body] of [
  ['missing species', { location: { lat: 1, lng: 1 } }],
  ['empty species', { species: '', location: { lat: 1, lng: 1 } }],
  ['overlong species', { species: 'a'.repeat(121), location: { lat: 1, lng: 1 } }],
  ['latitude out of range', { species: 'x', location: { lat: 91, lng: 0 } }],
  ['longitude out of range', { species: 'x', location: { lat: 0, lng: 181 } }],
  ['string coordinates', { species: 'x', location: { lat: '1', lng: '1' } }],
  ['no body fields', {}],
] as const) {
  test(`sightings rejects ${name}`, async () => {
    assert.equal((await post('/api/sightings', body)).status, 400);
  });
}

for (const [name, body] of [
  ['missing coordinates', {}],
  ['latitude out of range', { lat: 95, lng: 10 }],
  ['string coordinates', { lat: '12', lng: '77' }],
] as const) {
  test(`hospitals rejects ${name}`, async () => {
    assert.equal((await post('/api/hospitals', body)).status, 400);
  });
}

test('recorded sightings appear in the summary with coarsened coordinates', async () => {
  await post('/api/sightings', { species: 'Daboia_russelii', location: { lat: 18.520430, lng: 73.856744 } });
  const res = await fetch(base + '/api/sightings?hours=1');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.bySpecies.some((s: { species: string }) => s.species === 'Daboia_russelii'));
  const mine = body.recent.find((s: { species: string }) => s.species === 'Daboia_russelii');
  assert.deepEqual([mine.lat, mine.lng], [18.52, 73.86]);
});

test('sightings query parameters are clamped, not trusted', async () => {
  const body = await (await fetch(base + '/api/sightings?hours=99999&limit=-4')).json();
  assert.equal(body.hours, 168);
  assert.ok(body.recent.length <= 1);
});

test('every response carries a request id', async () => {
  const res = await fetch(base + '/api/health');
  assert.match(res.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
});

test('a well-formed incoming request id is kept, a malformed one is replaced', async () => {
  const kept = await fetch(base + '/api/health', { headers: { 'X-Request-Id': 'trace-abc-12345' } });
  assert.equal(kept.headers.get('x-request-id'), 'trace-abc-12345');
  const replaced = await fetch(base + '/api/health', { headers: { 'X-Request-Id': 'bad id with spaces <x>' } });
  assert.notEqual(replaced.headers.get('x-request-id'), 'bad id with spaces <x>');
});

test('the grid endpoint returns counts per cell and no individual reports', async () => {
  await post('/api/sightings', { species: 'Echis_carinatus', location: { lat: 26.91, lng: 75.78 } });
  const body = await (await fetch(base + '/api/sightings/grid?hours=1&cell=0.1')).json();
  assert.equal(body.cell, 0.1);
  const cell = body.cells.find((c: { lat: number; lng: number }) => c.lat === 26.9 && c.lng === 75.7);
  assert.ok(cell && cell.count >= 1);
  assert.ok(body.cells.every((c: object) => !('species' in c)));
});

test('the grid cell size is limited to known values', async () => {
  const body = await (await fetch(base + '/api/sightings/grid?cell=0.0001')).json();
  assert.equal(body.cell, 0.1);
});

test('the species list matches the knowledge base and can be filtered', async () => {
  const all = await (await fetch(base + '/api/species')).json();
  assert.equal(all.count, all.species.length);
  assert.ok(all.count >= 20);
  const venomous = await (await fetch(base + '/api/species?venomous=true')).json();
  assert.ok(venomous.species.length > 0 && venomous.species.every((s: { venomous: boolean }) => s.venomous));
  const harmless = await (await fetch(base + '/api/species?venomous=false')).json();
  assert.equal(venomous.count + harmless.count, all.count);
});

test('one species can be fetched by id; unknown ids and prototype names are 404', async () => {
  const res = await fetch(base + '/api/species/Naja_naja');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.name, 'Indian cobra');
  assert.ok(body.antivenom);
  assert.equal((await fetch(base + '/api/species/nope')).status, 404);
  assert.equal((await fetch(base + '/api/species/constructor')).status, 404);
  assert.equal((await fetch(base + '/api/species/__proto__')).status, 404);
});

test('unknown API paths return a JSON 404', async () => {
  const res = await fetch(base + '/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type') ?? '', /json/);
  assert.deepEqual(await res.json(), { error: 'Not found.' });
});

test('a malformed JSON body returns a JSON 400, not an HTML error page', async () => {
  const res = await fetch(base + '/api/sightings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken' });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'The request body is not valid JSON.' });
});

test('an oversized body returns a JSON 413', async () => {
  const res = await fetch(base + '/api/sightings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ species: 'x'.repeat(16 * 1024 * 1024) }) });
  assert.equal(res.status, 413);
  assert.deepEqual(await res.json(), { error: 'That request is too large.' });
});

test('readiness reports the sightings held and whether persistence is on', async () => {
  const body = await (await fetch(base + '/api/ready')).json();
  assert.equal(body.status, 'ready');
  assert.equal(typeof body.sightings, 'number');
  assert.equal(body.persistence, false);
  assert.ok(body.uptimeSeconds >= 0);
});

test('the CSV export is a download with a header row and no precise positions', async () => {
  await post('/api/sightings', { species: 'Bungarus_caeruleus', location: { lat: 22.572646, lng: 88.363895 } });
  const res = await fetch(base + '/api/sightings.csv?hours=1');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/csv/);
  assert.match(res.headers.get('content-disposition') ?? '', /attachment/);
  const text = await res.text();
  assert.ok(text.startsWith('species,lat,lng,reported_at\n'));
  assert.ok(text.includes('Bungarus_caeruleus,22.57,88.36,'));
  assert.ok(!text.includes('22.572646'));
});

test('posting the same sighting twice in a row is answered the same way but counted once', async () => {
  const report = { species: 'Hypnale_hypnale', location: { lat: 8.512345, lng: 76.9512 } };
  const count = async () => ((await (await fetch(base + '/api/sightings?hours=1')).json()).bySpecies.find((s: { species: string }) => s.species === 'Hypnale_hypnale')?.count ?? 0);
  const before = await count();
  const a = await post('/api/sightings', report);
  const b = await post('/api/sightings', report);
  assert.deepEqual(await a.json(), { status: 'recorded' });
  assert.deepEqual(await b.json(), { status: 'recorded' });
  assert.equal(await count(), before + 1);
});

test('sightings for one species are filtered, counted and limited', async () => {
  await post('/api/sightings', { species: 'Ophiophagus_hannah', location: { lat: 11.11, lng: 76.22 } });
  await post('/api/sightings', { species: 'Ophiophagus_hannah', location: { lat: 14.44, lng: 74.55 } });
  const body = await (await fetch(base + '/api/sightings/species/Ophiophagus_hannah?hours=1&limit=1')).json();
  assert.equal(body.species, 'Ophiophagus_hannah');
  assert.ok(body.count >= 2);
  assert.equal(body.recent.length, 1);
  assert.ok(body.recent.every((s: { species: string }) => s.species === 'Ophiophagus_hannah'));
});

test('sightings for an unknown species or a prototype name are 404', async () => {
  for (const id of ['nope', 'constructor', '__proto__']) assert.equal((await fetch(base + '/api/sightings/species/' + id)).status, 404);
});
