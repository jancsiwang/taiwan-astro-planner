import { describe, expect, it } from 'vitest';
import { direct, inverse } from '../geo/geodesy';
import type { Site } from '../types';
import type { Aircraft } from './adsb';
import { aircraftView, extrapolate, frameStatus, type Frame } from './geometry';

const CAMERA: Site = { lat: 24, lon: 121, elevationM: 0 };

function plane(pos: { lat: number; lon: number }, over: Partial<Aircraft> = {}): Aircraft {
  return { hex: 'abc123', callsign: 'TEST1', pos, altitudeM: 10_000, altitudeKind: 'geometric', trackDeg: 270, groundSpeedMs: 250, ...over };
}

const EAST_100KM = direct(CAMERA, 90, 100_000);
const NORTH_100KM = direct(CAMERA, 0, 100_000);

describe('aircraftView', () => {
  // α = atan2(hA − hC − d²/(2R′), d), R′ = 6,371,000 / (1 − 0.13) = 7,322,988.5 m
  // → atan2(10,000 − 100,000² / 14,645,977, 100,000) = 5.32301°.
  it('gives distance, azimuth and apparent elevation with curvature and refraction', () => {
    const v = aircraftView(CAMERA, plane(EAST_100KM))!;
    expect(Math.abs(v.distanceM - 100_000)).toBeLessThanOrEqual(1);
    expect(v.azimuthDeg).toBeCloseTo(90, 6);
    expect(Math.abs(v.elevationDeg - 5.32301)).toBeLessThanOrEqual(0.001);
  });

  it('has no view for aircraft on the ground or without altitude', () => {
    expect(aircraftView(CAMERA, plane(EAST_100KM, { altitudeM: null, altitudeKind: 'ground' }))).toBeNull();
    expect(aircraftView(CAMERA, plane(EAST_100KM, { altitudeM: null, altitudeKind: 'unknown' }))).toBeNull();
  });
});

describe('extrapolate', () => {
  it('moves along the track at ground speed', () => {
    const p = extrapolate(plane(EAST_100KM, { trackDeg: 270, groundSpeedMs: 250 }), 200)!;
    expect(Math.abs(inverse(CAMERA, p).distanceM - 50_000)).toBeLessThanOrEqual(50);
  });

  it('cannot extrapolate without track or speed', () => {
    expect(extrapolate(plane(EAST_100KM, { trackDeg: null }), 60)).toBeNull();
    expect(extrapolate(plane(EAST_100KM, { groundSpeedMs: null }), 60)).toBeNull();
  });
});

describe('frameStatus', () => {
  const frame = (azimuthDeg: number): Frame => ({ azimuthDeg, halfWidthDeg: 30, maxElevationDeg: 45 });

  it('is in frame when inside the azimuth and elevation limits now', () => {
    expect(frameStatus(CAMERA, plane(EAST_100KM), frame(90))).toEqual({ kind: 'inFrame' });
  });

  it('is out of frame above the elevation limit', () => {
    const near = direct(CAMERA, 90, 5_000); // 10 km up, 5 km away: about 63°
    expect(frameStatus(CAMERA, plane(near), frame(90))).toEqual({ kind: 'out' });
  });

  // From 100 km north heading 135° at 250 m/s, the bearing reaches 30° (the frame's edge) after about 207 s.
  it('flags an aircraft that will enter within 5 min, to the 10 s step', () => {
    const s = frameStatus(CAMERA, plane(NORTH_100KM, { trackDeg: 135 }), frame(60));
    expect(s.kind).toBe('entering');
    if (s.kind !== 'entering') return;
    expect(s.inS % 10).toBe(0);
    expect(s.inS).toBeGreaterThanOrEqual(190);
    expect(s.inS).toBeLessThanOrEqual(230);
  });

  it('is out when heading away, on the ground, or without a track', () => {
    expect(frameStatus(CAMERA, plane(NORTH_100KM, { trackDeg: 315 }), frame(60))).toEqual({ kind: 'out' });
    expect(frameStatus(CAMERA, plane(EAST_100KM, { altitudeM: null, altitudeKind: 'ground' }), frame(90))).toEqual({ kind: 'out' });
    expect(frameStatus(CAMERA, plane(NORTH_100KM, { trackDeg: null }), frame(60))).toEqual({ kind: 'out' });
  });
});
