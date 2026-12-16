import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import NodeCache from 'node-cache';
import { randomUUID } from 'node:crypto';
import { SightingsStore } from './sightingsStore.js';
import { Metrics } from './metrics.js';
import { SPECIES_KB } from '../src/data/speciesKb.js';

const app = express();

// Trust the reverse proxy to correctly identify client IPs
app.set('trust proxy', 1);

// -- 🚀 1. PERFORMANCE LAYER: Caching (Simulated Redis) --
const apiCache = new NodeCache({ stdTTL: 3600, checkperiod: 600 }); // Cache for 1 hour

const sightings = new SightingsStore();
const metrics = new Metrics();

// Optional persistence: set SIGHTINGS_FILE to keep the feed across restarts (needs a writable disk, so not on Vercel).
const SIGHTINGS_FILE = process.env.SIGHTINGS_FILE;
if (SIGHTINGS_FILE) sightings.loadFromFile(SIGHTINGS_FILE);
let saveTimer: NodeJS.Timeout | undefined;
function scheduleSave() {
  if (!SIGHTINGS_FILE || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    try {
      sightings.saveToFile(SIGHTINGS_FILE);
    } catch (e) {
      console.warn('Could not save sightings:', (e as Error).message);
    }
  }, 1000);
  saveTimer.unref();
}

// -- 🛡️ 2. SECURITY SHIELD (Protection) --
app.use(helmet({
  contentSecurityPolicy: false, 
}));

// Give every request an id (or keep a sane one sent by a proxy) so a failure can be traced without logging user data.
app.use((req, res, next) => {
  const incoming = req.get('x-request-id');
  const id = incoming && /^[A-Za-z0-9._-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', id);
  next();
});

// One line per request: method, path (no query string), status and time. Never bodies, photos or locations.
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    // the route pattern (never the raw URL) keeps the metric labels bounded
    metrics.record(req.method, req.route?.path ?? 'unmatched', res.statusCode, ms);
    if (process.env.LOG_REQUESTS === 'false') return;
    console.log(JSON.stringify({ id: res.getHeader('X-Request-Id'), method: req.method, path: req.path, status: res.statusCode, ms: Math.round(ms) }));
  });
  next();
});

app.use(cors());
app.use(express.json({ limit: '15mb' })); // Increased for image uploads

// Rate Limiting: 100 requests per 15 minutes per IP
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: { error: 'Too many requests, please try again later.' }
});
app.use('/api/', limiter);

// -- 📡 4. GLOBAL INTEL & SIGHTINGS --
app.post('/api/sightings', async (req, res) => {
  const { species, location } = req.body ?? {};
  // Validate input: a missing or malformed body used to throw here and crash the request.
  if (
    typeof species !== 'string' || species.length === 0 || species.length > 120 ||
    typeof location?.lat !== 'number' || typeof location?.lng !== 'number' ||
    Math.abs(location.lat) > 90 || Math.abs(location.lng) > 180
  ) {
    return res.status(400).json({ error: 'A species name and valid coordinates are required.' });
  }
  if (sightings.addIfNew(species, location.lat, location.lng)) scheduleSave();
  res.json({ status: 'recorded' });
});

// Recent community reports (positions are rounded to ~1 km) and a per-species count for the last `hours` (default 24, max 168).
app.get('/api/sightings', (req, res) => {
  const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 24));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const since = hours * 3600_000;
  res.json({ hours, total: sightings.size, bySpecies: sightings.summary(since), recent: sightings.recent(limit, since) });
});

// Recent reports and a count for one species (id must be a species the model knows).
app.get('/api/sightings/species/:id', (req, res) => {
  if (!Object.hasOwn(SPECIES_KB, req.params.id)) return res.status(404).json({ error: 'Unknown species.' });
  const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 24));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const since = hours * 3600_000;
  const recent = sightings.recent(sightings.size, since).filter((s) => s.species === req.params.id).slice(0, limit);
  res.json({ species: req.params.id, hours, count: sightings.summary(since).find((s) => s.species === req.params.id)?.count ?? 0, recent });
});

// The same reports as a CSV download for researchers and forest departments (positions rounded to ~1 km).
app.get('/api/sightings.csv', (req, res) => {
  const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 24));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sightings.csv"' });
  res.send(sightings.toCsv(500, hours * 3600_000));
});

// Heat-map data: report counts per map cell (default ~11 km), never individual reports.
app.get('/api/sightings/grid', (req, res) => {
  const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 24));
  const cell = [0.05, 0.1, 0.5, 1].includes(Number(req.query.cell)) ? Number(req.query.cell) : 0.1;
  res.json({ hours, cell, cells: sightings.grid(cell, hours * 3600_000) });
});

// The species the on-device model recognises, with the plain-language facts shown in the app (general information, not medical advice).
app.get('/api/species', (req, res) => {
  const venomous = req.query.venomous;
  const list = Object.entries(SPECIES_KB)
    .filter(([, s]) => (venomous === 'true' ? s.venomous : venomous === 'false' ? !s.venomous : true))
    .map(([id, s]) => ({ id, ...s }));
  res.set('Cache-Control', 'public, max-age=3600').json({ count: list.length, species: list });
});

app.get('/api/species/:id', (req, res) => {
  const species = Object.hasOwn(SPECIES_KB, req.params.id) ? SPECIES_KB[req.params.id] : undefined;
  if (!species) return res.status(404).json({ error: 'Unknown species.' });
  res.set('Cache-Control', 'public, max-age=3600').json({ id: req.params.id, ...species });
});

app.get('/api/news', async (req, res) => {
  // No made-up headlines: when no live news is available the site shows trusted resource links instead.
  const fallbackNews: any[] = [];

  const apiKey = process.env.NEWS_API_KEY;
  if (!apiKey) {
    return res.json({ articles: fallbackNews, status: 'fallback' });
  }

  try {
    const response = await fetch(`https://newsapi.org/v2/everything?q=snakes+antivenom+herpetology&sortBy=publishedAt&pageSize=10&apiKey=${apiKey}`);
    const data = await response.json();

    if (data.status === 'ok' && data.articles.length > 0) {
      const articles = data.articles.map((art: any, idx: number) => ({
        id: idx.toString(),
        title: art.title,
        excerpt: art.description,
        imageUrl: art.urlToImage || undefined,
        url: art.url,
        category: 'Field Report', // NEWSAPI doesn't provide this, so we tag it
        date: new Date(art.publishedAt).toLocaleDateString()
      }));
      res.json({ articles });
    } else {
      console.warn("NewsAPI empty or failed. Using fallback.");
      res.json({ articles: fallbackNews, status: 'fallback' });
    }
  } catch (error) {
    console.error("News sync failed", error);
    res.json({ articles: fallbackNews, status: 'fallback' });
  }
});

// -- 🏥 NEARBY HOSPITALS (OpenStreetMap Overpass) --
// Done on the server so the request carries an identifying User-Agent (the Overpass operators ask for one and rate-limit
// anonymous traffic), results are cached, and coordinates travel in a POST body rather than a loggable URL.
const hospitalCache = new NodeCache({ stdTTL: 6 * 3600, checkperiod: 600 });
// Public Overpass servers are best-effort and sometimes slow or unavailable, so several are tried in turn.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const UA = 'VenomSnakeDetector/1.0 (+https://venom-snake-dectector.vercel.app; snakebite help app)';

// Source 1: Overpass (richest data: phone, operator, emergency dept.). Public servers are tried in turn.
async function hospitalsFromOverpass(q: string): Promise<any[]> {
  let last: unknown;
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      const upstream = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': '*/*', 'User-Agent': UA },
        body: 'data=' + encodeURIComponent(q),
        signal: ctrl.signal,
      }).finally(() => clearTimeout(timer));
      if (!upstream.ok) throw new Error(`Overpass ${upstream.status}`);
      const data: any = await upstream.json();
      return data.elements ?? [];
    } catch (e) {
      last = e;
      console.warn(`Overpass lookup failed at ${url}:`, (e as Error).message);
    }
  }
  throw last ?? new Error('Overpass unavailable');
}

// Source 2: Nominatim (OpenStreetMap's search). Fewer details but fast and reliable; results are reshaped to look like Overpass elements.
async function hospitalsFromNominatim(lat: number, lng: number, radiusM: number): Promise<any[]> {
  const search = async (rad: number): Promise<any[]> => {
    const dLat = rad / 111000;
    const dLng = rad / (111000 * Math.max(Math.cos((lat * Math.PI) / 180), 0.2));
    const url =
      `https://nominatim.openstreetmap.org/search?amenity=hospital&bounded=1&format=jsonv2&limit=40&extratags=1` +
      `&viewbox=${lng - dLng},${lat + dLat},${lng + dLng},${lat - dLat}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const upstream = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' }, signal: ctrl.signal });
      if (!upstream.ok) throw new Error(`Nominatim ${upstream.status}`);
      const rows: any[] = await upstream.json();
      return rows.map((x) => ({
        type: 'node',
        id: x.place_id,
        lat: parseFloat(x.lat),
        lon: parseFloat(x.lon),
        tags: { ...(x.extratags ?? {}), name: x.name || String(x.display_name ?? '').split(',')[0] },
      }));
    } finally {
      clearTimeout(timer);
    }
  };
  // Nominatim ranks by importance, not distance: search a tight area first so the truly nearest hospitals are included in a dense city,
  // and only widen the area when few are found (rural).
  let found = await search(Math.min(radiusM, 6000));
  if (found.length < 3 && radiusM > 6000) found = await search(radiusM);
  return found;
}

app.post('/api/hospitals', async (req, res) => {
  const { lat, lng, radius } = req.body ?? {};
  if (
    typeof lat !== 'number' || typeof lng !== 'number' ||
    !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180
  ) {
    return res.status(400).json({ error: 'Valid coordinates are required.' });
  }
  const r = radius === 50000 ? 50000 : 15000;
  const key = `${lat.toFixed(3)},${lng.toFixed(3)},${r}`; // ~100 m grid: nearby requests share one lookup
  const hit = hospitalCache.get<any[]>(key);
  if (hit) return res.json({ elements: hit, cached: true });

  const q = `[out:json][timeout:20];(node["amenity"="hospital"](around:${r},${lat},${lng});way["amenity"="hospital"](around:${r},${lat},${lng}););out center tags 40;`;
  try {
    // In an emergency, speed matters: whichever source answers first wins.
    const elements = await Promise.any([hospitalsFromOverpass(q), hospitalsFromNominatim(lat, lng, r)]);
    hospitalCache.set(key, elements);
    return res.json({ elements });
  } catch (e) {
    console.warn('All hospital sources failed');
    return res.status(502).json({ error: 'Hospital lookup is unavailable right now.' });
  }
});

// Readiness for orchestrators: unlike /api/health it reports what the instance is holding.
app.get('/api/ready', (req, res) => {
  res.json({ status: 'ready', sightings: sightings.size, persistence: Boolean(SIGHTINGS_FILE), uptimeSeconds: Math.round(process.uptime()) });
});

// Prometheus metrics. Set METRICS_TOKEN to require 'Authorization: Bearer <token>'; leave it unset for local use.
app.get('/api/metrics', (req, res) => {
  const token = process.env.METRICS_TOKEN;
  if (token && req.get('authorization') !== `Bearer ${token}`) return res.status(401).json({ error: 'Unauthorized.' });
  res.type('text/plain; version=0.0.4').send(metrics.render({ sightings_stored: sightings.size }));
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), memory: process.memoryUsage().rss });
});

// Unknown API paths and body-parser failures answer in JSON (they used to fall through to an HTML error page).
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

app.use('/api', (err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
  console.error('Unhandled API error:', err?.message ?? err); // message only: never the request body
  res.status(500).json({ error: 'Something went wrong.' });
});

// Export for Vercel
export default app;
