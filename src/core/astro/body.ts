// Topocentric positions of the Sun, Moon and fixed stars (galactic centre, meteor radiants).
import * as A from 'astronomy-engine';
import type { HorizontalPos, Site, Target } from '../types';

/** RA 17h45m40s, Dec −29°00′28″ (J2000). */
export const GALACTIC_CENTER: Target = {
  kind: 'star',
  id: 'gc',
  name: '銀河中心',
  raHours: 17 + 45 / 60 + 40 / 3600,
  decDeg: -(29 + 0 / 60 + 28 / 3600),
};

/** Only used for parallax, which is negligible at this distance. */
const STAR_DISTANCE_LY = 26_000;

/** Maps a target to an astronomy-engine body; star targets are (re)defined in slot Star1 on every call. */
export function astroBody(target: Target): A.Body {
  switch (target.kind) {
    case 'sun':
      return A.Body.Sun;
    case 'moon':
      return A.Body.Moon;
    case 'star':
      A.DefineStar(A.Body.Star1, target.raHours, target.decDeg, STAR_DISTANCE_LY);
      return A.Body.Star1;
  }
}

export function observerOf(site: Site): A.Observer {
  return new A.Observer(site.lat, site.lon, site.elevationM);
}

/** Apparent azimuth/altitude with standard ("normal") atmospheric refraction. */
export function horizontalAt(target: Target, site: Site, t: Date): HorizontalPos {
  const body = astroBody(target);
  const obs = observerOf(site);
  const eq = A.Equator(body, t, obs, true, true);
  const hor = A.Horizon(t, obs, eq.ra, eq.dec, 'normal');
  return { azimuthDeg: hor.azimuth, altitudeDeg: hor.altitude };
}

/** Altitude without refraction; the twilight thresholds (−0.833, −6, −12, −18 deg) are defined on it. */
export function geometricAltitudeDeg(target: Target, site: Site, t: Date): number {
  const obs = observerOf(site);
  const eq = A.Equator(astroBody(target), t, obs, true, true);
  return A.Horizon(t, obs, eq.ra, eq.dec).altitude;
}
