import { describe, expect, it } from 'vitest';
import { culmination } from '../astro/riseSet';
import { GALACTIC_CENTER, horizontalAt } from '../astro/body';
import { inverse } from './geodesy';
import { K_REFRACTION, NEAR_SKIP_M, R_EARTH_M } from './sightline';
import { classifyStandLine, defaultTolerance, segmentsByStatus, standLinePoints } from './standLine';

const L = { lat: 24.0, lon: 121.0 };

describe('standLinePoints', () => {
  it('every point sees the landmark exactly along the body azimuth', () => {
    const pts = standLinePoints(L, 135, 30_000, 50);
    expect(pts).toHaveLength(600);
    expect(pts[0].distanceM).toBe(50);
    expect(pts[599].distanceM).toBe(30_000);
    for (const p of pts) {
      const inv = inverse(p.point, L);
      expect(Math.abs(inv.azimuth1Deg - 135)).toBeLessThan(0.001);
      expect(Math.abs(inv.distanceM - p.distanceM)).toBeLessThan(0.5);
    }
  });
});

describe('defaultTolerance', () => {
  it('GC/stars: az ±5°, 0–20° above the top; Sun/Moon: az ±0.5°, 0–1° above', () => {
    expect(defaultTolerance(GALACTIC_CENTER)).toEqual({ azimuthDeg: 5, altAboveMinDeg: 0, altAboveMaxDeg: 20 });
    expect(defaultTolerance({ kind: 'moon' })).toEqual({ azimuthDeg: 0.5, altAboveMinDeg: 0, altAboveMaxDeg: 1 });
    expect(defaultTolerance({ kind: 'sun' })).toEqual({ azimuthDeg: 0.5, altAboveMinDeg: 0, altAboveMaxDeg: 1 });
  });
});

describe('classifyStandLine', () => {
  // Synthetic terrain: 3000 m summit at L, flat 1000 m ground, a 2900 m ridge 3 km out along the line.
  const landmarkTop = { ...L, elevationM: 3000 };
  const time = culmination(GALACTIC_CENTER, { ...L, elevationM: 1000 }, new Date('2027-05-01T04:00:00Z')).time;
  // The galactic centre culminates due south, so the stand line runs north from the summit.
  const points = standLinePoints(L, 180, 10_000, 100);
  const ridge = (d: number) => (d === 3000 ? 2900 : 1000);
  const tolerance = defaultTolerance(GALACTIC_CENTER);

  it('marks everything behind the ridge as blocked', () => {
    const s = classifyStandLine({ landmarkTop, points, ground: points.map((p) => ridge(p.distanceM)), target: GALACTIC_CENTER, time, tolerance });
    for (const x of s) if (x.distanceM >= 3000 + NEAR_SKIP_M) expect(x.status).toBe('blocked');
  });

  it('marks the spot where the GC (~36.9°) sits 0–20° above the summit (35.5° at 2.8 km) as a match', () => {
    const s = classifyStandLine({ landmarkTop, points, ground: points.map((p) => ridge(p.distanceM)), target: GALACTIC_CENTER, time, tolerance });
    expect(s.find((x) => x.distanceM === 2800)!.status).toBe('match');
    // At 500 m the summit is 76° up, far above the GC.
    expect(s.find((x) => x.distanceM === 500)!.status).toBe('visible');
  });

  it('missing terrain gives noData for that point and every point whose sight line crosses it', () => {
    const ground = points.map((p) => (p.distanceM === 2000 ? null : 1000));
    const s = classifyStandLine({ landmarkTop, points, ground, target: GALACTIC_CENTER, time, tolerance });
    for (const x of s) {
      if (x.distanceM < 2000) expect(x.status).not.toBe('noData');
      else expect(x.status).toBe('noData');
    }
  });

  it('NaN terrain is treated like missing terrain (noData, ground null), never as visible', () => {
    const ground = points.map((p) => (p.distanceM === 2000 ? NaN : 1000));
    const s = classifyStandLine({ landmarkTop, points, ground, target: GALACTIC_CENTER, time, tolerance });
    for (const x of s) {
      if (x.distanceM < 2000) expect(x.status).not.toBe('noData');
      else expect(x.status).toBe('noData');
    }
    expect(s.find((x) => x.distanceM === 2000)!.groundM).toBeNull();
  });
});

describe('segmentsByStatus', () => {
  it('groups consecutive samples and keeps segments connected', () => {
    const mk = (lat: number, status: 'match' | 'visible' | 'blocked') => ({
      point: { lat, lon: 121 }, distanceM: 0, groundM: 0, elevationAngleDeg: 0, body: { azimuthDeg: 0, altitudeDeg: 0 }, status,
    });
    const segs = segmentsByStatus([mk(1, 'visible'), mk(2, 'visible'), mk(3, 'match'), mk(4, 'blocked')]);
    expect(segs.map((s) => s.status)).toEqual(['visible', 'match', 'blocked']);
    expect(segs[0].coords.map((c) => c.lat)).toEqual([1, 2, 3]);
    expect(segs[1].coords.map((c) => c.lat)).toEqual([3, 4]);
    expect(segs[2].coords.map((c) => c.lat)).toEqual([4]);
  });
});

describe('classifyStandLine below the horizon', () => {
  it('does not mark a match when the body is below the visible horizon of that stand point', () => {
    // Lighthouse top 50 m at L; one stand point 10 km out on a 567 m hill sees it at −3.0°.
    // The Sun is at about −2.5° there, 0.5° above the top, but the horizon dip at 567 m is about 0.7°.
    const sun = { kind: 'sun' as const };
    const top = { ...L, elevationM: 50 };
    let time = new Date('2027-05-02T10:00:00Z');
    while (horizontalAt(sun, top, time).altitudeDeg > -2.5) time = new Date(time.getTime() + 60_000);
    const points = standLinePoints(L, horizontalAt(sun, top, time).azimuthDeg, 10_000, 100);
    const d = 10_000;
    const hill = 50 + d * Math.tan((3 * Math.PI) / 180) - (d * d) / (2 * (R_EARTH_M / (1 - K_REFRACTION)));
    const ground = points.map((p) => (p.distanceM === d ? hill : 0));
    const s = classifyStandLine({ landmarkTop: top, points, ground, target: sun, time, tolerance: defaultTolerance(sun) });
    const last = s[s.length - 1];
    expect(last.elevationAngleDeg).toBeCloseTo(-3, 1);
    expect(last.body.altitudeDeg - last.elevationAngleDeg!).toBeGreaterThan(0);
    expect(last.body.altitudeDeg - last.elevationAngleDeg!).toBeLessThan(1);
    expect(last.status).toBe('visible');
  });
});
