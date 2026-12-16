import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, api, getJson } from '../src/lib/api.ts';

const json = (status: number, body: unknown) => (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;

test('a successful response is parsed', async () => {
  assert.deepEqual(await getJson('/x', 1000, json(200, { ok: true })), { ok: true });
});

test('the server error message is used and 4xx is not retryable', async () => {
  await assert.rejects(getJson('/x', 1000, json(404, { error: 'Unknown species.' })), (e: ApiError) => e.message === 'Unknown species.' && e.status === 404 && e.retryable === false);
});

test('5xx and 429 are retryable', async () => {
  for (const status of [500, 502, 429]) {
    await assert.rejects(getJson('/x', 1000, json(status, {})), (e: ApiError) => e.retryable === true && e.status === status);
  }
});

test('a non-JSON error body falls back to a generic message', async () => {
  const f = (() => Promise.resolve(new Response('<html>oops</html>', { status: 500 }))) as unknown as typeof fetch;
  await assert.rejects(getJson('/x', 1000, f), (e: ApiError) => e.message === 'Request failed (500)');
});

test('a network failure is a retryable status-0 error', async () => {
  const f = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch;
  await assert.rejects(getJson('/x', 1000, f), (e: ApiError) => e.status === 0 && e.retryable && /reach/.test(e.message));
});

test('a slow server times out with a clear message', async () => {
  const f = ((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))) as unknown as typeof fetch;
  await assert.rejects(getJson('/x', 20, f), (e: ApiError) => /too long/.test(e.message) && e.retryable);
});

test('helpers build the right URLs', async () => {
  const seen: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((u: string) => { seen.push(u); return Promise.resolve(new Response('{}', { status: 200 })); }) as unknown as typeof fetch;
  try {
    await api.sightings({ hours: 6, limit: 10 });
    await api.sightings();
    await api.grid({ cell: 0.5 });
    await api.species(true);
    await api.species();
    await api.oneSpecies('Naja naja/x');
  } finally { globalThis.fetch = real; }
  assert.deepEqual(seen, ['/api/sightings?hours=6&limit=10', '/api/sightings', '/api/sightings/grid?cell=0.5', '/api/species?venomous=true', '/api/species', '/api/species/Naja%20naja%2Fx']);
});
