// Sunrise, sunset, moonrise and moonset behind the terrain skyline: when the upper limb
// clears (or drops behind) the skyline at its azimuth, seen from the camera.
import * as A from 'astronomy-engine';
import { horizonDipDeg } from '../geo/sightline';
import type { HorizontalPos, Site } from '../types';
import { occlusion } from '../view/sky';
import type { Skyline } from '../view/skyline';
import { astroBody, observerOf } from './body';
import { riseSet } from './riseSet';

export type RiseSetBody = { kind: 'sun' } | { kind: 'moon' };

export type TerrainEvent =
  | { kind: 'found'; time: Date; azimuthDeg: number; altitudeDeg: number; differenceMin: number }
  | { kind: 'noData'; time: Date; azimuthDeg: number }
  | { kind: 'never' };

const RADIUS_KM: Record<RiseSetBody['kind'], number> = { sun: 695_700, moon: 1_737.4 };
const AU_KM = 149_597_870.7;
const R2D = 180 / Math.PI;
const SEC_MS = 1_000;
const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
/** The scan starts this far on the far side of the horizon time, to cover small dip-model differences. */
const MARGIN_MS = 30 * MIN_MS;

/** Apparent upper limb: centre with standard refraction plus the topocentric semi-diameter. */
export function upperLimb(target: RiseSetBody, site: Site, t: Date): HorizontalPos {
  const obs = observerOf(site);
  const eq = A.Equator(astroBody(target), t, obs, true, true);
  const hor = A.Horizon(t, obs, eq.ra, eq.dec, 'normal');
  const semiDiameterDeg = Math.asin(RADIUS_KM[target.kind] / (eq.dist * AU_KM)) * R2D;
  return { azimuthDeg: hor.azimuth, altitudeDeg: hor.altitude + semiDiameterDeg };
}

type Seen = 'hidden' | 'clear' | 'unknown';
type Hit = { kind: 'clear' | 'unknown'; t: number } | null;

/**
 * Steps from fromMs towards endMs (inclusive) every stepMs; the first sample that is not hidden decides.
 * A clear one is refined by bisection against the last hidden sample, to 1 s; if terrain is missing at the
 * refined moment's azimuth, the result is unknown after all.
 */
function firstSeen(seen: (t: number) => Seen, fromMs: number, endMs: number, stepMs: number): Hit {
  const dir = Math.sign(stepMs);
  let prev: number | null = null;
  for (let t = fromMs; (t - endMs) * dir <= 0; t += stepMs) {
    const s = seen(t);
    if (s === 'hidden') {
      prev = t;
      continue;
    }
    if (s === 'unknown') return { kind: 'unknown', t };
    let hidden = prev ?? t;
    let clear = t;
    let clearSeen: Seen = 'clear';
    while (Math.abs(clear - hidden) > SEC_MS) {
      const mid = Math.round((hidden + clear) / 2 / SEC_MS) * SEC_MS;
      if (mid === hidden || mid === clear) break;
      const m = seen(mid);
      if (m === 'hidden') hidden = mid;
      else {
        clear = mid;
        clearSeen = m;
      }
    }
    return { kind: clearSeen === 'clear' ? 'clear' : 'unknown', t: clear };
  }
  return null;
}

/**
 * First appearance ('rise') or last disappearance ('set') of the body over the skyline, near horizonTime.
 * Rise scans forward from horizonTime − 30 min to the next horizon set (or +24 h); set scans backward from
 * horizonTime + 30 min to the previous horizon rise (or −24 h); 1 min steps, then bisection to 1 s.
 * Below the sea horizon (−dip at the camera height) counts as hidden.
 *
 * differenceMin is the terrain's effect: minutes against the same scan over a bare sea horizon, positive
 * when the terrain makes the rise later or the set earlier. It is not measured against horizonTime, because
 * astronomy-engine's horizon model differs from this one by up to about 1 min on a high camera.
 */
export function terrainRiseSet(target: RiseSetBody, site: Site, sky: Skyline, dir: 'rise' | 'set', horizonTime: Date): TerrainEvent {
  const dipDeg = horizonDipDeg(site.elevationM);
  const limb = (t: number) => upperLimb(target, site, new Date(t));
  const withTerrain = (t: number): Seen => {
    const pos = limb(t);
    return pos.altitudeDeg < -dipDeg ? 'hidden' : occlusion(pos, sky);
  };
  const seaOnly = (t: number): Seen => (limb(t).altitudeDeg < -dipDeg ? 'hidden' : 'clear');

  const step = dir === 'rise' ? MIN_MS : -MIN_MS;
  const h = horizonTime.getTime();
  const other = riseSet(target, site, dir === 'rise' ? 'set' : 'rise', horizonTime, dir === 'rise' ? 1 : -1);
  const endMs = other ? other.getTime() : h + Math.sign(step) * DAY_MS;
  const fromMs = h - Math.sign(step) * MARGIN_MS;

  const hit = firstSeen(withTerrain, fromMs, endMs, step);
  if (!hit) return { kind: 'never' };
  const pos = limb(hit.t);
  if (hit.kind === 'unknown') return { kind: 'noData', time: new Date(hit.t), azimuthDeg: pos.azimuthDeg };
  const open = firstSeen(seaOnly, fromMs, endMs, step);
  const openMs = open ? open.t : h;
  return {
    kind: 'found',
    time: new Date(hit.t),
    azimuthDeg: pos.azimuthDeg,
    altitudeDeg: pos.altitudeDeg,
    differenceMin: ((hit.t - openMs) / MIN_MS) * Math.sign(step),
  };
}
