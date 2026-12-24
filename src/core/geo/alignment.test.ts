import { describe, expect, it } from 'vitest';
import { GALACTIC_CENTER, horizontalAt } from '../astro/body';
import { skyStateAt } from '../astro/night';
import type { Site, Target } from '../types';
import { direct } from './geodesy';
import { R_EARTH_M, K_REFRACTION, relation } from './sightline';
import { angleDiffDeg, defaultTolerance, type AlignTolerance } from './standLine';
import { mergeWindows, scanAlignment } from './alignment';

const CAMERA: Site = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };

/** Places a landmark at (azimuth, distance) from the camera so that its top appears at `elevDeg`. */
function landmarkAt(azDeg: number, distanceM: number, elevDeg: number): Site {
  const p = direct(CAMERA, azDeg, distanceM);
  const rEff = R_EARTH_M / (1 - K_REFRACTION);
  const h = CAMERA.elevationM + distanceM * Math.tan((elevDeg * Math.PI) / 180) + (distanceM * distanceM) / (2 * rEff);
  return { ...p, elevationM: h };
}

/** Reference: evaluate every minute and group consecutive matching minutes. */
function bruteForce(camera: Site, top: Site, target: Target, tol: AlignTolerance, darkOnly: boolean, from: Date, to: Date) {
  const rel = relation(camera, top);
  const mins: number[] = [];
  for (let t = from.getTime(); t < to.getTime(); t += 60_000) {
    const pos = horizontalAt(target, camera, new Date(t));
    const above = pos.altitudeDeg - rel.elevationAngleDeg;
    const ok =
      Math.abs(angleDiffDeg(pos.azimuthDeg, rel.azimuthDeg)) <= tol.azimuthDeg &&
      above >= tol.altAboveMinDeg &&
      above <= tol.altAboveMaxDeg &&
      (!darkOnly || skyStateAt(camera, new Date(t)) === 'dark');
    if (ok) mins.push(t);
  }
  const windows: { start: number; end: number }[] = [];
  for (const m of mins) {
    const last = windows[windows.length - 1];
    if (last && m - last.end <= 60_000) last.end = m;
    else windows.push({ start: m, end: m });
  }
  return windows;
}

describe('scanAlignment', () => {
  it('finds the same windows as a minute-by-minute scan for the galactic centre over 2 nights', () => {
    const top = landmarkAt(180, 2000, 26.6);
    const tol = defaultTolerance(GALACTIC_CENTER);
    const from = new Date('2027-05-01T04:00:00Z');
    const to = new Date('2027-05-03T04:00:00Z');
    const got = scanAlignment({ camera: CAMERA, landmarkTop: top, target: GALACTIC_CENTER, tolerance: tol, darkOnly: true }, from, to);
    const want = bruteForce(CAMERA, top, GALACTIC_CENTER, tol, true, from, to);
    expect(want.length).toBeGreaterThan(0);
    expect(got.map((w) => [w.start.getTime(), w.end.getTime()])).toEqual(want.map((w) => [w.start, w.end]));
    for (const w of got) expect(w.sky).toBe('dark');
  });

  it('catches a short sunrise window with ±0.5° tolerance (fast-moving body)', () => {
    const t0 = new Date('2027-05-01T21:40:00Z'); // shortly after sunrise in UTC+8
    const sun = horizontalAt({ kind: 'sun' }, CAMERA, t0);
    const top = landmarkAt(sun.azimuthDeg, 5000, sun.altitudeDeg - 0.5);
    const tol = defaultTolerance({ kind: 'sun' });
    const from = new Date('2027-05-01T04:00:00Z');
    const to = new Date('2027-05-02T04:00:00Z');
    const got = scanAlignment({ camera: CAMERA, landmarkTop: top, target: { kind: 'sun' }, tolerance: tol, darkOnly: false }, from, to);
    const want = bruteForce(CAMERA, top, { kind: 'sun' }, tol, false, from, to);
    expect(want.length).toBeGreaterThan(0);
    expect(got.map((w) => [w.start.getTime(), w.end.getTime()])).toEqual(want.map((w) => [w.start, w.end]));
  });

  it('chunked scans merged with mergeWindows equal one continuous scan', () => {
    const top = landmarkAt(180, 2000, 26.6);
    const args = { camera: CAMERA, landmarkTop: top, target: GALACTIC_CENTER, tolerance: defaultTolerance(GALACTIC_CENTER), darkOnly: true };
    const from = new Date('2027-05-01T04:00:00Z');
    const mid = new Date('2027-05-01T19:00:00Z'); // splits the night's window
    const to = new Date('2027-05-02T04:00:00Z');
    const whole = scanAlignment(args, from, to);
    const merged = mergeWindows([...scanAlignment(args, from, mid), ...scanAlignment(args, mid, to)]);
    expect(merged.map((w) => [w.start.getTime(), w.end.getTime()])).toEqual(whole.map((w) => [w.start.getTime(), w.end.getTime()]));
  });

  it('reports a best minute inside the tolerance', () => {
    const top = landmarkAt(180, 2000, 26.6);
    const tol = defaultTolerance(GALACTIC_CENTER);
    const got = scanAlignment(
      { camera: CAMERA, landmarkTop: top, target: GALACTIC_CENTER, tolerance: tol, darkOnly: true },
      new Date('2027-05-01T04:00:00Z'),
      new Date('2027-05-02T04:00:00Z'),
    );
    for (const w of got) {
      expect(Math.abs(w.best.azErrorDeg)).toBeLessThanOrEqual(tol.azimuthDeg);
      expect(w.best.altAboveTopDeg).toBeGreaterThanOrEqual(tol.altAboveMinDeg);
      expect(w.best.altAboveTopDeg).toBeLessThanOrEqual(tol.altAboveMaxDeg);
    }
  });
});

describe('scanAlignment guards', () => {
  it('returns nothing when the pins are closer than NEAR_SKIP_M (the geometry is meaningless)', () => {
    // 30 m apart, top 2 m higher (~3.8°): without the guard the GC passes this at ~22:40 every night.
    const near = { ...direct(CAMERA, 128, 30), elevationM: CAMERA.elevationM + 2 };
    const args = { camera: CAMERA, landmarkTop: near, target: GALACTIC_CENTER, tolerance: defaultTolerance(GALACTIC_CENTER), darkOnly: false };
    expect(scanAlignment(args, new Date('2027-05-01T04:00:00Z'), new Date('2027-05-03T04:00:00Z'))).toEqual([]);
  });

  it('ignores times when the body is below the visible horizon of the camera', () => {
    // Sun at about −2.5° on the evening of 2027-05-02; the horizon dip at 3,275 m is about 1.7°.
    const sun: Target = { kind: 'sun' };
    let t = new Date('2027-05-02T10:00:00Z');
    while (horizontalAt(sun, CAMERA, t).altitudeDeg > -2.5) t = new Date(t.getTime() + 60_000);
    const top = landmarkAt(horizontalAt(sun, CAMERA, t).azimuthDeg, 10_000, -3);
    const args = { camera: CAMERA, landmarkTop: top, target: sun, tolerance: defaultTolerance(sun), darkOnly: false };
    expect(scanAlignment(args, new Date('2027-05-02T09:00:00Z'), new Date('2027-05-02T13:00:00Z'))).toEqual([]);
  });
});
