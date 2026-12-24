// Galactic plane (galactic latitude 0°) in the observer's sky, for drawing the Milky Way's direction in the
// 模擬取景 view. Uses astronomy-engine's IAU 1958 galactic frame (J2000).
import * as A from 'astronomy-engine';
import type { Site } from '../types';
import { observerOf } from './body';

function galacticVector(lDeg: number, bDeg: number): A.Vector {
  // The time only labels the vector; the GAL -> EQJ rotation does not depend on it.
  const gal = A.VectorFromSphere(new A.Spherical(bDeg, lDeg, 1), new Date(0));
  return A.RotateVector(A.Rotation_GAL_EQJ(), gal);
}

export function galacticToEquatorialJ2000(lDeg: number, bDeg: number): { raDeg: number; decDeg: number } {
  const s = A.SphereFromVector(galacticVector(lDeg, bDeg));
  return { raDeg: s.lon, decDeg: s.lat };
}

/** Points of the galactic plane every stepDeg of longitude, with apparent azimuth/altitude (standard refraction). */
export function galacticPlane(site: Site, t: Date, stepDeg = 1): { lDeg: number; azimuthDeg: number; altitudeDeg: number }[] {
  const toHor = A.Rotation_EQJ_HOR(t, observerOf(site));
  const out: { lDeg: number; azimuthDeg: number; altitudeDeg: number }[] = [];
  for (let l = 0; l < 360; l += stepDeg) {
    const eqj = galacticVector(l, 0);
    const hor = A.HorizonFromVector(A.RotateVector(toHor, new A.Vector(eqj.x, eqj.y, eqj.z, new A.AstroTime(t))), 'normal');
    out.push({ lDeg: l, azimuthDeg: hor.lon, altitudeDeg: hor.lat });
  }
  return out;
}
