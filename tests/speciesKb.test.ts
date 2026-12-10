import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPECIES_KB, BITE_STEPS, GENERIC_PRECAUTIONS } from '../src/data/speciesKb.ts';

const head = JSON.parse(readFileSync(new URL('../public/models/head.json', import.meta.url), 'utf8')) as {
  species: string[];
  danger: string[];
};

test('every species the model can predict has a knowledge-base entry', () => {
  for (const id of head.species) assert.ok(SPECIES_KB[id], `missing KB entry for ${id}`);
});

test('the knowledge base has no entries the model cannot predict', () => {
  for (const id of Object.keys(SPECIES_KB)) assert.ok(head.species.includes(id), `${id} is not in head.json`);
});

test('the venomous flag matches the model danger list', () => {
  for (const id of head.species) {
    assert.equal(SPECIES_KB[id].venomous, head.danger.includes(id), `venomous flag mismatch for ${id}`);
  }
});

test('venomous species carry antivenom guidance, harmless ones do not', () => {
  for (const [id, s] of Object.entries(SPECIES_KB)) {
    assert.equal(Boolean(s.antivenom), s.venomous, `antivenom/venomous mismatch for ${id}`);
  }
});

test('entries are fully filled in and the scientific name matches the key', () => {
  for (const [id, s] of Object.entries(SPECIES_KB)) {
    assert.ok(s.name && s.blurb, `${id} has empty text`);
    assert.equal(s.scientific.replace(' ', '_'), id);
  }
});

test('first-aid steps start with calling emergency services and warn against cutting', () => {
  assert.match(BITE_STEPS[0], /108/);
  assert.ok(BITE_STEPS.some((s) => /do not cut/i.test(s)));
  assert.ok(GENERIC_PRECAUTIONS.length > 0);
});
