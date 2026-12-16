// A small typed client for the app's own API. One place for timeouts, error handling and query building, so a
// component never has to repeat fetch boilerplate or parse error bodies itself.

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface SightingSummary {
  hours: number;
  total: number;
  bySpecies: { species: string; count: number }[];
  recent: { species: string; lat: number; lng: number; at: number }[];
}
export interface GridResult {
  hours: number;
  cell: number;
  cells: { lat: number; lng: number; count: number }[];
}
export interface SpeciesInfo {
  id: string;
  name: string;
  scientific: string;
  venomous: boolean;
  blurb: string;
  antivenom?: string;
}

const qs = (params: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
};

/** GETs JSON with a timeout. Network failures and 5xx/429 are marked retryable; other 4xx are not. */
export async function getJson<T>(path: string, timeoutMs = 10_000, fetchImpl: typeof fetch = fetch): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(path, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        if (typeof body?.error === 'string') message = body.error;
      } catch { /* not JSON: keep the generic message */ }
      throw new ApiError(message, res.status, res.status >= 500 || res.status === 429);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const aborted = (e as Error)?.name === 'AbortError';
    throw new ApiError(aborted ? 'The request took too long.' : 'Could not reach the server.', 0, true);
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  sightings: (opts: { hours?: number; limit?: number } = {}) => getJson<SightingSummary>(`/api/sightings${qs(opts)}`),
  grid: (opts: { hours?: number; cell?: 0.05 | 0.1 | 0.5 | 1 } = {}) => getJson<GridResult>(`/api/sightings/grid${qs(opts)}`),
  species: (venomous?: boolean) => getJson<{ count: number; species: SpeciesInfo[] }>(`/api/species${qs({ venomous: venomous === undefined ? undefined : String(venomous) })}`),
  oneSpecies: (id: string) => getJson<SpeciesInfo>(`/api/species/${encodeURIComponent(id)}`),
};
