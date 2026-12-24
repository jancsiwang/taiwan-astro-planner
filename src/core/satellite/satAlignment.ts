// Satellite alignment: moments in a visible pass when the satellite passes just above the landmark top.
import { relation } from '../geo/sightline';
import { angleDiffDeg, type AlignTolerance } from '../geo/standLine';
import type { Site } from '../types';
import { observeSatellite, type Satellite } from './orbit';
import type { PassPoint, VisiblePass } from './passes';

export const SATELLITE_TOLERANCE: AlignTolerance = { azimuthDeg: 1, altAboveMinDeg: 0, altAboveMaxDeg: 10 };

type Scored = PassPoint & { azErrorDeg: number; altAboveTopDeg: number };

export interface SatAlignment {
  pass: VisiblePass;
  start: Date;
  end: Date;
  /** The sample closest to the landmark azimuth. */
  best: Scored;
}

const STEP_MS = 1_000;
/** Bisection steps for a crossing between two samples: 1 s / 2^10 ≈ 1 ms. */
const CROSSING_ITERATIONS = 10;

export function satelliteAlignments(
  sat: Satellite,
  camera: Site,
  landmarkTop: Site,
  passes: VisiblePass[],
  tol: AlignTolerance,
): SatAlignment[] {
  const rel = relation(camera, landmarkTop);
  if (rel.tooClose) return [];
  const score = (ms: number): Scored | null => {
    const v = observeSatellite(sat, camera, new Date(ms));
    if (!v) return null;
    return {
      time: new Date(ms),
      azimuthDeg: v.azimuthDeg,
      altitudeDeg: v.altitudeDeg,
      azErrorDeg: angleDiffDeg(v.azimuthDeg, rel.azimuthDeg),
      altAboveTopDeg: v.altitudeDeg - rel.elevationAngleDeg,
    };
  };
  const ok = (s: Scored) =>
    Math.abs(s.azErrorDeg) <= tol.azimuthDeg && s.altAboveTopDeg >= tol.altAboveMinDeg && s.altAboveTopDeg <= tol.altAboveMaxDeg;
  // Near the zenith the azimuth can move several degrees per second, so a narrow window can lie between samples.
  const crossing = (a: Scored, b: Scored): Scored | null => {
    let lo = a.time.getTime();
    let hi = b.time.getTime();
    const sLo = Math.sign(a.azErrorDeg);
    for (let i = 0; i < CROSSING_ITERATIONS; i++) {
      const mid = (lo + hi) / 2;
      const m = score(mid);
      if (!m) return null;
      if (Math.sign(m.azErrorDeg) === sLo) lo = mid;
      else hi = mid;
    }
    return score((lo + hi) / 2);
  };

  const out: SatAlignment[] = [];
  for (const pass of passes) {
    let run: { start: Date; end: Date; best: Scored } | null = null;
    let prev: Scored | null = null;
    for (let ms = pass.start.time.getTime(); ms <= pass.end.time.getTime(); ms += STEP_MS) {
      const cur = score(ms);
      if (!cur) continue;
      const points: Scored[] = [];
      const signFlip = prev && Math.sign(prev.azErrorDeg) !== Math.sign(cur.azErrorDeg) && Math.abs(prev.azErrorDeg - cur.azErrorDeg) < 180;
      if (prev && signFlip && !ok(prev) && !ok(cur)) {
        const x = crossing(prev, cur);
        if (x) points.push(x);
      }
      points.push(cur);
      for (const p of points) {
        if (ok(p)) {
          if (!run) run = { start: p.time, end: p.time, best: p };
          run.end = p.time;
          if (Math.abs(p.azErrorDeg) < Math.abs(run.best.azErrorDeg)) run.best = p;
        } else if (run) {
          out.push({ pass, ...run });
          run = null;
        }
      }
      prev = cur;
    }
    if (run) out.push({ pass, ...run });
  }
  return out;
}
