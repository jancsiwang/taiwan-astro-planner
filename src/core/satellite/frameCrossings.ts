// Long-exposure satellite check: when a listed satellite crosses a fixed camera frame while it is
// sunlit, the Sun is below −6°, and it is above both the sea-level horizon and the terrain skyline. The scan steps
// far ahead while the satellite cannot reach the frame, every second near it, and bisects the entry and exit to 10 ms.
import { geometricAltitudeDeg } from '../astro/body';
import type { HorizontalPos, Site } from '../types';
import { fieldOfViewDeg, projectDir, type Lens, type ViewDir } from '../view/lens';
import { occlusion } from '../view/sky';
import type { Skyline } from '../view/skyline';
import { observeSatellite, type Satellite } from './orbit';

export interface FrameCrossing {
  noradId: number;
  name: string;
  enter: Date;
  exit: Date;
  /** Highest altitude while in the frame, deg. */
  maxAltDeg: number;
  /** 'dark' when the Sun is below −18° at the highest point (as for passes). */
  sky: 'twilight' | 'dark';
  /** Some of the crossing is where the skyline has no data (or there is no skyline). */
  terrainUnknown: boolean;
  /** Positions from entry to exit, about one per second. */
  track: HorizontalPos[];
}

const SUN = { kind: 'sun' } as const;
/** Same limits as visible passes (passes.ts). */
const SUN_MAX_ALT_DEG = -6;
const DARK_SUN_ALT_DEG = -18;
const STEP_MS = 1_000;
const BOUNDARY_MS = 10;
/** Upper bound of a satellite's speed relative to the observer, km/s: LEO is ~7.8 plus ~0.5 of Earth's rotation. */
const MAX_REL_SPEED_KMS = 11;
/** After a failed propagation (decayed element set), the next try, ms. */
const NO_ORBIT_STEP_MS = 60_000;
/** Samples tried within one second when the straight path between two samples cuts the frame. */
const CLIP_SAMPLES = 20;
const D2R = Math.PI / 180;
const EARTH_RADIUS_M = 6_371_000;

interface Sample {
  ms: number;
  pos: HorizontalPos | null;
  img: { x: number; y: number } | null;
  /** Inside the frame, ignoring light and terrain. */
  geomIn: boolean;
  /** All four conditions hold. */
  vis: boolean;
  unknown: boolean;
  rangeKm: number;
  /** Angle from the view centre, rad. */
  fromCentreRad: number;
}

type Vec = [number, number, number];
const unit = (azDeg: number, altDeg: number): Vec => {
  const az = azDeg * D2R;
  const alt = altDeg * D2R;
  return [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];
};

/** Part [u0, u1] of the segment a→b inside the rectangle |x| ≤ tx, |y| ≤ ty (Liang–Barsky), or null. */
function clipSegment(a: { x: number; y: number }, b: { x: number; y: number }, tx: number, ty: number): [number, number] | null {
  let u0 = 0;
  let u1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x + tx],
    [dx, tx - a.x],
    [-dy, a.y + ty],
    [dy, ty - a.y],
  ]) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) u0 = Math.max(u0, r);
      else u1 = Math.min(u1, r);
      if (u0 > u1) return null;
    }
  }
  return [u0, u1];
}

/** Crossings of one satellite through the frame between from and to, cut at both ends, in time order. */
export function satelliteCrossings(sat: Satellite, site: Site, from: Date, to: Date, view: ViewDir, lens: Lens, skyline: Skyline | null): FrameCrossing[] {
  const fov = fieldOfViewDeg(lens);
  const tx = Math.tan((fov.horizontalDeg / 2) * D2R);
  const ty = Math.tan((fov.verticalDeg / 2) * D2R);
  /** Half-diagonal: a direction farther than this from the centre is outside the frame. */
  const halfDiagRad = Math.atan(Math.hypot(tx, ty));
  const centre = unit(view.azimuthDeg, view.altitudeDeg);
  /** Below the sea-level horizon of the site's elevation the Earth itself is in the way, terrain data or not. */
  const horizonDeg = -Math.acos(EARTH_RADIUS_M / (EARTH_RADIUS_M + Math.max(0, site.elevationM))) / D2R;

  const evaluate = (ms: number): Sample => {
    const t = new Date(ms);
    const v = observeSatellite(sat, site, t);
    if (!v) return { ms, pos: null, img: null, geomIn: false, vis: false, unknown: false, rangeKm: 0, fromCentreRad: Math.PI };
    const pos = { azimuthDeg: v.azimuthDeg, altitudeDeg: v.altitudeDeg };
    const img = projectDir(view, pos);
    const geomIn = !!img && Math.abs(img.x) <= tx && Math.abs(img.y) <= ty;
    let vis = false;
    let unknown = false;
    if (geomIn && pos.altitudeDeg > horizonDeg && v.sunlit && geometricAltitudeDeg(SUN, site, t) < SUN_MAX_ALT_DEG) {
      const occ = skyline ? occlusion(pos, skyline) : 'unknown';
      vis = occ !== 'hidden';
      unknown = occ === 'unknown';
    }
    const u = unit(pos.azimuthDeg, pos.altitudeDeg);
    const cos = Math.min(1, Math.max(-1, u[0] * centre[0] + u[1] * centre[1] + u[2] * centre[2]));
    return { ms, pos, img, geomIn, vis, unknown, rangeKm: v.rangeKm, fromCentreRad: Math.acos(cos) };
  };

  /**
   * Time the satellite may move freely without reaching the frame, ms. Over a step no longer than r/(2V) the
   * range stays above r/2, so the angular speed stays below 2V/r and the path is shorter than the gap.
   */
  const safeMs = (s: Sample): number => {
    if (!s.pos) return NO_ORBIT_STEP_MS;
    const gap = s.fromCentreRad - halfDiagRad;
    if (gap <= 0) return 0;
    return ((Math.min(gap, 1) * s.rangeKm) / (2 * MAX_REL_SPEED_KMS)) * 1000;
  };

  /** Between two samples on either side of a change of `vis`: the sample on the visible side within 10 ms. */
  const boundary = (a: Sample, b: Sample): Sample => {
    let lo = a;
    let hi = b;
    while (hi.ms - lo.ms > BOUNDARY_MS) {
      const m = evaluate((lo.ms + hi.ms) / 2);
      if (m.vis === lo.vis) lo = m;
      else hi = m;
    }
    return lo.vis ? lo : hi;
  };

  /** A visible moment between two invisible samples a second apart, when the path between them cuts the frame. */
  const clip = (a: Sample, b: Sample): Sample | null => {
    if (!a.img || !b.img || (a.geomIn && b.geomIn)) return null;
    const u = clipSegment(a.img, b.img, tx, ty);
    if (!u) return null;
    const at = (f: number) => evaluate(a.ms + f * (b.ms - a.ms));
    const mid = at((u[0] + u[1]) / 2);
    if (mid.vis) return mid;
    for (let i = 1; i < CLIP_SAMPLES; i++) {
      const s = at(i / CLIP_SAMPLES);
      if (s.vis) return s;
    }
    return null;
  };

  const out: FrameCrossing[] = [];
  interface Open {
    enter: Sample;
    exit: Sample;
    max: Sample;
    unknown: boolean;
    track: HorizontalPos[];
  }
  let open: Open | null = null;
  const extend = (o: Open, s: Sample) => {
    o.exit = s;
    if (s.pos!.altitudeDeg > o.max.pos!.altitudeDeg) o.max = s;
    o.unknown ||= s.unknown;
    o.track.push(s.pos!);
  };
  const start = (s: Sample): Open => ({ enter: s, exit: s, max: s, unknown: s.unknown, track: [s.pos!] });
  const close = (o: Open) => {
    const sun = geometricAltitudeDeg(SUN, site, new Date(o.max.ms));
    out.push({
      noradId: sat.noradId,
      name: sat.name,
      enter: new Date(o.enter.ms),
      exit: new Date(o.exit.ms),
      maxAltDeg: o.max.pos!.altitudeDeg,
      sky: sun < DARK_SUN_ALT_DEG ? 'dark' : 'twilight',
      terrainUnknown: o.unknown,
      track: o.track,
    });
  };

  const endMs = to.getTime();
  let t = from.getTime();
  if (t > endMs) return out;
  let last: Sample | null = null;
  /** The step from `last` to this sample was one second or less, so a frame clip between them is checked. */
  let fine = false;
  for (;;) {
    const s = evaluate(t);
    if (open) {
      if (s.vis) extend(open, s);
      else {
        const e: Sample = s.pos ? boundary(last!, s) : last!;
        if (e !== open.exit) extend(open, e);
        close(open);
        open = null;
      }
    } else if (s.vis) {
      // At the window start it is already in; otherwise it entered since the last sample.
      const e: Sample = last ? boundary(last, s) : s;
      open = start(e);
      if (e !== s) extend(open, s);
    } else if (last && fine && s.pos) {
      const m = clip(last, s);
      if (m) {
        const o = start(boundary(last, m));
        if (o.enter !== m) extend(o, m);
        const e = boundary(m, s);
        if (e !== m) extend(o, e);
        close(o);
      }
    }
    if (t >= endMs) {
      if (open) close(open);
      return out;
    }
    const safe = safeMs(s);
    fine = open !== null || safe < STEP_MS;
    const step = fine ? STEP_MS : safe >= NO_ORBIT_STEP_MS && !s.pos ? NO_ORBIT_STEP_MS : Math.floor(safe / STEP_MS) * STEP_MS;
    last = s;
    t = Math.min(t + step, endMs);
  }
}

/** [from, to] cut into consecutive pieces of at most `pieceMs`, so a long check can be run a piece at a time. */
export function splitWindow(from: Date, to: Date, pieceMs: number): [Date, Date][] {
  const out: [Date, Date][] = [];
  for (let a = from.getTime(); a < to.getTime(); a += pieceMs) out.push([new Date(a), new Date(Math.min(a + pieceMs, to.getTime()))]);
  return out;
}

/**
 * Crossings from pieces of one window, in entry order, with a crossing cut at a piece boundary joined again: the
 * piece before it ends at the boundary and the piece after it starts there.
 */
export function mergeCrossings(list: FrameCrossing[]): FrameCrossing[] {
  const sorted = [...list].sort((a, b) => a.enter.getTime() - b.enter.getTime() || a.noradId - b.noradId);
  const out: FrameCrossing[] = [];
  const lastOf = new Map<number, FrameCrossing>();
  for (const c of sorted) {
    const prev = lastOf.get(c.noradId);
    if (prev && prev.exit.getTime() === c.enter.getTime()) {
      const higher = c.maxAltDeg > prev.maxAltDeg ? c : prev;
      const joined: FrameCrossing = {
        ...prev,
        exit: c.exit,
        maxAltDeg: higher.maxAltDeg,
        sky: higher.sky,
        terrainUnknown: prev.terrainUnknown || c.terrainUnknown,
        // The boundary sample is in both pieces.
        track: [...prev.track, ...c.track.slice(1)],
      };
      out[out.indexOf(prev)] = joined;
      lastOf.set(c.noradId, joined);
    } else {
      out.push(c);
      lastOf.set(c.noradId, c);
    }
  }
  return out;
}
