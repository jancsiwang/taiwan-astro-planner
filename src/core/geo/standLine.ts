// Stand line: from the landmark, opposite to the body's azimuth. Standing on it puts the
// body behind the landmark; samples are classified by angle match and terrain line of sight.
import { horizontalAt } from '../astro/body';
import type { HorizontalPos, LatLon, Site, StandStatus, Target } from '../types';
import { direct, inverse } from './geodesy';
import { apparentElevationDeg, horizonDipDeg, isLineOfSightClear, type ProfilePoint } from './sightline';

export interface AlignTolerance {
  /** Allowed |body azimuth − azimuth to the landmark|, deg. */
  azimuthDeg: number;
  /** Allowed body altitude above the landmark top's apparent elevation, deg. */
  altAboveMinDeg: number;
  altAboveMaxDeg: number;
}

/** Default tolerances: GC (and other stars) ±5°, 0–20° above; Sun/Moon ±0.5°, 0–1° above. */
export function defaultTolerance(target: Target): AlignTolerance {
  return target.kind === 'star'
    ? { azimuthDeg: 5, altAboveMinDeg: 0, altAboveMaxDeg: 20 }
    : { azimuthDeg: 0.5, altAboveMinDeg: 0, altAboveMaxDeg: 1 };
}

/** Signed smallest difference a − b in degrees, in (−180, 180]. */
export function angleDiffDeg(a: number, b: number): number {
  const d = (((a - b) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

export const STAND_LINE_DEFAULT_LENGTH_M = 30_000;
export const STAND_LINE_STEP_M = 50;

/** Points at stepM, 2·stepM, … lengthM from the landmark, each seeing the landmark at bodyAzimuthDeg. */
export function standLinePoints(
  landmark: LatLon,
  bodyAzimuthDeg: number,
  lengthM = STAND_LINE_DEFAULT_LENGTH_M,
  stepM = STAND_LINE_STEP_M,
): { point: LatLon; distanceM: number }[] {
  const back = bodyAzimuthDeg + 180;
  const out: { point: LatLon; distanceM: number }[] = [];
  const n = Math.round(lengthM / stepM);
  for (let i = 1; i <= n; i++) {
    const d = i * stepM;
    let p = direct(landmark, back, d);
    // One correction for meridian convergence: make the forward azimuth P→landmark equal the body azimuth.
    const err = angleDiffDeg(bodyAzimuthDeg, inverse(p, landmark).azimuth1Deg);
    p = direct(landmark, back + err, d);
    out.push({ point: p, distanceM: d });
  }
  return out;
}

export interface StandSample {
  point: LatLon;
  distanceM: number;
  groundM: number | null;
  /** Apparent elevation of the landmark top from this point, deg; null without terrain. */
  elevationAngleDeg: number | null;
  body: HorizontalPos;
  status: StandStatus;
}

export function classifyStandLine(args: {
  landmarkTop: Site;
  points: { point: LatLon; distanceM: number }[];
  ground: (number | null)[];
  target: Target;
  time: Date;
  tolerance: AlignTolerance;
}): StandSample[] {
  const { landmarkTop, points, ground, target, time, tolerance } = args;
  return points.map((p, i) => {
    const raw = ground[i];
    // A non-finite sample is missing terrain, the same as null.
    const g = raw !== null && Number.isFinite(raw) ? raw : null;
    const body = horizontalAt(target, { ...p.point, elevationM: g ?? 0 }, time);
    if (g === null) return { ...p, groundM: null, elevationAngleDeg: null, body, status: 'noData' };
    const alpha = apparentElevationDeg(landmarkTop.elevationM, g, p.distanceM);
    // Terrain between this point and the landmark = the samples closer to the landmark.
    const profile: ProfilePoint[] = [];
    for (let j = i - 1; j >= 0; j--) profile.push({ distanceM: p.distanceM - points[j].distanceM, elevationM: ground[j] });
    const los = isLineOfSightClear(profile, g, landmarkTop.elevationM, p.distanceM);
    let status: StandStatus;
    if (los.clear === null) status = 'noData';
    else if (!los.clear) status = 'blocked';
    else {
      const azErr = Math.abs(angleDiffDeg(body.azimuthDeg, inverse(p.point, landmarkTop).azimuth1Deg));
      const above = body.altitudeDeg - alpha;
      // A body below this point's visible horizon cannot be seen behind the landmark.
      const aboveHorizon = body.altitudeDeg >= -horizonDipDeg(g);
      status =
        aboveHorizon && azErr <= tolerance.azimuthDeg && above >= tolerance.altAboveMinDeg && above <= tolerance.altAboveMaxDeg
          ? 'match'
          : 'visible';
    }
    return { ...p, groundM: g, elevationAngleDeg: alpha, body, status };
  });
}

/** Consecutive samples of equal status; each segment also ends at the next segment's first point. */
export function segmentsByStatus(samples: StandSample[]): { status: StandStatus; coords: LatLon[] }[] {
  const out: { status: StandStatus; coords: LatLon[] }[] = [];
  for (const s of samples) {
    const last = out[out.length - 1];
    if (last && last.status === s.status) last.coords.push(s.point);
    else {
      if (last) last.coords.push(s.point);
      out.push({ status: s.status, coords: [s.point] });
    }
  }
  return out;
}
