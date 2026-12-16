import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

// A bounded, in-memory store for snake sightings. Until now a sighting was only written to the console.
// It keeps the newest `capacity` reports, never stores precise positions (coordinates are rounded to ~1 km),
// and summarises them by species. On serverless hosts the store lives as long as the warm instance, so treat it
// as a best-effort live feed rather than a database; swap `SightingsStore` for a real one behind the same methods.

export interface Sighting {
  species: string;
  lat: number;
  lng: number;
  at: number;
}

export interface GridCell {
  /** south-west corner of the cell */
  lat: number;
  lng: number;
  count: number;
}

export interface SpeciesCount {
  species: string;
  count: number;
}

/** Rounds to two decimal places (about 1 km), so a stored report cannot reveal an exact address. */
export const coarsen = (n: number): number => Math.round(n * 100) / 100;

/** One CSV cell, quoted when needed, with a leading =, +, - or @ neutralised so a spreadsheet never runs it as a formula. */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export class SightingsStore {
  private items: Sighting[] = [];

  constructor(private readonly capacity = 500, private readonly now: () => number = Date.now) {}

  add(species: string, lat: number, lng: number): Sighting {
    const item: Sighting = { species: species.trim(), lat: coarsen(lat), lng: coarsen(lng), at: this.now() };
    this.items.push(item);
    if (this.items.length > this.capacity) this.items.splice(0, this.items.length - this.capacity);
    return item;
  }

  /**
   * Like add(), but ignores a repeat of the same species in the same ~1 km spot within `windowMs` (default one
   * minute), so a double tap or a retry does not inflate the counts. Returns the stored report, or null if it was a repeat.
   */
  addIfNew(species: string, lat: number, lng: number, windowMs = 60_000): Sighting | null {
    const name = species.trim();
    const cLat = coarsen(lat), cLng = coarsen(lng);
    const cutoff = this.now() - windowMs;
    for (let i = this.items.length - 1; i >= 0 && this.items[i].at >= cutoff; i--) {
      const s = this.items[i];
      if (s.species === name && s.lat === cLat && s.lng === cLng) return null;
    }
    return this.add(name, lat, lng);
  }

  get size(): number {
    return this.items.length;
  }

  /** Newest first. `sinceMs` limits the age of the reports returned. */
  recent(limit = 50, sinceMs?: number): Sighting[] {
    const cutoff = sinceMs === undefined ? -Infinity : this.now() - sinceMs;
    return this.items.filter((s) => s.at >= cutoff).slice(-limit).reverse();
  }

  /** Counts per species, most reported first. */
  summary(sinceMs?: number): SpeciesCount[] {
    const cutoff = sinceMs === undefined ? -Infinity : this.now() - sinceMs;
    const counts = new Map<string, number>();
    for (const s of this.items) if (s.at >= cutoff) counts.set(s.species, (counts.get(s.species) ?? 0) + 1);
    return [...counts].map(([species, count]) => ({ species, count })).sort((a, b) => b.count - a.count || a.species.localeCompare(b.species));
  }

  /**
   * Counts per map cell (default 0.1 degrees, about 11 km), busiest first, for a heat map. Only counts are returned,
   * never individual reports.
   */
  grid(cellDegrees = 0.1, sinceMs?: number): GridCell[] {
    const cutoff = sinceMs === undefined ? -Infinity : this.now() - sinceMs;
    const cells = new Map<string, GridCell>();
    for (const s of this.items) {
      if (s.at < cutoff) continue;
      const lat = Math.floor(s.lat / cellDegrees + 1e-9) * cellDegrees;
      const lng = Math.floor(s.lng / cellDegrees + 1e-9) * cellDegrees;
      const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
      const cell = cells.get(key) ?? { lat: Number(lat.toFixed(4)), lng: Number(lng.toFixed(4)), count: 0 };
      cell.count += 1;
      cells.set(key, cell);
    }
    return [...cells.values()].sort((a, b) => b.count - a.count || a.lat - b.lat || a.lng - b.lng);
  }

  /** Plain data for saving. */
  toJSON(): Sighting[] {
    return this.items.map((s) => ({ ...s }));
  }

  /** Replaces the contents with saved reports, ignoring anything malformed and keeping only the newest `capacity`. */
  restore(data: unknown): void {
    if (!Array.isArray(data)) return;
    const ok = data.filter(
      (s): s is Sighting =>
        typeof s?.species === 'string' && s.species.length > 0 && s.species.length <= 120 &&
        Number.isFinite(s.lat) && Math.abs(s.lat) <= 90 && Number.isFinite(s.lng) && Math.abs(s.lng) <= 180 && Number.isFinite(s.at),
    );
    this.items = ok.map((s) => ({ species: s.species, lat: coarsen(s.lat), lng: coarsen(s.lng), at: s.at })).slice(-this.capacity);
  }

  /** Writes to a temporary file and renames it, so a crash can never leave a half-written file. */
  saveToFile(path: string): void {
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.toJSON()));
    renameSync(tmp, path);
  }

  /** Loads reports from a file if it exists and is readable; a missing or corrupt file just means an empty store. */
  loadFromFile(path: string): void {
    try {
      if (existsSync(path)) this.restore(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      /* corrupt file: start empty */
    }
  }

  /** Newest first, as CSV with an ISO timestamp (positions are already rounded to ~1 km). */
  toCsv(limit = 500, sinceMs?: number): string {
    const rows = this.recent(limit, sinceMs).map((s) => [s.species, s.lat, s.lng, new Date(s.at).toISOString()].map(csvCell).join(','));
    return ['species,lat,lng,reported_at', ...rows].join('\n') + '\n';
  }
}
