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

import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a store survives a save and load, and the file never holds exact positions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sightings-'));
  const file = join(dir, 's.json');
  const a = new SightingsStore();
  a.add('Naja_naja', 12.971598, 77.594563);
  a.saveToFile(file);
  assert.ok(!existsSync(file + '.tmp'));
  const b = new SightingsStore();
  b.loadFromFile(file);
  assert.deepEqual(b.recent()[0].species, 'Naja_naja');
  assert.deepEqual([b.recent()[0].lat, b.recent()[0].lng], [12.97, 77.59]);
});

test('missing and corrupt files give an empty store instead of a crash', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sightings-'));
  const s = new SightingsStore();
  s.loadFromFile(join(dir, 'nope.json'));
  assert.equal(s.size, 0);
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, '{not json');
  s.loadFromFile(bad);
  assert.equal(s.size, 0);
});

test('restore drops malformed entries and re-coarsens positions', () => {
  const s = new SightingsStore(2);
  s.restore([
    { species: 'a', lat: 1.234, lng: 2.345, at: 1 },
    { species: '', lat: 0, lng: 0, at: 2 },
    { species: 'b', lat: 95, lng: 0, at: 3 },
    { species: 'c', lat: 3.456, lng: 4.567, at: 4 },
    { species: 'd', lat: 5, lng: 6, at: 5 },
    'junk',
  ]);
  assert.deepEqual(s.recent().map((x) => x.species), ['d', 'c']);
  assert.equal(s.recent()[1].lat, 3.46);
  s.restore('nope');
  assert.equal(s.size, 2);
});

import { csvCell } from '../api/sightingsStore.ts';

test('csv cells are quoted when needed and formulas are neutralised', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell(12.97), '12.97');
});

test('toCsv has a header, newest first, ISO times and rounded positions', () => {
  let t = Date.UTC(2026, 11, 15, 10, 0, 0);
  const store = new SightingsStore(10, () => t);
  store.add('Naja_naja', 12.971598, 77.594563);
  t += 60_000;
  store.add('Echis_carinatus', 26.91, 75.78);
  const lines = store.toCsv().trim().split('\n');
  assert.equal(lines[0], 'species,lat,lng,reported_at');
  assert.equal(lines[1], 'Echis_carinatus,26.91,75.78,2026-12-15T10:01:00.000Z');
  assert.equal(lines[2], 'Naja_naja,12.97,77.59,2026-12-15T10:00:00.000Z');
});

test('a repeat of the same species in the same spot within a minute is ignored', () => {
  let t = 1_000_000;
  const store = new SightingsStore(10, () => t);
  assert.ok(store.addIfNew('Naja_naja', 12.971, 77.594));
  t += 10_000;
  assert.equal(store.addIfNew('Naja_naja', 12.9712, 77.5941), null); // rounds to the same ~1 km cell
  assert.equal(store.size, 1);
});

test('a different species, a different place or a later time is recorded', () => {
  let t = 1_000_000;
  const store = new SightingsStore(10, () => t);
  store.addIfNew('Naja_naja', 12.97, 77.59);
  assert.ok(store.addIfNew('Echis_carinatus', 12.97, 77.59));
  assert.ok(store.addIfNew('Naja_naja', 13.5, 77.59));
  t += 61_000;
  assert.ok(store.addIfNew('Naja_naja', 12.97, 77.59));
  assert.equal(store.size, 4);
});
