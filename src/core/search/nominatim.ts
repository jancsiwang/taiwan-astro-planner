// OpenStreetMap Nominatim place search, used only on an explicit search action (no autocomplete).
// Policy: https://operations.osmfoundation.org/policies/nominatim/ — max 1 request/s, cache results,
// show attribution, be able to switch the endpoint (read 20261223).
import { normalizeZh } from './text';

export const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
export const NOMINATIM_POLICY_URL = 'https://operations.osmfoundation.org/policies/nominatim/';
const DEFAULT_MIN_INTERVAL_MS = 1100;

export interface PlaceResult {
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  type: string;
}

interface RawPlace {
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  type?: string;
  category?: string;
}

export function createNominatimClient(deps: {
  fetchFn: typeof fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  minIntervalMs?: number;
}): { search(q: string): Promise<PlaceResult[]> } {
  const minInterval = deps.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const cache = new Map<string, Promise<PlaceResult[]>>();
  let lastRequestAt = -Infinity;
  // Serialise requests so the interval holds even when searches overlap.
  let queue: Promise<unknown> = Promise.resolve();

  const request = async (q: string): Promise<PlaceResult[]> => {
    const wait = lastRequestAt + minInterval - deps.now();
    if (wait > 0) await deps.sleep(wait);
    lastRequestAt = deps.now();
    const params = new URLSearchParams({ q, format: 'jsonv2', countrycodes: 'tw', limit: '5', 'accept-language': 'zh-TW' });
    const res = await deps.fetchFn(`${NOMINATIM_ENDPOINT}?${params}`);
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const raw = (await res.json()) as RawPlace[];
    return raw.map((r) => ({
      name: r.name || r.display_name.split(',')[0],
      displayName: r.display_name,
      lat: Number(r.lat),
      lon: Number(r.lon),
      type: [r.category, r.type].filter(Boolean).join('/'),
    }));
  };

  return {
    search(q: string) {
      const key = normalizeZh(q);
      const hit = cache.get(key);
      if (hit) return hit;
      const p = queue.then(() => request(q.trim()));
      queue = p.catch(() => undefined);
      cache.set(key, p);
      p.catch(() => cache.delete(key));
      return p;
    },
  };
}
