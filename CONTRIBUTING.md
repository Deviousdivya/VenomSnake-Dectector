# Contributing

This app gives first-aid guidance during snakebite emergencies, so **safety and honesty come first**.

## Setup
```bash
npm install
cp .env.example .env.local
npm run dev
```

## Before a pull request
```bash
npm run lint
npm test
npm run build
```

## Rules of thumb
- Never weaken a safety message. Warning signs may only raise urgency, never lower it.
- Keep `src/data/speciesKb.ts` in sync with `public/models/head.json`; a test enforces this.
- Do not store or log photos or exact locations. Sightings are rounded to about 1 km.
- Medical facts need a trusted source (WHO, national guidelines). Say "a doctor decides" rather than giving doses.
- Add a test for new logic. Tests use Node's built-in runner (`tests/*.test.ts`).
