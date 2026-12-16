import test from 'node:test';
import assert from 'node:assert/strict';
import { Metrics } from '../api/metrics.ts';

test('requests are counted by method, route and status class', () => {
  const m = new Metrics();
  m.record('GET', '/api/health', 200, 3);
  m.record('GET', '/api/health', 200, 5);
  m.record('GET', '/api/health', 404, 1);
  m.record('POST', '/api/sightings', 400, 2);
  assert.equal(m.total, 4);
  const text = m.render();
  assert.match(text, /http_requests_total\{method="GET",route="\/api\/health",status="2xx"\} 2/);
  assert.match(text, /http_requests_total\{method="GET",route="\/api\/health",status="4xx"\} 1/);
  assert.match(text, /http_requests_total\{method="POST",route="\/api\/sightings",status="4xx"\} 1/);
  assert.match(text, /http_request_duration_ms_sum\{method="GET",route="\/api\/health",status="2xx"\} 8/);
});

test('output follows the Prometheus text format', () => {
  const text = new Metrics().render({ sightings_stored: 7 });
  assert.match(text, /^# HELP http_requests_total /);
  assert.match(text, /# TYPE process_uptime_seconds gauge/);
  assert.match(text, /\nsightings_stored 7\n$/);
  assert.ok(text.endsWith('\n'));
});

test('label values are escaped so a route can never break the format', () => {
  const m = new Metrics();
  m.record('GET', 'weird"\\route\n', 200, 1);
  const line = m.render().split('\n').find((l) => l.startsWith('http_requests_total{'))!;
  assert.ok(!line.includes('\n'));
  assert.match(line, /route="weird\\"\\\\route\\n"/);
});

test('an empty registry still renders valid output', () => {
  assert.equal(new Metrics().total, 0);
  assert.ok(new Metrics().render().includes('process_uptime_seconds'));
});
