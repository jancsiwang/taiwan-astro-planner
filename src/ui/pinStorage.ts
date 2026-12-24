// Camera and landmark pins kept in this browser's localStorage across reloads. Nothing is sent anywhere.
// What is read back is external input: anything malformed is dropped, never passed on to the computations.
import type { Landmark } from '../data/landmarkTypes';
import { MANUAL_ELEVATION_MAX_M, MANUAL_ELEVATION_MIN_M, newPin, STRUCTURE_MAX_M, type PinState } from './PinPanel';
import type { Pins } from './pins';

export const PIN_STORAGE_KEY = 'astro-planner:pins';
/** Stored data of any other version is not read; it is left in place until the pins change (see pinSaver). */
export const PIN_STORAGE_VERSION = 1;
/** Two pins take about 400 characters; anything longer than this is not ours. */
export const MAX_STORED_CHARS = 4_000;
const MAX_NAME_CHARS = 200;

export type PinStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface StoredPin {
  lat: number;
  lon: number;
  name: string;
  landmarkId: string | null;
  overrideM: number | null;
  structureM: number;
  /** Terrain elevation, m; null or absent (older data) when it has to be read again. */
  groundM?: number | null;
}

const EMPTY: Pins<PinState> = { camera: null, landmark: null };

/** This browser's localStorage, or null where it is unavailable (privacy settings, no window). */
export function browserPinStore(): PinStore | null {
  try {
    const s = window.localStorage;
    s.getItem(PIN_STORAGE_KEY);
    return s;
  } catch {
    return null;
  }
}

const inRange = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** A stored pin (or a plan link's pin) checked against the same limits as the inputs; null if any field is invalid. */
export function restorePin(raw: unknown, landmarks: readonly Landmark[]): PinState | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  if (!inRange(p.lat, -90, 90) || !inRange(p.lon, -180, 180)) return null;
  if (typeof p.name !== 'string' || p.name.length === 0 || p.name.length > MAX_NAME_CHARS) return null;
  // The same limits as the inputs, so a value the tool accepted is never what makes a pin fail here.
  if (p.overrideM !== null && !inRange(p.overrideM, MANUAL_ELEVATION_MIN_M, MANUAL_ELEVATION_MAX_M)) return null;
  if (!inRange(p.structureM, 0, STRUCTURE_MAX_M)) return null;
  let db: Landmark | null = null;
  if (p.landmarkId !== null) {
    if (typeof p.landmarkId !== 'string') return null;
    db = landmarks.find((l) => l.id === p.landmarkId) ?? null;
    if (!db) return null;
  }
  // A terrain elevation is used as it is, with no terrain request; null or absent means it is read again.
  const ground = p.groundM ?? null;
  if (ground !== null && !inRange(ground, MANUAL_ELEVATION_MIN_M, MANUAL_ELEVATION_MAX_M)) return null;
  return { ...newPin({ lat: p.lat, lon: p.lon }, p.name, db), overrideM: p.overrideM, structureM: p.structureM, groundM: ground ?? undefined };
}

export function loadPins(store: PinStore | null, landmarks: readonly Landmark[]): Pins<PinState> {
  let text: string | null;
  try {
    text = store?.getItem(PIN_STORAGE_KEY) ?? null;
  } catch {
    return EMPTY;
  }
  if (text === null || text.length > MAX_STORED_CHARS) return EMPTY;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return EMPTY;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return EMPTY;
  const d = data as Record<string, unknown>;
  if (d.v !== PIN_STORAGE_VERSION) return EMPTY;
  return { camera: restorePin(d.camera, landmarks), landmark: restorePin(d.landmark, landmarks) };
}

const toStored = (p: PinState | null): StoredPin | null =>
  p && { lat: p.pos.lat, lon: p.pos.lon, name: p.name, landmarkId: p.db?.id ?? null, overrideM: p.overrideM, structureM: p.structureM, groundM: p.groundM ?? null };

/** Writes the pins, or clears the entry when there are none. Storage errors (quota, denied) are ignored. */
export function savePins(store: PinStore | null, pins: Pins<PinState>): void {
  if (!store) return;
  try {
    if (!pins.camera && !pins.landmark) store.removeItem(PIN_STORAGE_KEY);
    else store.setItem(PIN_STORAGE_KEY, JSON.stringify({ v: PIN_STORAGE_VERSION, camera: toStored(pins.camera), landmark: toStored(pins.landmark) }));
  } catch {
    // Nothing to do: the pins simply are not kept for the next visit.
  }
}

/**
 * Saves the pins whenever they differ from the last pins seen, starting from the ones loaded. Opening the app
 * therefore writes nothing: an entry this version could not read (a newer version's, say) stays until a pin
 * is actually placed, moved, removed or patched.
 */
export function pinSaver(store: PinStore | null, loaded: Pins<PinState>): (pins: Pins<PinState>) => void {
  let last = loaded;
  return (pins) => {
    if (pins.camera === last.camera && pins.landmark === last.landmark) return;
    last = pins;
    savePins(store, pins);
  };
}
