import { describe, expect, it } from 'vitest';
import { fieldOfViewDeg, frameEdgeAzimuths, projectDir, unprojectDir, type Lens } from './lens';

const R = Math.PI / 180;

describe('fieldOfViewDeg', () => {
  it('full-frame 24 mm landscape is 73.74° × 53.13° (2·atan(18/24), 2·atan(12/24))', () => {
    const f = fieldOfViewDeg({ focalMm: 24, crop: 1, orientation: 'landscape' });
    expect(f.horizontalDeg).toBeCloseTo(73.74, 2);
    expect(f.verticalDeg).toBeCloseTo(53.13, 2);
  });

  it('portrait swaps the two angles', () => {
    const f = fieldOfViewDeg({ focalMm: 24, crop: 1, orientation: 'portrait' });
    expect(f.horizontalDeg).toBeCloseTo(53.13, 2);
    expect(f.verticalDeg).toBeCloseTo(73.74, 2);
  });

  it('a 1.5 crop at 24 mm gives 2·atan(12/24) = 53.13° across', () => {
    expect(fieldOfViewDeg({ focalMm: 24, crop: 1.5, orientation: 'landscape' }).horizontalDeg).toBeCloseTo(53.13, 2);
  });
});

describe('projectDir / unprojectDir', () => {
  it('the view direction projects to the centre', () => {
    const v = { azimuthDeg: 127.5, altitudeDeg: 4 };
    const p = projectDir(v, v)!;
    expect(p.x).toBeCloseTo(0, 12);
    expect(p.y).toBeCloseTo(0, 12);
  });

  it('a point on the horizon at az0 + h/2 lands on the right edge of the frame', () => {
    const h = fieldOfViewDeg({ focalMm: 24, crop: 1, orientation: 'landscape' }).horizontalDeg;
    const p = projectDir({ azimuthDeg: 100, altitudeDeg: 0 }, { azimuthDeg: 100 + h / 2, altitudeDeg: 0 })!;
    expect(p.x).toBeCloseTo(Math.tan((h / 2) * R), 9);
    expect(p.y).toBeCloseTo(0, 9);
  });

  it('a point 10° above the centre at the same azimuth has y = tan 10°', () => {
    const p = projectDir({ azimuthDeg: 200, altitudeDeg: 0 }, { azimuthDeg: 200, altitudeDeg: 10 })!;
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(Math.tan(10 * R), 9);
  });

  it('a point behind the camera projects to null', () => {
    expect(projectDir({ azimuthDeg: 30, altitudeDeg: 0 }, { azimuthDeg: 210, altitudeDeg: 0 })).toBeNull();
  });

  it('unproject inverts project, also across azimuth 0', () => {
    const views = [
      { azimuthDeg: 127.5, altitudeDeg: -30 },
      { azimuthDeg: 0, altitudeDeg: 0 },
      { azimuthDeg: 355, altitudeDeg: 60 },
    ];
    for (const v of views)
      for (const dAz of [-40, -10, 0, 15, 40])
        for (const dAlt of [-30, 0, 30]) {
          const t = { azimuthDeg: (((v.azimuthDeg + dAz) % 360) + 360) % 360, altitudeDeg: Math.max(-89, Math.min(89, v.altitudeDeg + dAlt)) };
          const p = projectDir(v, t);
          if (!p) continue;
          const back = unprojectDir(v, p.x, p.y);
          expect(back.altitudeDeg).toBeCloseTo(t.altitudeDeg, 9);
          expect(Math.abs((((back.azimuthDeg - t.azimuthDeg + 540) % 360) - 180))).toBeLessThan(1e-9);
          expect(back.azimuthDeg).toBeGreaterThanOrEqual(0);
          expect(back.azimuthDeg).toBeLessThan(360);
        }
    // Across north: view at 355°, target at 10°.
    const p = projectDir({ azimuthDeg: 355, altitudeDeg: 0 }, { azimuthDeg: 10, altitudeDeg: 0 })!;
    expect(p.x).toBeCloseTo(Math.tan(15 * R), 9);
  });
});

describe('frameEdgeAzimuths', () => {
  const ff24: Lens = { focalMm: 24, crop: 1, orientation: 'landscape' };
  const halfTan = 36 / (2 * 24); // tan of half the horizontal field of view

  it('gives ±half the horizontal field of view for a level camera', () => {
    const [l, r] = frameEdgeAzimuths({ azimuthDeg: 100, altitudeDeg: 0 }, ff24);
    expect(r).toBeCloseTo(100 + 36.8699, 3);
    expect(l).toBeCloseTo(100 - 36.8699, 3);
  });

  it('measures the edges on the horizon row when the camera is tilted (narrower than at the frame centre)', () => {
    // At the horizon a frame edge sits at atan(tan(h/2) * cos(alt0)) from the centre azimuth.
    const half = (Math.atan(halfTan * Math.cos((19.9 * Math.PI) / 180)) * 180) / Math.PI;
    const [l, r] = frameEdgeAzimuths({ azimuthDeg: 0, altitudeDeg: 19.9 }, ff24);
    expect(half).toBeCloseTo(35.2, 1);
    expect(r).toBeCloseTo(half, 6);
    expect(l).toBeCloseTo(360 - half, 6);
  });

  it('uses the frame row nearest the horizon when the horizon is outside the frame', () => {
    const portrait: Lens = { ...ff24, orientation: 'portrait' };
    const view = { azimuthDeg: 0, altitudeDeg: 60 };
    const ty = 36 / (2 * 24); // tan of half the vertical field of view in portrait
    const [, r] = frameEdgeAzimuths(view, portrait);
    expect(r).toBeCloseTo(unprojectDir(view, 24 / (2 * 24), -ty).azimuthDeg, 9);
  });
});
