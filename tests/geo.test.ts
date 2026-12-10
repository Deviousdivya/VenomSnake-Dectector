import test from 'node:test';
import assert from 'node:assert/strict';
import { mapsPinUrl } from '../src/lib/geo.ts';
import { haversineKm } from '../src/services/hospitalService.ts';
import { cn } from '../src/lib/utils.ts';

test('mapsPinUrl builds a Google Maps link', () => {
  assert.equal(mapsPinUrl({ lat: 12.97, lng: 77.59 }), 'https://www.google.com/maps?q=12.97,77.59');
});

test('haversineKm is zero for identical points', () => {
  assert.equal(haversineKm(12.9, 77.5, 12.9, 77.5), 0);
});

test('haversineKm matches a known distance (Delhi to Mumbai is about 1150 km)', () => {
  const d = haversineKm(28.6139, 77.209, 19.076, 72.8777);
  assert.ok(d > 1100 && d < 1200, `got ${d}`);
});

test('haversineKm is symmetric', () => {
  assert.ok(Math.abs(haversineKm(10, 20, 30, 40) - haversineKm(30, 40, 10, 20)) < 1e-9);
});

test('cn merges conflicting tailwind classes and drops falsy values', () => {
  assert.equal(cn('p-2', false && 'hidden', 'p-4'), 'p-4');
});
