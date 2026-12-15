import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { findNearbyHospitals, mapsSearchUrl } from '../src/services/hospitalService.ts';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const reply = (elements: unknown[]) => Promise.resolve(new Response(JSON.stringify({ elements }), { status: 200 }));
const node = (id: number, name: string, lat: number, lon: number, tags: Record<string, string> = {}) => ({ type: 'node', id, lat, lon, tags: { name, ...tags } });

test('results are sorted by distance, nearest first, and capped by the limit', async () => {
  globalThis.fetch = (() => reply([node(1, 'Far', 13.5, 77.6), node(2, 'Near', 12.98, 77.6), node(3, 'Mid', 13.1, 77.6), node(4, 'A', 13.2, 77.6)])) as typeof fetch;
  const out = await findNearbyHospitals(12.97, 77.6, 2);
  assert.deepEqual(out.map((h) => h.name), ['Near', 'Mid']);
  assert.ok(out[0].distanceKm < out[1].distanceKm);
});

test('unnamed buildings and entries without coordinates are dropped', async () => {
  globalThis.fetch = (() => reply([{ type: 'node', id: 1, lat: 12.9, lon: 77.6, tags: {} }, { type: 'node', id: 2, tags: { name: 'No coords' } }, node(3, 'Real', 12.9, 77.6)])) as typeof fetch;
  const out = await findNearbyHospitals(12.9, 77.6);
  assert.deepEqual(out.map((h) => h.name), ['Real']);
});

test('duplicates (same name and about the same spot) appear once', async () => {
  globalThis.fetch = (() => reply([node(1, 'City Hospital', 12.9001, 77.6001), node(2, 'city hospital', 12.9002, 77.6002)])) as typeof fetch;
  assert.equal((await findNearbyHospitals(12.9, 77.6)).length, 1);
});

test('government hospitals, emergency departments, phone and address are read from the tags', async () => {
  globalThis.fetch = (() => reply([
    node(1, 'District Hospital', 12.9, 77.6, { emergency: 'yes', phone: '+91 80 1234', 'addr:street': 'MG Road', 'addr:city': 'Bengaluru' }),
    node(2, 'Sunrise Clinic', 12.95, 77.6, { 'operator:type': 'private' }),
  ])) as typeof fetch;
  const [a, b] = await findNearbyHospitals(12.9, 77.6);
  assert.equal(a.government, true);
  assert.equal(a.emergency, true);
  assert.equal(a.phone, '+91 80 1234');
  assert.equal(a.address, 'MG Road, Bengaluru');
  assert.equal(b.government, false);
  assert.equal(b.emergency, false);
  assert.match(a.directionsUrl, /destination=12\.9,77\.6$/);
});

test('few results widen the search radius once', async () => {
  const radii: number[] = [];
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    radii.push(JSON.parse(String(init.body)).radius);
    return reply(radii.length === 1 ? [node(1, 'Only one', 12.9, 77.6)] : [node(1, 'Only one', 12.9, 77.6), node(2, 'Two', 12.95, 77.6), node(3, 'Three', 13, 77.6)]);
  }) as typeof fetch;
  const out = await findNearbyHospitals(12.9, 77.6);
  assert.deepEqual(radii, [15000, 50000]);
  assert.equal(out.length, 3);
});

test('a failing lookup rejects so the caller can show the call-108 fallback', async () => {
  globalThis.fetch = (() => Promise.resolve(new Response('no', { status: 502 }))) as typeof fetch;
  await assert.rejects(findNearbyHospitals(12.9, 77.6), /Hospital lookup 502/);
});

test('the fallback maps link centres on the position', () => {
  assert.equal(mapsSearchUrl(12.97, 77.59), 'https://www.google.com/maps/search/hospital/@12.97,77.59,13z');
});
