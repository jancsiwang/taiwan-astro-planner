import { describe, expect, it } from 'vitest';
import { horizonDipDeg } from '../geo/sightline';
import type { Site } from '../types';
import type { Skyline } from '../view/skyline';
import { horizontalAt } from './body';
import { riseSet } from './riseSet';
import { terrainRiseSet, upperLimb } from './terrainRiseSet';

const SEA: Site = { lat: 23.5, lon: 121, elevationM: 0 };
const SUN = { kind: 'sun' } as const;
const MOON = { kind: 'moon' } as const;
/** 00:00 UTC+8 on 20261210. */
const DAY = new Date('2026-12-09T16:00:00Z');
const SEC = 1_000;

function wall(angleDeg: number, missing: (azDeg: number) => boolean = () => false, stepDeg = 1): Skyline {
  const n = Math.round(360 / stepDeg);
  const angle = new Float32Array(n).fill(angleDeg);
  const noData = new Uint8Array(n).map((_, i) => (missing(i * stepDeg) ? 1 : 0));
  return { azStepDeg: stepDeg, angleDeg: angle, distanceM: new Float32Array(n), noData, rayMaxAngle: () => ({ angleDeg: angleDeg, noData: false }) };
}

const horizon = (target: typeof SUN | typeof MOON, dir: 'rise' | 'set', site = SEA) => riseSet(target, site, dir, DAY, 1)!;

describe('terrainRiseSet', () => {
  it('finds sunrise behind a 5° wall to the second, at the body azimuth, later than the horizon time', () => {
    const h = horizon(SUN, 'rise');
    const r = terrainRiseSet(SUN, SEA, wall(5), 'rise', h);
    if (r.kind !== 'found') throw new Error(r.kind);
    expect(Math.abs(upperLimb(SUN, SEA, r.time).altitudeDeg - 5)).toBeLessThan(0.02);
    expect(upperLimb(SUN, SEA, new Date(r.time.getTime() - SEC)).altitudeDeg).toBeLessThan(5);
    expect(r.azimuthDeg).toBeCloseTo(horizontalAt(SUN, SEA, r.time).azimuthDeg, 6);
    expect(r.differenceMin).toBeGreaterThan(0);
    // Measured against the open-horizon time in the same model, not astronomy-engine's horizon time.
    const open = terrainRiseSet(SUN, SEA, wall(0), 'rise', h);
    if (open.kind !== 'found') throw new Error(open.kind);
    expect(r.differenceMin * 60).toBeCloseTo((r.time.getTime() - open.time.getTime()) / SEC, 0);
  });

  it('finds sunset behind a 5° wall, earlier than the horizon time', () => {
    const h = horizon(SUN, 'set');
    const r = terrainRiseSet(SUN, SEA, wall(5), 'set', h);
    if (r.kind !== 'found') throw new Error(r.kind);
    expect(Math.abs(upperLimb(SUN, SEA, r.time).altitudeDeg - 5)).toBeLessThan(0.02);
    expect(upperLimb(SUN, SEA, new Date(r.time.getTime() + SEC)).altitudeDeg).toBeLessThan(5);
    expect(r.differenceMin).toBeGreaterThan(0);
    const open = terrainRiseSet(SUN, SEA, wall(0), 'set', h);
    if (open.kind !== 'found') throw new Error(open.kind);
    expect(r.differenceMin * 60).toBeCloseTo((open.time.getTime() - r.time.getTime()) / SEC, 0);
  });

  it('agrees with astronomy-engine within 2 min over a bare sea horizon, at sea level and at 3,000 m', () => {
    for (const site of [SEA, { ...SEA, elevationM: 3_000 }]) {
      for (const dir of ['rise', 'set'] as const) {
        const h = horizon(SUN, dir, site);
        const r = terrainRiseSet(SUN, site, wall(-horizonDipDeg(site.elevationM)), dir, h);
        if (r.kind !== 'found') throw new Error(r.kind);
        expect(Math.abs(r.time.getTime() - h.getTime())).toBeLessThan(120 * SEC);
      }
    }
  });

  it('reports no difference over a bare sea horizon from a high camera (dip models differ by about 1 min there)', () => {
    const high = { ...SEA, elevationM: 3_090 };
    for (const dir of ['rise', 'set'] as const) {
      const r = terrainRiseSet(SUN, high, wall(-horizonDipDeg(high.elevationM)), dir, horizon(SUN, dir, high));
      if (r.kind !== 'found') throw new Error(r.kind);
      expect(Math.abs(r.differenceMin)).toBeLessThan(2 / 60);
    }
  });

  it('cannot judge when no terrain loaded at all', () => {
    const r = terrainRiseSet(SUN, SEA, wall(-90, () => true), 'rise', horizon(SUN, 'rise'));
    expect(r.kind).toBe('noData');
  });

  it('reports never when the wall is higher than the body gets', () => {
    expect(terrainRiseSet(SUN, SEA, wall(89), 'rise', horizon(SUN, 'rise')).kind).toBe('never');
    expect(terrainRiseSet(SUN, SEA, wall(89), 'set', horizon(SUN, 'set')).kind).toBe('never');
  });

  it('reports missing terrain only once the limb clears the terrain that did load', () => {
    const h = horizon(SUN, 'rise');
    const az = horizontalAt(SUN, SEA, h).azimuthDeg;
    const r = terrainRiseSet(SUN, SEA, wall(5, (a) => Math.abs(a - az) < 15), 'rise', h);
    if (r.kind !== 'noData') throw new Error(r.kind);
    expect(upperLimb(SUN, SEA, r.time).altitudeDeg).toBeGreaterThanOrEqual(5);
    expect(upperLimb(SUN, SEA, new Date(r.time.getTime() - 60 * SEC)).altitudeDeg).toBeLessThan(5);
    expect(Math.abs(r.azimuthDeg - az)).toBeLessThan(15);
  });

  it('cannot judge when the limb, refined to the second, is at an azimuth with no terrain, though the minute after has terrain', () => {
    const h = horizon(SUN, 'rise');
    const STEP = 0.01;
    const full = terrainRiseSet(SUN, SEA, wall(5, () => false, STEP), 'rise', h);
    if (full.kind !== 'found') throw new Error(full.kind);
    // The 1-min sample that first clears the wall (the scan starts 30 min before the horizon time).
    const from = h.getTime() - 30 * 60 * SEC;
    const sample = from + Math.ceil((full.time.getTime() - from) / (60 * SEC)) * 60 * SEC;
    const azSample = upperLimb(SUN, SEA, new Date(sample)).azimuthDeg;
    // Terrain is missing just short of the sample's azimuth, which covers the crossing (the Sun moves about 0.1°/min in azimuth).
    const cut = azSample - 2 * STEP;
    expect(full.azimuthDeg).toBeLessThan(cut - 2 * STEP);
    const r = terrainRiseSet(SUN, SEA, wall(5, (az) => az < cut, STEP), 'rise', h);
    if (r.kind !== 'noData') throw new Error(r.kind);
    expect(Math.abs(r.time.getTime() - full.time.getTime())).toBeLessThanOrEqual(SEC);
    expect(r.azimuthDeg).toBeLessThan(cut);
  });

  it('finds moonrise and moonset behind a 5° wall', () => {
    for (const dir of ['rise', 'set'] as const) {
      const h = horizon(MOON, dir);
      const r = terrainRiseSet(MOON, SEA, wall(5), dir, h);
      if (r.kind !== 'found') throw new Error(r.kind);
      expect(Math.abs(upperLimb(MOON, SEA, r.time).altitudeDeg - 5)).toBeLessThan(0.02);
      expect(r.differenceMin).toBeGreaterThan(0);
    }
  });
});

describe('upperLimb', () => {
  it('is the refracted centre raised by the topocentric semi-diameter (Sun about 0.27°, Moon 0.25° to 0.28°)', () => {
    const t = new Date('2026-12-10T04:00:00Z');
    for (const [target, lo, hi] of [
      [SUN, 0.268, 0.273],
      [MOON, 0.24, 0.285],
    ] as const) {
      const d = upperLimb(target, SEA, t).altitudeDeg - horizontalAt(target, SEA, t).altitudeDeg;
      expect(d).toBeGreaterThan(lo);
      expect(d).toBeLessThan(hi);
    }
  });
});
