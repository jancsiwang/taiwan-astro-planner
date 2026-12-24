// Visible satellite passes: satellite sunlit, observer's Sun below −6°, satellite above a threshold.
import { geometricAltitudeDeg } from '../astro/body';
import type { Site } from '../types';
import { observeSatellite, type Satellite } from './orbit';

export interface PassPoint {
  time: Date;
  azimuthDeg: number;
  altitudeDeg: number;
}

export interface VisiblePass {
  noradId: number;
  name: string;
  start: PassPoint;
  max: PassPoint;
  end: PassPoint;
  startReason: 'rise' | 'exitShadow' | 'twilight';
  endReason: 'set' | 'enterShadow' | 'twilight';
  /** 'dark' when the Sun is below −18° at the highest visible point. */
  sky: 'twilight' | 'dark';
}

/** Passes are only offered from now to now + 10 days (element sets go stale). */
export const PASS_HORIZON_DAYS = 10;
const DAY_MS = 86_400_000;
const COARSE_STEP_MS = 60_000;
const FINE_STEP_MS = 1_000;
/** Scan margin around the window so passes crossing its edges are found whole (min 10° passes last < 30 min). */
const SCAN_MARGIN_MS = 30 * 60_000;
/** Longest stretch searched from a peak for the threshold crossing. */
const CROSSING_SEARCH_MS = 3 * 3_600_000;
const DARK_SUN_ALT_DEG = -18;
const SUN = { kind: 'sun' } as const;

export function passWindow(now: Date, from: Date, to: Date): { from: Date; to: Date; clipped: boolean } | null {
  const limit = now.getTime() + PASS_HORIZON_DAYS * DAY_MS;
  const start = Math.max(from.getTime(), now.getTime());
  const end = Math.min(to.getTime(), limit);
  if (start >= end) return null;
  return { from: new Date(start), to: new Date(end), clipped: to.getTime() > limit };
}

/** Time (ms) where altitude crosses minAlt between lo (one side) and hi (other side), to 1 s. */
function bisect(alt: (ms: number) => number, minAlt: number, below: number, above: number): number {
  while (Math.abs(above - below) > FINE_STEP_MS) {
    const mid = (below + above) / 2;
    if (alt(mid) >= minAlt) above = mid;
    else below = mid;
  }
  return above;
}

/** Walks from a time above minAlt in direction dir (±1) until below it, then bisects. */
function crossing(alt: (ms: number) => number, minAlt: number, fromMs: number, dir: 1 | -1): number | null {
  let inside = fromMs;
  for (let step = COARSE_STEP_MS; step <= CROSSING_SEARCH_MS; step += COARSE_STEP_MS) {
    const t = fromMs + dir * step;
    if (alt(t) < minAlt) return bisect(alt, minAlt, t, inside);
    inside = t;
  }
  return null;
}

export function findVisiblePasses(
  sat: Satellite,
  site: Site,
  from: Date,
  to: Date,
  opts: { minAltDeg?: number; sunMaxAltDeg?: number } = {},
): VisiblePass[] {
  const minAlt = opts.minAltDeg ?? 10;
  const sunMax = opts.sunMaxAltDeg ?? -6;
  const alt = (ms: number) => observeSatellite(sat, site, new Date(ms))?.altitudeDeg ?? -90;

  const passes: VisiblePass[] = [];
  const t0 = from.getTime() - SCAN_MARGIN_MS;
  const t1 = to.getTime() + SCAN_MARGIN_MS;
  let prev2 = alt(t0 - COARSE_STEP_MS);
  let prev1 = alt(t0);
  let lastSet = -Infinity;
  for (let t = t0 + COARSE_STEP_MS; t <= t1; t += COARSE_STEP_MS) {
    const cur = alt(t);
    const peakMs = t - COARSE_STEP_MS;
    const isPeak = prev1 >= prev2 && prev1 > cur;
    prev2 = prev1;
    prev1 = cur;
    if (!isPeak || peakMs <= lastSet) continue;
    // The sampled peak may sit below minAlt while the true peak is above it; check the neighbourhood finely.
    let top = peakMs;
    for (let s = peakMs - COARSE_STEP_MS; s <= peakMs + COARSE_STEP_MS; s += 5_000) if (alt(s) > alt(top)) top = s;
    if (alt(top) < minAlt) continue;
    const rise = crossing(alt, minAlt, top, -1);
    const set = crossing(alt, minAlt, top, 1);
    if (rise === null || set === null) continue;
    lastSet = set;
    const p = visiblePart(sat, site, rise, set, sunMax);
    if (p && p.end.time.getTime() > from.getTime() && p.start.time.getTime() < to.getTime()) passes.push(p);
  }
  return passes;
}

/** Steps through [rise, set] every 1 s and returns the first visible stretch. */
function visiblePart(sat: Satellite, site: Site, rise: number, set: number, sunMax: number): VisiblePass | null {
  let start: PassPoint | null = null;
  let end: PassPoint | null = null;
  let max: PassPoint | null = null;
  let startReason: VisiblePass['startReason'] = 'rise';
  let endReason: VisiblePass['endReason'] = 'set';
  let prevLit = true;
  for (let ms = rise; ms <= set; ms += FINE_STEP_MS) {
    const time = new Date(ms);
    const v = observeSatellite(sat, site, time);
    if (!v) continue;
    const twilightOk = geometricAltitudeDeg(SUN, site, time) < sunMax;
    const visible = v.sunlit && twilightOk;
    const point = { time, azimuthDeg: v.azimuthDeg, altitudeDeg: v.altitudeDeg };
    if (visible) {
      if (!start) {
        start = point;
        startReason = ms === rise ? 'rise' : !prevLit ? 'exitShadow' : 'twilight';
      }
      end = point;
      if (!max || point.altitudeDeg > max.altitudeDeg) max = point;
    } else if (start) {
      endReason = v.sunlit ? 'twilight' : 'enterShadow';
      break;
    }
    prevLit = v.sunlit;
  }
  if (!start || !end || !max) return null;
  const sky = geometricAltitudeDeg(SUN, site, max.time) < DARK_SUN_ALT_DEG ? 'dark' : 'twilight';
  return { noradId: sat.noradId, name: sat.name, start, max, end, startReason, endReason, sky };
}
