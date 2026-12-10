import test from 'node:test';
import assert from 'node:assert/strict';
import { localTriage } from '../src/services/localTriage.ts';

test('nerve symptoms are critical and neurotoxic', () => {
  const r = localTriage('Left hand', ['breathing'], ['Trouble breathing']);
  assert.equal(r.venomType, 'NEUROTOXIC');
  assert.equal(r.severity, 'CRITICAL');
  assert.equal(r.offline, true);
});

test('bleeding is critical and hemotoxic', () => {
  const r = localTriage('Foot', ['bleeding'], ['Bleeding']);
  assert.equal(r.venomType, 'HEMOTOXIC');
  assert.equal(r.severity, 'CRITICAL');
});

test('nerve signs take priority over bleeding, and the summary mentions both', () => {
  const r = localTriage('Leg', ['vision', 'bleeding'], []);
  assert.equal(r.venomType, 'NEUROTOXIC');
  assert.match(r.summary, /nerves and the blood/);
});

test('local swelling alone is cytotoxic but never downgraded below moderate', () => {
  const r = localTriage('Ankle', ['swelling', 'pain'], ['Swelling', 'Pain']);
  assert.equal(r.venomType, 'CYTOTOXIC');
  assert.equal(r.severity, 'MODERATE');
});

test('no symptoms is still treated as urgent', () => {
  const r = localTriage('Hand', [], []);
  assert.equal(r.venomType, 'UNKNOWN');
  assert.equal(r.severity, 'MODERATE');
  assert.match(r.summary, /doctor/);
  assert.ok(r.physicianNotes.some((n) => n.includes('No other symptoms')));
});

test('physician notes include the bite location and symptom labels', () => {
  const r = localTriage('Right arm', ['pain'], ['Pain', 'Swelling']);
  assert.ok(r.physicianNotes.includes('Bitten on: Right arm'));
  assert.ok(r.physicianNotes.includes('Symptoms: Pain, Swelling'));
});

test('offline results carry zero confidence', () => {
  assert.equal(localTriage('Hand', ['pain'], []).confidence, 0);
});
