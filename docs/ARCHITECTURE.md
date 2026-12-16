# Architecture

```
 Browser (React + Vite PWA)
   ├─ on-device ONNX model identifies the snake  ── no photo leaves the phone by default
   ├─ localTriage: cautious rule-based symptom guidance (works offline)
   └─ calls /api/*  ──►  Express app (api/server.ts)
                           ├─ /api/sightings*  ──► SightingsStore (bounded, ~1 km positions)
                           ├─ /api/species*    ──► speciesKb (shared with the UI)
                           ├─ /api/hospitals   ──► OpenStreetMap Overpass / Nominatim (cached)
                           ├─ /api/metrics, /api/ready, /api/health
                           └─ optional Gemini calls for the cloud fallback
```

## Layers of defence in the API
1. Request id and one privacy-safe log line per request.
2. helmet headers, CORS, a per-client rate limit, body size limits.
3. Validation of every input; own-property lookups only.
4. JSON errors for unknown paths, bad JSON and oversized bodies.

## Where state lives
| State | Where | Notes |
| :--- | :--- | :--- |
| Sightings | `SightingsStore` in memory; optional `SIGHTINGS_FILE` | Best-effort on serverless. Swap the class for a database behind the same methods to scale out. |
| Hospital lookups | `node-cache`, one hour | Keyed on a ~100 m grid, so nearby requests share a lookup. |
| Rate-limit counters | in memory | Use the platform's limiter when running several instances. |
| Metrics | in memory | Scrape `/api/metrics`; set `METRICS_TOKEN` when public. |

## Testing
`npm test` runs Node's built-in runner against the pure logic and the Express app (each file in its own process, so global state such as the rate limiter starts clean). `docs/openapi.json` is checked against the routes in `api/server.ts`.

## Scaling path
- Replace `SightingsStore` with a database and add a time-to-live job.
- Move rate limiting and caching to shared storage (for example Redis).
- Keep the safety-critical flows (identification, triage, 108 and 112 guidance) on-device and offline.
