// Apparent elevation angle with Earth curvature and standard terrestrial refraction,
// and terrain line-of-sight checks.
import type { Site } from '../types';
import { inverse } from './geodesy';

export const R_EARTH_M = 6_371_000;
export const K_REFRACTION = 0.13;
const R_EFFECTIVE_M = R_EARTH_M / (1 - K_REFRACTION);
/** Terrain closer than this to the observer is not used for blocking (DEM resolution ~30 m). */
export const NEAR_SKIP_M = 60;

const R2D = 180 / Math.PI;

/** alpha = atan2(hT - hO - d^2 / (2 R'), d), in degrees. */
export function apparentElevationDeg(hTargetM: number, hObserverM: number, distanceM: number): number {
  return Math.atan2(hTargetM - hObserverM - (distanceM * distanceM) / (2 * R_EFFECTIVE_M), distanceM) * R2D;
}

/**
 * Angle of the visible (sea-level) horizon below the horizontal, in degrees, for an observer at hM,
 * on the same refracted Earth (R' = R / (1 − k)) as apparentElevationDeg. 0 at or below sea level.
 */
export function horizonDipDeg(hM: number): number {
  return hM > 0 ? Math.acos(R_EFFECTIVE_M / (R_EFFECTIVE_M + hM)) * R2D : 0;
}

export interface ProfilePoint {
  /** Horizontal distance from the observer, m. */
  distanceM: number;
  elevationM: number | null;
}

/**
 * Line of sight from the observer to the target top, given the terrain profile between them.
 * clear: null means the answer is unknown (missing or non-finite elevations) and must never be
 * treated as visible.
 */
export function isLineOfSightClear(
  profile: ProfilePoint[],
  observerElevM: number,
  targetElevM: number,
  targetDistanceM: number,
): { clear: boolean | null; blockingDistanceM?: number } {
  // NaN compares false against everything, so it would otherwise never block: treat it as unknown.
  if (!Number.isFinite(observerElevM) || !Number.isFinite(targetElevM)) return { clear: null };
  const targetAngle = apparentElevationDeg(targetElevM, observerElevM, targetDistanceM);
  let unknown = false;
  for (const p of profile) {
    if (p.distanceM < NEAR_SKIP_M || p.distanceM >= targetDistanceM) continue;
    if (p.elevationM === null || !Number.isFinite(p.elevationM)) {
      unknown = true;
      continue;
    }
    if (apparentElevationDeg(p.elevationM, observerElevM, p.distanceM) > targetAngle) {
      return { clear: false, blockingDistanceM: p.distanceM };
    }
  }
  return unknown ? { clear: null } : { clear: true };
}

export function relation(
  camera: Site,
  landmarkTop: Site,
): { distanceM: number; azimuthDeg: number; elevationAngleDeg: number; tooClose: boolean } {
  const inv = inverse(camera, landmarkTop);
  return {
    distanceM: inv.distanceM,
    azimuthDeg: inv.azimuth1Deg,
    elevationAngleDeg: apparentElevationDeg(landmarkTop.elevationM, camera.elevationM, inv.distanceM),
    tooClose: inv.distanceM < NEAR_SKIP_M,
  };
}
