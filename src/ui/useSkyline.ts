// Runs the terrain skyline for the camera: progress, cancel, retry, a small per-site cache, and the
// skylines kept in this browser: used at once, and recomputed from the tiles in the background when online.
import { useEffect, useRef, useState } from 'react';
import { computeSkyline, SKYLINE_BANDS, type Skyline, type SkylineProgress } from '../core/view/skyline';
import { createSkylineStore, shouldRecomputeInBackground, skylineStorageKey } from '../core/view/skylineStore';
import { twDateString } from '../core/time';
import { createTileGrid, type TileGrid } from '../core/terrain/terrarium';
import type { Site } from '../core/types';
import { browserTileLoader } from './browserTileLoader';

/**
 * Sites kept with their loaded tiles (~90 tiles, ~24 MB of RGBA each). Coming back to one of them, or
 * retrying, reuses its tiles; older sites are dropped.
 */
const CACHE_SITES = 3;

interface Entry {
  key: string;
  grids: Map<number, TileGrid>;
  skyline: Skyline | null;
  /** YYYYMMDD when the skyline came from storage, else null. */
  storedOn: string | null;
}
const cache: Entry[] = [];

function localStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const stored = createSkylineStore(localStore(), () => twDateString(new Date()).replaceAll('-', ''));
/** Sites where 重新計算 was asked for: the stored skyline is skipped once. */
const recompute = new Set<string>();
/**
 * Sites whose background recomputation finished or failed in this page load: not tried again automatically. One
 * stopped before it finished (tab left, pin moved, StrictMode's second mount) does not count.
 */
const backgroundTried = new Set<string>();

function entryFor(key: string): Entry {
  const i = cache.findIndex((e) => e.key === key);
  const e = i >= 0 ? cache.splice(i, 1)[0] : { key, grids: new Map(SKYLINE_BANDS.map((b) => [b.zoom, createTileGrid(browserTileLoader, b.zoom)])), skyline: null, storedOn: null };
  cache.push(e);
  if (cache.length > CACHE_SITES) cache.shift();
  return e;
}

export type SkylineStatus = 'running' | 'done' | 'cancelled' | 'error';

export interface SkylineRun {
  status: SkylineStatus | null;
  skyline: Skyline | null;
  /** null before the first progress report of a run (while the tiles are being listed). */
  progress: SkylineProgress | null;
  error: string | null;
  /** Rays (of 3,600) with missing terrain somewhere along them. */
  noDataRays: number;
  /** YYYYMMDD of the computation when the skyline was read from this browser's storage, else null. */
  storedOn: string | null;
  /** A computation just now had more rays without data (tiles not loaded, e.g. offline) than the stored skyline, which is used instead. */
  keptStored: boolean;
  /** The stored skyline is in use while it is recomputed from the tiles in the background. */
  background: boolean;
  cancel(): void;
  /** Runs again for the same site, reusing loaded tiles; failed tiles are fetched again. */
  retry(): void;
}

interface RunState {
  key: string | null;
  status: SkylineStatus | null;
  skyline: Skyline | null;
  progress: SkylineProgress | null;
  error: string | null;
  storedOn: string | null;
  keptStored: boolean;
  background: boolean;
}

export function useSkyline(camera: Site | null, on: boolean): SkylineRun {
  const key = camera ? `${camera.lat},${camera.lon},${camera.elevationM}` : null;
  const [attempt, setAttempt] = useState(0);
  const [run, setRun] = useState<RunState>({ key: null, status: null, skyline: null, progress: null, error: null, storedOn: null, keptStored: false, background: false });
  const ctrlRef = useRef<AbortController | null>(null);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  useEffect(() => {
    const site = cameraRef.current;
    if (!on || !site || key === null) return;
    const entry = entryFor(key);
    const storageKey = skylineStorageKey(site.lat, site.lon, site.elevationM);
    if (!entry.skyline && !recompute.delete(key)) {
      const s = stored.get(storageKey);
      if (s) {
        entry.skyline = s.skyline;
        entry.storedOn = s.computedOn;
      }
    }
    // A stored skyline is shown at once; online it is also recomputed in the background (it cannot answer for
    // landmarks nearer than each ray's highest point), the stored one staying in use until the result is in.
    const background =
      entry.skyline !== null &&
      shouldRecomputeInBackground({ fromStorage: entry.storedOn !== null, online: navigator.onLine, tried: backgroundTried.has(key) });
    if (entry.skyline) {
      setRun({ key, status: 'done', skyline: entry.skyline, progress: null, error: null, storedOn: entry.storedOn, keptStored: false, background });
      if (!background) return;
    }
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    if (!background) setRun({ key, status: 'running', skyline: null, progress: null, error: null, storedOn: null, keptStored: false, background: false });
    computeSkyline({
      camera: site,
      grids: entry.grids,
      signal: ctrl.signal,
      onProgress: (p) => !background && !ctrl.signal.aborted && setRun((r) => (r.key === key ? { ...r, progress: p } : r)),
    }).then(
      (s) => {
        if (background) backgroundTried.add(key);
        // A failed tile does not fail the computation; it leaves its rays without data. Offline that is every ray,
        // and the stored skyline, when it has fewer such rays, is kept and used instead.
        const kept = stored.put(storageKey, s);
        entry.skyline = kept?.skyline ?? s;
        entry.storedOn = kept?.computedOn ?? null;
        if (!ctrl.signal.aborted)
          setRun({ key, status: 'done', skyline: entry.skyline, progress: null, error: null, storedOn: entry.storedOn, keptStored: kept !== null, background: false });
      },
      (e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        if (ctrl.signal.aborted) return;
        if (background) {
          // The stored skyline stays in use; only 重新計算 tries again.
          backgroundTried.add(key);
          setRun((r) => (r.key === key ? { ...r, background: false } : r));
        } else setRun({ key, status: 'error', skyline: null, progress: null, error: e instanceof Error ? e.message : String(e), storedOn: null, keptStored: false, background: false });
      },
    );
    return () => ctrl.abort();
  }, [on, key, attempt]);

  const current = run.key === key ? run : null;
  const skyline = current?.skyline ?? null;
  let noDataRays = 0;
  if (skyline) for (const f of skyline.noData) noDataRays += f;
  return {
    status: current?.status ?? null,
    skyline,
    progress: current?.progress ?? null,
    error: current?.error ?? null,
    noDataRays,
    storedOn: current?.storedOn ?? null,
    keptStored: current?.keptStored ?? false,
    background: current?.background ?? false,
    cancel: () => {
      ctrlRef.current?.abort();
      setRun((r) => (r.key === key && r.status === 'running' ? { ...r, status: 'cancelled', progress: null } : r));
    },
    retry: () => {
      if (key === null) return;
      const e = cache.find((c) => c.key === key);
      if (e) {
        e.skyline = null;
        e.storedOn = null;
      }
      // Computed from the tiles again, never taken from storage; the new result replaces the stored one.
      recompute.add(key);
      setAttempt((a) => a + 1);
    },
  };
}
