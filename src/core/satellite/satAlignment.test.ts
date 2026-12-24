import { describe, expect, it } from 'vitest';
import { direct } from '../geo/geodesy';
import { K_REFRACTION, R_EARTH_M } from '../geo/sightline';
import type { Site } from '../types';
import fixture from './fixtures/celestrak-20261210.json';
import { observeSatellite, parseOmmList } from './orbit';
import { findVisiblePasses } from './passes';
import { SATELLITE_TOLERANCE, satelliteAlignments } from './satAlignment';

const WULING: Site = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };
const ISS = parseOmmList(fixture).sats[0];
const PASSES = findVisiblePasses(ISS, WULING, new Date('2026-12-10T00:00:00Z'), new Date('2026-12-13T00:00:00Z'));

/** A landmark top seen from the camera at the given azimuth and apparent elevation (same model as sightline.relation). */
function landmarkAt(azDeg: number, distanceM: number, elevDeg: number): Site {
  const p = direct(WULING, azDeg, distanceM);
  const rEff = R_EARTH_M / (1 - K_REFRACTION);
  return { ...p, elevationM: WULING.elevationM + distanceM * Math.tan((elevDeg * Math.PI) / 180) + (distanceM * distanceM) / (2 * rEff) };
}

describe('satelliteAlignments', () => {
  // The 20261210 pass peaks at 21:03:34 UTC, 25.5° (Heavens-Above lists 21:03:33, 25°, SE).
  const pass = PASSES[0];
  const at = observeSatellite(ISS, WULING, pass.max.time)!;

  it('finds the ISS crossing a landmark 3° below it at its highest point', () => {
    const top = landmarkAt(at.azimuthDeg, 8_000, at.altitudeDeg - 3);
    const r = satelliteAlignments(ISS, WULING, top, PASSES, SATELLITE_TOLERANCE);
    expect(r).toHaveLength(1);
    expect(r[0].pass).toBe(pass);
    expect(r[0].start.getTime()).toBeLessThanOrEqual(pass.max.time.getTime() + 5_000);
    expect(r[0].end.getTime()).toBeGreaterThanOrEqual(pass.max.time.getTime() - 5_000);
    expect(r[0].best.altAboveTopDeg).toBeGreaterThanOrEqual(2);
    expect(r[0].best.altAboveTopDeg).toBeLessThanOrEqual(4);
    expect(Math.abs(r[0].best.azErrorDeg)).toBeLessThanOrEqual(SATELLITE_TOLERANCE.azimuthDeg);
  });

  it('finds nothing when the landmark is 90° away in azimuth', () => {
    const top = landmarkAt(at.azimuthDeg + 90, 8_000, at.altitudeDeg - 3);
    expect(satelliteAlignments(ISS, WULING, top, PASSES, SATELLITE_TOLERANCE)).toEqual([]);
  });

  it('finds nothing when the two pins are within 60 m', () => {
    const top = { ...direct(WULING, at.azimuthDeg, 30), elevationM: WULING.elevationM + 20 };
    expect(satelliteAlignments(ISS, WULING, top, PASSES, SATELLITE_TOLERANCE)).toEqual([]);
  });

  // On the 64° pass of 20261212 the azimuth moves ~1.6°/s, so a 0.3° window lies between two 1 s samples.
  it('finds a crossing that falls between two 1 s samples', () => {
    const high = PASSES[3];
    const t = new Date(high.start.time.getTime() + 10_500);
    const v = observeSatellite(ISS, WULING, t)!;
    const top = landmarkAt(v.azimuthDeg, 3_000, v.altitudeDeg - 3);
    const r = satelliteAlignments(ISS, WULING, top, PASSES, { azimuthDeg: 0.3, altAboveMinDeg: 0, altAboveMaxDeg: 10 });
    expect(r).toHaveLength(1);
    expect(Math.abs(r[0].best.time.getTime() - t.getTime())).toBeLessThanOrEqual(200);
    expect(Math.abs(r[0].best.azErrorDeg)).toBeLessThanOrEqual(0.3);
  });
});
