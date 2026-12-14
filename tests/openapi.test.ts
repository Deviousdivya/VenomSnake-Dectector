import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const spec = JSON.parse(read('../docs/openapi.json'));

test('every route in the server is documented, and nothing extra is', () => {
  const routes = [...read('../api/server.ts').matchAll(/app\.(?:get|post)\('(\/api\/[^']+)'/g)].map((m) => m[1].replace(/:(\w+)/g, '{$1}'));
  assert.deepEqual([...new Set(routes)].sort(), Object.keys(spec.paths).sort());
});

test('documented methods match the code', () => {
  const src = read('../api/server.ts');
  for (const [path, ops] of Object.entries<Record<string, unknown>>(spec.paths)) {
    const express = path.replace(/\{(\w+)\}/g, ':$1');
    for (const method of Object.keys(ops)) assert.ok(src.includes(`app.${method}('${express}'`), `${method.toUpperCase()} ${path} not in server.ts`);
  }
});

test('limits in the description match the code', () => {
  const post = spec.paths['/api/sightings'].post.requestBody.content['application/json'].schema.properties.species;
  assert.equal(post.maxLength, 120);
  assert.match(read('../api/server.ts'), /species\.length > 120/);
});
