import test from 'node:test';
import assert from 'node:assert/strict';
import { SightingsStore, coarsen } from '../api/sightingsStore.ts';

test('coordinates are rounded to about a kilometre', () => {
  assert.equal(coarsen(12.971598), 12.97);
  assert.equal(coarsen(-77.594563), -77.59);
});

test('stored sightings never keep the exact position', () => {
  const store = new SightingsStore();
  const s = store.add('Naja_naja', 12.971598, 77.594563);
  assert.deepEqual([s.lat, s.lng], [12.97, 77.59]);
});

test('the newest reports are kept when capacity is exceeded', () => {
  const store = new SightingsStore(3);
  for (let i = 0; i < 5; i++) store.add(`s${i}`, 0, 0);
  assert.equal(store.size, 3);
  assert.deepEqual(store.recent().map((s) => s.species), ['s4', 's3', 's2']);
});

test('recent() is newest first and honours the limit', () => {
  const store = new SightingsStore();
  store.add('a', 0, 0); store.add('b', 0, 0); store.add('c', 0, 0);
  assert.deepEqual(store.recent(2).map((s) => s.species), ['c', 'b']);
});

test('summary counts per species, most reported first', () => {
  const store = new SightingsStore();
  for (const sp of ['x', 'y', 'x', 'z', 'x', 'y']) store.add(sp, 0, 0);
  assert.deepEqual(store.summary(), [{ species: 'x', count: 3 }, { species: 'y', count: 2 }, { species: 'z', count: 1 }]);
});

test('the sinceMs window drops old reports', () => {
  let t = 1_000_000;
  const store = new SightingsStore(10, () => t);
  store.add('old', 0, 0);
  t += 10_000;
  store.add('new', 0, 0);
  assert.deepEqual(store.recent(10, 5_000).map((s) => s.species), ['new']);
  assert.deepEqual(store.summary(5_000), [{ species: 'new', count: 1 }]);
});

test('species names are trimmed', () => {
  assert.equal(new SightingsStore().add('  Naja_naja ', 0, 0).species, 'Naja_naja');
});

test('grid groups nearby reports into cells and returns counts only', () => {
  const store = new SightingsStore();
  store.add('a', 12.91, 77.51);
  store.add('b', 12.95, 77.55);
  store.add('c', 13.41, 77.51);
  const grid = store.grid(0.1);
  assert.deepEqual(grid[0], { lat: 12.9, lng: 77.5, count: 2 });
  assert.deepEqual(grid[1], { lat: 13.4, lng: 77.5, count: 1 });
  assert.ok(grid.every((c) => !('species' in c)));
});

test('grid handles negative coordinates and the time window', () => {
  let t = 5_000_000;
  const store = new SightingsStore(10, () => t);
  store.add('old', -33.86, -70.67);
  t += 10_000;
  store.add('new', -33.86, -70.67);
  assert.deepEqual(store.grid(0.1)[0], { lat: -33.9, lng: -70.7, count: 2 });
  assert.equal(store.grid(0.1, 5_000)[0].count, 1);
});
