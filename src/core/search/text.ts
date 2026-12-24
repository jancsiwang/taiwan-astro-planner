// Local text search: Chinese normalisation, coordinate parsing and landmark lookup.
import type { Landmark } from '../../data/landmarkTypes';
import type { LatLon } from '../types';

/** Folds 臺→台, full-width ASCII→half-width, strips whitespace, lower-cases. */
export function normalizeZh(s: string): string {
  return s
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .replace(/臺/g, '台')
    .replace(/\s+/g, '')
    .toLowerCase();
}

const valid = (lat: number, lon: number): LatLon | null =>
  Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;

const DMS = /(\d+(?:\.\d+)?)\s*°\s*(?:(\d+(?:\.\d+)?)\s*['′]\s*)?(?:(\d+(?:\.\d+)?)\s*["″]\s*)?([NSEW])/gi;

/** Accepts "24.14, 121.27", "24.14，121.27", "24.14 121.27" or Google's 24°08'33.0"N 121°16'16.0"E. */
export function parseCoordinates(q: string): LatLon | null {
  const s = q.trim().replace(/，/g, ',');
  const dec = s.match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (dec) return valid(Number(dec[1]), Number(dec[2]));

  const parts = [...s.matchAll(DMS)];
  if (parts.length === 2) {
    let lat: number | null = null;
    let lon: number | null = null;
    for (const m of parts) {
      const v = Number(m[1]) + Number(m[2] ?? 0) / 60 + Number(m[3] ?? 0) / 3600;
      const h = m[4].toUpperCase();
      if (h === 'N' || h === 'S') lat = h === 'S' ? -v : v;
      else lon = h === 'W' ? -v : v;
    }
    if (lat !== null && lon !== null) return valid(lat, lon);
  }
  return null;
}

/** Prefix matches first, then substring matches, each in list order. */
export function searchLandmarks(q: string, list: Landmark[], limit = 10): Landmark[] {
  const n = normalizeZh(q);
  if (!n) return [];
  const prefix: Landmark[] = [];
  const inner: Landmark[] = [];
  for (const l of list) {
    const name = normalizeZh(l.name);
    if (name.startsWith(n)) prefix.push(l);
    else if (name.includes(n)) inner.push(l);
  }
  return [...prefix, ...inner].slice(0, limit);
}
