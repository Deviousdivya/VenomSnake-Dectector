// Request counters in the Prometheus text format. In memory and per process, with a fixed set of label values
// (method, route pattern, status class) so a client can never make the number of series grow without bound.

export class Metrics {
  private counts = new Map<string, number>();
  private durationMs = new Map<string, number>();
  readonly startedAt = Date.now();

  /** `route` must be a route pattern such as /api/species/:id, never the raw URL. */
  record(method: string, route: string, status: number, ms: number): void {
    const key = `${method}|${route}|${Math.floor(status / 100)}xx`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    this.durationMs.set(key, (this.durationMs.get(key) ?? 0) + ms);
  }

  get total(): number {
    let n = 0;
    for (const v of this.counts.values()) n += v;
    return n;
  }

  /** Prometheus exposition format. `extra` adds simple gauges such as the number of stored sightings. */
  render(extra: Record<string, number> = {}): string {
    const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
    const labels = (key: string) => {
      const [method, route, status] = key.split('|');
      return `method="${esc(method)}",route="${esc(route)}",status="${status}"`;
    };
    const keys = [...this.counts.keys()].sort();
    const lines = ['# HELP http_requests_total Requests handled, by method, route and status class.', '# TYPE http_requests_total counter'];
    for (const k of keys) lines.push(`http_requests_total{${labels(k)}} ${this.counts.get(k)}`);
    lines.push('# HELP http_request_duration_ms_sum Total time spent handling requests, in milliseconds.', '# TYPE http_request_duration_ms_sum counter');
    for (const k of keys) lines.push(`http_request_duration_ms_sum{${labels(k)}} ${Math.round(this.durationMs.get(k) ?? 0)}`);
    lines.push('# HELP process_uptime_seconds Seconds since this instance started.', '# TYPE process_uptime_seconds gauge', `process_uptime_seconds ${Math.round((Date.now() - this.startedAt) / 1000)}`);
    for (const [name, value] of Object.entries(extra)) lines.push(`# TYPE ${name} gauge`, `${name} ${value}`);
    return lines.join('\n') + '\n';
  }
}
