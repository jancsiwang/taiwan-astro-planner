// Computed skylines kept in this browser's localStorage, so a planned camera site works without the
// terrain tiles. Each array is stored as base64 of its little-endian bytes, so it reads back exactly. What is read
// back is external input: an entry that fails any check is dropped and the skyline is computed again.
import type { Skyline } from './skyline';

export const SKYLINE_STORAGE_KEY = 'astro-planner:skylines';
export const SKYLINE_STORAGE_VERSION = 1;
export const MAX_STORED_SKYLINES = 10;
/** 1.5 MB as UTF-16 (2 bytes a character); 10 sites take about 430,000 characters. Anything longer is not ours. */
const MAX_STORED_CHARS = 750_000;
const RAYS = 3_600;
const AZ_STEP_DEG = 0.1;
const MAX_KEY_CHARS = 200;
/** Base64 is decoded this many bytes at a time into a string. */
const CHUNK_BYTES = 0x8000;

export type SkylineStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * The key a camera's skyline is stored under: the position to 5 decimals (about 1 m), as plan links write it, so
 * a pin opened from a link finds the skyline computed for the pin it was made from; the elevation exactly.
 */
export function skylineStorageKey(lat: number, lon: number, elevationM: number): string {
  return `${lat.toFixed(5)},${lon.toFixed(5)},${elevationM}`;
}

const missingRays = (noData: Uint8Array) => noData.reduce((a, f) => a + f, 0);

/**
 * Whether to recompute a camera's skyline from the tiles in the background: only while the skyline in
 * use came from storage, the browser reports a network (offline it would be ~90 requests bound to fail), and no
 * background attempt for the site has finished or failed in this page load.
 */
export function shouldRecomputeInBackground(s: { fromStorage: boolean; online: boolean; tried: boolean }): boolean {
  return s.fromStorage && s.online && !s.tried;
}

interface StoredEntry {
  /** skylineStorageKey of the camera. */
  key: string;
  /** Date of the computation, YYYYMMDD (UTC+8). */
  on: string;
  angle: string;
  dist: string;
  noData: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += CHUNK_BYTES) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK_BYTES));
  return btoa(s);
}

function fromBase64(text: unknown, length: number): Uint8Array | null {
  if (typeof text !== 'string') return null;
  let s: string;
  try {
    s = atob(text);
  } catch {
    return null;
  }
  if (s.length !== length) return null;
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function floatBytes(a: Float32Array): Uint8Array {
  const v = new DataView(new ArrayBuffer(a.length * 4));
  a.forEach((x, i) => v.setFloat32(i * 4, x, true));
  return new Uint8Array(v.buffer);
}

/** The floats, or null if any is not finite or outside [min, max]. */
function floats(text: unknown, min: number, max: number): Float32Array | null {
  const b = fromBase64(text, RAYS * 4);
  if (!b) return null;
  const v = new DataView(b.buffer);
  const out = new Float32Array(RAYS);
  for (let i = 0; i < RAYS; i++) {
    const x = v.getFloat32(i * 4, true);
    if (!Number.isFinite(x) || x < min || x > max) return null;
    out[i] = x;
  }
  return out;
}

/**
 * A skyline from stored arrays. Without the tiles, the highest angle up to a distance is known only from the
 * stored highest point (angle A at distance D) of the nearest 0.1° ray: at D or farther it is A; nearer it is
 * unknown (no data, lower bound −90°). A ray that had missing terrain stays no data.
 */
export function restoreSkyline(angleDeg: Float32Array, distanceM: Float32Array, noData: Uint8Array): Skyline {
  const n = angleDeg.length;
  return {
    azStepDeg: AZ_STEP_DEG,
    angleDeg,
    distanceM,
    noData,
    rayMaxAngle(azDeg, upToM) {
      const i = Math.round((((azDeg % 360) + 360) % 360) / AZ_STEP_DEG) % n;
      if (upToM < distanceM[i]) return { angleDeg: -90, noData: true };
      return { angleDeg: angleDeg[i], noData: noData[i] === 1 };
    },
  };
}

function decode(e: unknown): { key: string; on: string; skyline: Skyline } | null {
  if (!isObject(e) || typeof e.key !== 'string' || e.key.length > MAX_KEY_CHARS) return null;
  if (typeof e.on !== 'string' || !/^\d{8}$/.test(e.on)) return null;
  const angle = floats(e.angle, -90, 90);
  const dist = floats(e.dist, 0, Infinity);
  const flags = fromBase64(e.noData, RAYS);
  if (!angle || !dist || !flags || flags.some((f) => f > 1)) return null;
  return { key: e.key, on: e.on, skyline: restoreSkyline(angle, dist, flags) };
}

function encode(key: string, on: string, s: Skyline): StoredEntry {
  return { key, on, angle: toBase64(floatBytes(s.angleDeg)), dist: toBase64(floatBytes(s.distanceM)), noData: toBase64(s.noData) };
}

/**
 * The store over `storage` (null where localStorage is unavailable). `today` gives YYYYMMDD. Storage errors,
 * including a full quota, are ignored: the skyline is then simply computed again next time.
 */
export function createSkylineStore(storage: SkylineStorage | null, today: () => string) {
  /** Stored entries, least recently used first; [] when the whole text is unreadable. */
  const read = (): unknown[] => {
    let text: string | null;
    try {
      text = storage?.getItem(SKYLINE_STORAGE_KEY) ?? null;
    } catch {
      return [];
    }
    if (text === null || text.length > MAX_STORED_CHARS) return [];
    let d: unknown;
    try {
      d = JSON.parse(text);
    } catch {
      return [];
    }
    if (!isObject(d) || d.v !== SKYLINE_STORAGE_VERSION || !Array.isArray(d.entries)) return [];
    return d.entries.slice(-MAX_STORED_SKYLINES);
  };
  const write = (entries: unknown[]) => {
    try {
      storage?.setItem(SKYLINE_STORAGE_KEY, JSON.stringify({ v: SKYLINE_STORAGE_VERSION, entries: entries.slice(-MAX_STORED_SKYLINES) }));
    } catch {
      // Not kept; computed again next time.
    }
  };
  const sameKey = (key: string) => (e: unknown) => isObject(e) && e.key === key;

  return {
    /** The stored skyline of this camera key and the date it was computed, or null. Marks it as just used. */
    get(key: string): { skyline: Skyline; computedOn: string } | null {
      const entries = read();
      const i = entries.findIndex(sameKey(key));
      if (i < 0) return null;
      const d = decode(entries[i]);
      if (!d) return null;
      if (i !== entries.length - 1) write([...entries.slice(0, i), ...entries.slice(i + 1), entries[i]]);
      return { skyline: d.skyline, computedOn: d.on };
    },
    /**
     * Keeps a computed skyline as the most recently used; drops entries that do not read back, and the oldest beyond
     * 10. A skyline without data on any ray (no tile loaded, e.g. offline) is not kept, and one with more rays without
     * data than the stored skyline of the same site does not replace it: that stored skyline is returned instead
     * (marked as just used), for the caller to go on using. Otherwise null.
     */
    put(key: string, s: Skyline): { skyline: Skyline; computedOn: string } | null {
      if (!storage || s.angleDeg.length !== RAYS || s.azStepDeg !== AZ_STEP_DEG || key.length > MAX_KEY_CHARS) return null;
      const entries = read();
      const old = entries.find(sameKey(key));
      const prev = old === undefined ? null : decode(old);
      if (prev && missingRays(prev.skyline.noData) < missingRays(s.noData)) {
        write([...entries.filter((e) => e !== old), old]);
        return { skyline: prev.skyline, computedOn: prev.on };
      }
      if (missingRays(s.noData) === RAYS) return null;
      const kept = entries.filter((e) => !sameKey(key)(e) && decode(e) !== null);
      write([...kept, encode(key, today(), s)]);
      return null;
    },
  };
}
