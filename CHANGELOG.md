# Changelog

## Unreleased
### Added
- Unit and API tests (`npm test`), GitHub Actions CI (type-check, tests, coverage summary, build), Dockerfile.
- Sightings feed: in-memory store, `GET /api/sightings`, `/api/sightings/grid` (heat map), `/api/sightings.csv`, optional `SIGHTINGS_FILE` persistence.
- `GET /api/species`, `/api/species/:id`, `/api/ready`, `X-Request-Id` on every response and one privacy-safe log line per request.
- JSON errors for unknown paths, invalid JSON and oversized bodies; `docs/openapi.json`.

### Changed
- Sighting coordinates are no longer printed to the console; they are rounded to about 1 km when stored.

## 1.0.0
- Initial release: on-device snake identification, symptom triage, hospital finder, first-aid guidance.
