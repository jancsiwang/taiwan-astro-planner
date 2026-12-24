// Alignment search: with camera and landmark fixed, list the times the body sits within
// tolerance of the landmark top. Coarse 5 min scan with widened tolerance, then a 1 min refinement.
import { horizontalAt } from '../astro/body';
import { moonlightAt, skyStateAt, type MoonlightLabel, type SkyState } from '../astro/night';
import type { HorizontalPos, Site, Target } from '../types';
import { horizonDipDeg, relation } from './sightline';
import { angleDiffDeg, type AlignTolerance } from './standLine';

const MIN_MS = 60_000;
const COARSE_STEP_MIN = 5;
/** Max apparent motion over half a coarse step (~0.25 deg/min sidereal, more in azimuth at high altitude). */
const COARSE_MARGIN_DEG = 1.5;

export interface AlignmentWindow {
  start: Date;
  end: Date;
  best: { time: Date; pos: HorizontalPos; azErrorDeg: number; altAboveTopDeg: number };
  sky: SkyState;
  moonlight: MoonlightLabel;
}

export interface AlignmentArgs {
  camera: Site;
  landmarkTop: Site;
  target: Target;
  tolerance: AlignTolerance;
  /** Only astronomical darkness (Sun below −18°). */
  darkOnly: boolean;
}

export function scanAlignment(args: AlignmentArgs, from: Date, to: Date): AlignmentWindow[] {
  const { camera, landmarkTop, target, tolerance: tol, darkOnly } = args;
  const rel = relation(camera, landmarkTop);
  // Pins closer than NEAR_SKIP_M give no meaningful azimuth or elevation angle.
  if (rel.tooClose) return [];
  // A body below the camera's visible horizon cannot be seen behind the landmark.
  const minAltDeg = -horizonDipDeg(camera.elevationM);
  const evaluate = (t: number) => {
    const pos = horizontalAt(target, camera, new Date(t));
    return { pos, azErr: angleDiffDeg(pos.azimuthDeg, rel.azimuthDeg), above: pos.altitudeDeg - rel.elevationAngleDeg };
  };
  const within = (e: ReturnType<typeof evaluate>, m: number) =>
    Math.abs(e.azErr) <= tol.azimuthDeg + m &&
    e.above >= tol.altAboveMinDeg - m &&
    e.above <= tol.altAboveMaxDeg + m &&
    e.pos.altitudeDeg >= minAltDeg - m;

  // Align minutes to whole UTC minutes so results are stable across chunked calls.
  const t0 = Math.ceil(from.getTime() / MIN_MS) * MIN_MS;
  const t1 = to.getTime();
  const hits = new Set<number>();
  for (let t = t0; t < t1; t += COARSE_STEP_MIN * MIN_MS) {
    if (!within(evaluate(t), COARSE_MARGIN_DEG)) continue;
    for (let m = t - COARSE_STEP_MIN * MIN_MS; m <= t + COARSE_STEP_MIN * MIN_MS; m += MIN_MS) {
      if (m < t0 || m >= t1 || hits.has(m)) continue;
      if (within(evaluate(m), 0) && (!darkOnly || skyStateAt(camera, new Date(m)) === 'dark')) hits.add(m);
    }
  }

  const minutes = [...hits].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const m of minutes) {
    const g = groups[groups.length - 1];
    if (g && m - g[g.length - 1] <= MIN_MS) g.push(m);
    else groups.push([m]);
  }
  return groups.map((g) => {
    let best = g[0];
    let bestErr = Infinity;
    for (const m of g) {
      const err = Math.abs(evaluate(m).azErr);
      if (err < bestErr) [best, bestErr] = [m, err];
    }
    const e = evaluate(best);
    const bt = new Date(best);
    return {
      start: new Date(g[0]),
      end: new Date(g[g.length - 1]),
      best: { time: bt, pos: e.pos, azErrorDeg: e.azErr, altAboveTopDeg: e.above },
      sky: skyStateAt(camera, bt),
      moonlight: moonlightAt(camera, bt),
    };
  });
}

/** Joins windows from consecutive chunks that touch (gap <= 1 min). Input sorted by start. */
export function mergeWindows(ws: AlignmentWindow[]): AlignmentWindow[] {
  const out: AlignmentWindow[] = [];
  for (const w of ws) {
    const last = out[out.length - 1];
    if (last && w.start.getTime() - last.end.getTime() <= MIN_MS) {
      const keep = Math.abs(w.best.azErrorDeg) < Math.abs(last.best.azErrorDeg) ? w.best : last.best;
      out[out.length - 1] = { ...last, end: w.end, best: keep };
    } else out.push(w);
  }
  return out;
}
