// Satellite catalogue (CelesTrak, cached) and the live satellite layer state.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createCelestrakClient, type CatalogState } from '../core/satellite/celestrak';
import { groundTrack, observeSatellite, type Satellite, type SatView } from '../core/satellite/orbit';
import type { LatLon, Site } from '../core/types';

export const ISS_ID = 25544;
export const CSS_ID = 48274;
const LIVE_TICK_MS = 1_000;
const TRACK_STEP_S = 30;

function browserStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  try {
    window.localStorage.getItem('probe');
    return window.localStorage;
  } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
  }
}

let client: ReturnType<typeof createCelestrakClient> | null = null;
const getClient = () =>
  (client ??= createCelestrakClient({ fetchFn: (input, init) => fetch(input, init), storage: browserStorage(), now: () => Date.now() }));

export interface SatelliteCatalog {
  state: CatalogState | null;
  loading: boolean;
  /** Automatic loads respect the cache and never retry an error; manual loads are the 重試 button. */
  load: (manual?: boolean) => void;
}

export function useSatelliteCatalog(): SatelliteCatalog {
  const [state, setState] = useState<CatalogState | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback((manual = false) => {
    setLoading(true);
    getClient()
      .load({ manual })
      .then(setState)
      .finally(() => setLoading(false));
  }, []);
  return { state, loading, load };
}

/** Loads the catalogue once when `needed` first becomes true. */
export function useEnsureCatalog(catalog: SatelliteCatalog, needed: boolean): void {
  const { state, loading, load } = catalog;
  useEffect(() => {
    if (needed && !state && !loading) load();
  }, [needed, state, loading, load]);
}

export function satLabel(s: Pick<Satellite, 'noradId' | 'name'>): string {
  // Many rocket bodies share a name, so the catalogue number is added.
  return s.noradId === ISS_ID ? '國際太空站（ISS）' : s.noradId === CSS_ID ? '天宮（中國太空站）' : `${s.name}（#${s.noradId}）`;
}

/** ISS and Tiangong first, then the rest by name. */
export function sortedSats(sats: Satellite[]): Satellite[] {
  const rank = (s: Satellite) => (s.noradId === ISS_ID ? 0 : s.noradId === CSS_ID ? 1 : 2);
  return [...sats].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** A tick caused by the page becoming visible runs only when the last run is at least one period old. */
export function visibleTickDue(lastRunMs: number | null, nowMs: number, periodMs: number): boolean {
  return lastRunMs === null || nowMs - lastRunMs >= periodMs;
}

/**
 * Calls f every periodMs while `on`, skipping ticks while the page is hidden, and once more when it becomes
 * visible again if the last call is at least periodMs old (the interval then restarts from that call, so calls
 * stay at least periodMs apart). Visibility is read on each tick rather than only from events, which some
 * embedded browsers do not fire for a page that was loaded in the background.
 */
export function useVisibleInterval(on: boolean, periodMs: number, f: () => void): void {
  const fn = useRef(f);
  fn.current = f;
  const lastRun = useRef<number | null>(null);
  useEffect(() => {
    if (!on) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const run = () => {
      lastRun.current = Date.now();
      fn.current();
    };
    const tick = () => {
      if (document.visibilityState === 'visible') run();
    };
    const restart = () => {
      clearInterval(id);
      id = setInterval(tick, periodMs);
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || !visibleTickDue(lastRun.current, Date.now(), periodMs)) return;
      run();
      restart();
    };
    tick();
    restart();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [on, periodMs]);
}

/** Current position (every 1 s) and ±1 orbit ground track (every 60 s) while on and the page is visible; paused otherwise. */
export function useLiveSatellite(sat: Satellite | null, site: Site | null, on: boolean): { view: SatView | null; track: LatLon[][]; at: Date } {
  const [now, setNow] = useState(() => Date.now());
  const running = on && !!sat;
  useVisibleInterval(running, LIVE_TICK_MS, () => setNow(Date.now()));
  const minute = Math.floor(now / 60_000);
  const track = useMemo(() => {
    if (!running || !sat) return [];
    // satrec.no is the mean motion in rad/min.
    const periodMs = ((2 * Math.PI) / sat.satrec.no) * 60_000;
    const t = minute * 60_000;
    return groundTrack(sat, new Date(t - periodMs), new Date(t + periodMs), TRACK_STEP_S);
  }, [running, sat, minute]);
  const view = running && sat && site ? observeSatellite(sat, site, new Date(now)) : null;
  return { view, track, at: new Date(now) };
}
