# Security and privacy

This app gives first-aid guidance in a snakebite emergency, so it keeps as little about a person as it can.

## What is and is not kept
- Photos are analysed on the device by default and are not stored by the server.
- A reported sighting keeps only the species, a position rounded to about 1 km, and a time. Exact coordinates are never stored or logged.
- Request logs hold method, path (no query string), status, time and a request id. Never bodies, photos or locations.
- `SIGHTINGS_FILE` is off by default; if you turn it on, the file holds only those rounded reports.

## Protections
- helmet security headers, a rate limit (100 requests per 15 minutes per client), body size limits and JSON error responses.
- Input validation on every route; species lookups are own-property only.
- The CSV export neutralises spreadsheet formulas.

## Reporting a problem
Open a private security advisory on GitHub instead of a public issue, and do not attach photos of people or exact locations.

## Not medical advice
The app is general information. It never replaces a doctor. In a snakebite emergency call 108 or 112 immediately.
