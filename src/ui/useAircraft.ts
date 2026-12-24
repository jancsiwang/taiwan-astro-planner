// Live aircraft layer state: polls the local proxy every 10 s while on and the page is visible.
import { useEffect, useRef, useState } from 'react';
import { createAircraftFeed, keepAfterFailure, type FeedResult } from '../core/aircraft/feed';
import type { LatLon } from '../core/types';
import { useVisibleInterval } from './useSatellites';

export const AIRCRAFT_POLL_MS = 10_000;

let feed: ReturnType<typeof createAircraftFeed> | null = null;
const getFeed = () => (feed ??= createAircraftFeed({ fetchFn: (input, init) => fetch(input, init), now: () => Date.now() }));

export interface AircraftFeedState {
  data: Extract<FeedResult, { ok: true }> | null;
  error: Extract<FeedResult, { ok: false }> | null;
}

export function useAircraftFeed(center: LatLon | null, radiusKm: number, on: boolean): AircraftFeedState {
  const [state, setState] = useState<AircraftFeedState>({ data: null, error: null });
  const args = useRef({ center, radiusKm, on });
  args.current = { center, radiusKm, on };

  // Switching the layer off (or unmounting) cancels the request in flight, so no fallback request follows.
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!on) {
      setState({ data: null, error: null });
      return;
    }
    const c = new AbortController();
    ctrl.current = c;
    return () => c.abort();
  }, [on]);

  useVisibleInterval(on && !!center, AIRCRAFT_POLL_MS, () => {
    const { center: c, radiusKm: r } = args.current;
    if (!c) return;
    getFeed()
      .fetchAround(c, r, ctrl.current?.signal)
      .then((res) => {
        // A response that arrives after the layer was switched off is dropped.
        if (!args.current.on || (!res.ok && (res.reason === 'busy' || res.reason === 'cancelled'))) return;
        if (res.ok) setState({ data: res, error: null });
        // Keep the last good list (with its time) only while it is fresh; without a proxy there is nothing to show.
        else setState((s) => ({ data: keepAfterFailure(s.data, res.reason, Date.now()), error: res }));
      });
  });
  return state;
}
