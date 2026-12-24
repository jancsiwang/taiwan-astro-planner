// Aircraft as seen from the camera: azimuth, apparent elevation, distance, and whether it is in,
// or about to enter, the framing direction (straight-line extrapolation at constant altitude).
import { direct, inverse } from '../geo/geodesy';
import { apparentElevationDeg, horizonDipDeg } from '../geo/sightline';
import { angleDiffDeg } from '../geo/standLine';
import type { LatLon, Site } from '../types';
import type { Aircraft } from './adsb';

export interface AircraftView {
  azimuthDeg: number;
  /** Apparent elevation with Earth curvature and refraction k = 0.13. */
  elevationDeg: number;
  distanceM: number;
}

export interface Frame {
  /** Centre of the framing direction, degrees clockwise from north. */
  azimuthDeg: number;
  halfWidthDeg: number;
  maxElevationDeg: number;
}

export type FrameStatus = { kind: 'inFrame' } | { kind: 'entering'; inS: number } | { kind: 'out' };

/** Default look-ahead for "entering", s, and the check step, s. */
export const ENTER_HORIZON_S = 300;
export const ENTER_STEP_S = 10;

export function aircraftView(camera: Site, ac: Aircraft): AircraftView | null {
  if (ac.altitudeM === null) return null;
  const inv = inverse(camera, ac.pos);
  return {
    azimuthDeg: inv.azimuth1Deg,
    elevationDeg: apparentElevationDeg(ac.altitudeM, camera.elevationM, inv.distanceM),
    distanceM: inv.distanceM,
  };
}

export function extrapolate(ac: Aircraft, seconds: number): LatLon | null {
  if (ac.trackDeg === null || ac.groundSpeedMs === null) return null;
  return direct(ac.pos, ac.trackDeg, ac.groundSpeedMs * seconds);
}

export function frameStatus(camera: Site, ac: Aircraft, frame: Frame, horizonS = ENTER_HORIZON_S, stepS = ENTER_STEP_S): FrameStatus {
  // Below the camera's sea horizon an aircraft cannot be seen against the sky.
  const minElevation = -horizonDipDeg(camera.elevationM);
  const inside = (v: AircraftView | null) =>
    !!v && Math.abs(angleDiffDeg(v.azimuthDeg, frame.azimuthDeg)) <= frame.halfWidthDeg && v.elevationDeg >= minElevation && v.elevationDeg <= frame.maxElevationDeg;
  if (inside(aircraftView(camera, ac))) return { kind: 'inFrame' };
  if (ac.altitudeM === null) return { kind: 'out' };
  for (let s = stepS; s <= horizonS; s += stepS) {
    const p = extrapolate(ac, s);
    if (!p) break;
    if (inside(aircraftView(camera, { ...ac, pos: p }))) return { kind: 'entering', inS: s };
  }
  return { kind: 'out' };
}
