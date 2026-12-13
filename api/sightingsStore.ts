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

export interface SpeciesCount {
  species: string;
  count: number;
}

/** Rounds to two decimal places (about 1 km), so a stored report cannot reveal an exact address. */
export const coarsen = (n: number): number => Math.round(n * 100) / 100;

export class SightingsStore {
  private items: Sighting[] = [];

  constructor(private readonly capacity = 500, private readonly now: () => number = Date.now) {}

  add(species: string, lat: number, lng: number): Sighting {
    const item: Sighting = { species: species.trim(), lat: coarsen(lat), lng: coarsen(lng), at: this.now() };
    this.items.push(item);
    if (this.items.length > this.capacity) this.items.splice(0, this.items.length - this.capacity);
    return item;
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
}
