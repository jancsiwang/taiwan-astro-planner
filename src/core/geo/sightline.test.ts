import { describe, expect, it } from 'vitest';
import { apparentElevationDeg, horizonDipDeg, isLineOfSightClear, NEAR_SKIP_M, relation, type ProfilePoint } from './sightline';

// Hand calculation: alpha = atan2(hL - hC - d^2 / (2 R'), d), R' = R / (1 - k),
// R = 6,371,000 m, k = 0.13  =>  R' = 7,322,988.5 m.
describe('apparentElevationDeg', () => {
  it('50 km, 3952 m target from 3275 m: curvature drop 170.70 m => 0.58016 deg', () => {
    // d^2/(2R') = 2.5e9 / 14,645,977.0 = 170.695 m; atan2(677 - 170.695, 50000) = 0.580163 deg
    expect(apparentElevationDeg(3952, 3275, 50_000)).toBeCloseTo(0.580163, 5);
  });

  it('5 km, 3417 m target from 3000 m: curvature drop 1.707 m => 4.74801 deg', () => {
    // d^2/(2R') = 25e6 / 14,645,977.0 = 1.70695 m; atan2(417 - 1.70695, 5000) = 4.748009 deg
    expect(apparentElevationDeg(3417, 3000, 5_000)).toBeCloseTo(4.748009, 5);
  });

  it('is negative when the target is lower than the observer', () => {
    expect(apparentElevationDeg(1000, 2000, 10_000)).toBeLessThan(0);
  });
});

const flat = (elev: number, upToM: number, stepM: number): ProfilePoint[] => {
  const out: ProfilePoint[] = [];
  for (let d = stepM; d < upToM; d += stepM) out.push({ distanceM: d, elevationM: elev });
  return out;
};

describe('isLineOfSightClear', () => {
  it('is clear over flat 1000 m ground to a 2000 m summit 10 km away', () => {
    expect(isLineOfSightClear(flat(1000, 10_000, 100), 1000, 2000, 10_000)).toEqual({ clear: true });
  });

  it('is blocked by an 1800 m point 5 km out (9.07 deg > 5.67 deg to the summit)', () => {
    const profile = flat(1000, 10_000, 100).map((p) => (p.distanceM === 5000 ? { ...p, elevationM: 1800 } : p));
    expect(isLineOfSightClear(profile, 1000, 2000, 10_000)).toEqual({ clear: false, blockingDistanceM: 5000 });
  });

  it(`ignores terrain within ${NEAR_SKIP_M} m of the observer (DEM resolution ~30 m)`, () => {
    const profile = [{ distanceM: 30, elevationM: 1100 }, ...flat(1000, 10_000, 100)];
    expect(isLineOfSightClear(profile, 1000, 2000, 10_000)).toEqual({ clear: true });
  });

  it('reports unknown (null), never clear, when any profile elevation is missing', () => {
    const profile = flat(1000, 10_000, 100).map((p) => (p.distanceM === 3000 ? { ...p, elevationM: null } : p));
    expect(isLineOfSightClear(profile, 1000, 2000, 10_000)).toEqual({ clear: null });
  });

  it('reports unknown (null), never clear, when a profile elevation is NaN', () => {
    const profile = flat(1000, 10_000, 100).map((p) => (p.distanceM === 3000 ? { ...p, elevationM: NaN } : p));
    expect(isLineOfSightClear(profile, 1000, 2000, 10_000)).toEqual({ clear: null });
  });

  it('reports unknown (null) when the observer or target elevation is NaN', () => {
    const profile = flat(1000, 10_000, 100);
    expect(isLineOfSightClear(profile, NaN, 2000, 10_000)).toEqual({ clear: null });
    expect(isLineOfSightClear(profile, 1000, NaN, 10_000)).toEqual({ clear: null });
  });
});

describe('relation', () => {
  it('flags a landmark closer than the near-skip distance as too close', () => {
    const r = relation({ lat: 24.0, lon: 121.0, elevationM: 1000 }, { lat: 24.0002, lon: 121.0, elevationM: 1010 });
    expect(r.tooClose).toBe(true);
  });

  it('gives distance, azimuth and apparent elevation for a distant landmark', () => {
    // Due north, 0.1 deg of latitude at 24 deg N is ~11.07 km.
    const r = relation({ lat: 24.0, lon: 121.0, elevationM: 1000 }, { lat: 24.1, lon: 121.0, elevationM: 3000 });
    expect(r.tooClose).toBe(false);
    expect(r.azimuthDeg).toBeCloseTo(0, 6);
    expect(r.distanceM).toBeGreaterThan(11_000);
    expect(r.distanceM).toBeLessThan(11_100);
    expect(r.elevationAngleDeg).toBeCloseTo(apparentElevationDeg(3000, 1000, r.distanceM), 9);
  });
});

describe('horizonDipDeg', () => {
  it('is 0 at sea level and close to the navigation rule 1.76′·√h (Bowditch) at 3,275 m', () => {
    expect(horizonDipDeg(0)).toBe(0);
    expect(horizonDipDeg(-5)).toBe(0);
    expect(Math.abs(horizonDipDeg(3275) - (1.76 * Math.sqrt(3275)) / 60)).toBeLessThan(0.05);
  });
});
