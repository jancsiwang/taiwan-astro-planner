// Sky items for the 模擬取景 view: the target's track over the timeline span, whether a sky
// position is behind the terrain skyline, and database landmarks visible from the camera.
import { horizontalAt } from '../astro/body';
import { relation } from '../geo/sightline';
import { twNoonUtc, TW_OFFSET_MS } from '../time';
import type { HorizontalPos, Site, Target } from '../types';
import type { Landmark } from '../../data/landmarkTypes';
import { skylineAt, type Skyline } from './skyline';

const MIN_MS = 60_000;
const DAY_MIN = 1_440;
const HOUR_MS = 3_600_000;

/** Target positions every stepMin over the timeline span (12:00 to 12:00 UTC+8); hour marks whole UTC+8 hours. */
export function nightTrack(target: Target, site: Site, twDate: string, stepMin = 10): { time: Date; pos: HorizontalPos; hour: boolean }[] {
  const start = twNoonUtc(twDate).getTime();
  const out: { time: Date; pos: HorizontalPos; hour: boolean }[] = [];
  for (let m = 0; m < DAY_MIN; m += stepMin) {
    const time = new Date(start + m * MIN_MS);
    out.push({ time, pos: horizontalAt(target, site, time), hour: (time.getTime() + TW_OFFSET_MS) % HOUR_MS === 0 });
  }
  return out;
}

export type Occlusion = 'clear' | 'hidden' | 'unknown';

export function occlusion(pos: HorizontalPos, sky: Skyline): Occlusion {
  const s = skylineAt(sky, pos.azimuthDeg);
  // With missing tiles angleDeg is the highest terrain that did load, a lower bound: below it is surely hidden.
  if (pos.altitudeDeg < s.angleDeg) return 'hidden';
  return s.noData ? 'unknown' : 'clear';
}

/** Elevation of the visible top above sea level, m: summit/ground for peaks and spots, light height for lighthouses. */
export function landmarkTopM(l: Landmark): number | null {
  return l.type === 'lighthouse' ? l.lightHeightM : l.elevationM;
}

/** Terrain this close in front of a landmark is its own slope, not something hiding it: max(200 m, 1% of the distance). */
const OWN_SLOPE_MIN_M = 200;
const OWN_SLOPE_FRACTION = 0.01;

export interface SiteInView {
  azimuthDeg: number;
  elevationDeg: number;
  distanceM: number;
  status: Occlusion;
}

export interface LandmarkInView extends SiteInView {
  landmark: Landmark;
}

/** Direction of a landmark top from the camera and whether terrain in front of it hides it; null within 60 m or beyond max. */
export function siteInView(camera: Site, top: Site, rayMaxAngle: Skyline['rayMaxAngle'], maxDistanceM = 200_000): SiteInView | null {
  const r = relation(camera, top);
  if (r.tooClose || r.distanceM > maxDistanceM) return null;
  const before = rayMaxAngle(r.azimuthDeg, r.distanceM - Math.max(OWN_SLOPE_MIN_M, OWN_SLOPE_FRACTION * r.distanceM));
  const status: Occlusion = before.angleDeg > r.elevationAngleDeg ? 'hidden' : before.noData ? 'unknown' : 'clear';
  return { azimuthDeg: r.azimuthDeg, elevationDeg: r.elevationAngleDeg, distanceM: r.distanceM, status };
}

export function landmarksInView(
  camera: Site,
  landmarks: Landmark[],
  rayMaxAngle: Skyline['rayMaxAngle'],
  maxDistanceM = 200_000,
): LandmarkInView[] {
  const out: LandmarkInView[] = [];
  for (const l of landmarks) {
    const top = landmarkTopM(l);
    if (top === null) continue;
    const v = siteInView(camera, { lat: l.lat, lon: l.lon, elevationM: top }, rayMaxAngle, maxDistanceM);
    if (v) out.push({ landmark: l, ...v });
  }
  return out;
}
