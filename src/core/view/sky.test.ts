import { describe, expect, it } from 'vitest';
import { GALACTIC_CENTER } from '../astro/body';
import type { Landmark } from '../../data/landmarkTypes';
import type { Skyline } from './skyline';
import { landmarksInView, landmarkTopM, nightTrack, occlusion, siteInView } from './sky';

/** 昆陽停車場, at a round height. */
const KUNYANG = { lat: 24.1222, lon: 121.27264, elevationM: 3000 };
const lm = (over: Partial<Landmark>): Landmark => ({
  id: 'x',
  name: 'x',
  type: 'peak',
  lat: 24.08646,
  lon: 121.32326,
  elevationM: 3560,
  towerHeightM: null,
  lightHeightM: null,
  note: '',
  sources: [],
  confidence: 'high',
  ...over,
} as Landmark);
// 奇萊主山 (landmark database): 4.90430° from 昆陽停車場.
const QILAI = lm({ id: 'qilai', name: '奇萊主山' });
const open = () => ({ angleDeg: -1, noData: false });

describe('nightTrack', () => {
  it('has 144 points every 10 min from noon (UTC+8), 24 of them on the hour', () => {
    const t = nightTrack(GALACTIC_CENTER, KUNYANG, '2027-05-02');
    expect(t).toHaveLength(144);
    expect(t[0].time.toISOString()).toBe('2027-05-02T04:00:00.000Z');
    expect(t[143].time.toISOString()).toBe('2027-05-03T03:50:00.000Z');
    expect(t.filter((p) => p.hour)).toHaveLength(24);
    expect(t[6].hour).toBe(true);
    expect(t[7].hour).toBe(false);
  });
});

describe('occlusion', () => {
  const sky: Skyline = {
    azStepDeg: 90,
    angleDeg: new Float32Array([2, 2, 2, 2]),
    distanceM: new Float32Array(4),
    noData: new Uint8Array([0, 0, 1, 0]),
    rayMaxAngle: open,
  };

  it('is clear above the skyline, hidden below it, unknown over missing terrain', () => {
    expect(occlusion({ azimuthDeg: 45, altitudeDeg: 3 }, sky)).toBe('clear');
    expect(occlusion({ azimuthDeg: 45, altitudeDeg: 1 }, sky)).toBe('hidden');
    expect(occlusion({ azimuthDeg: 200, altitudeDeg: 30 }, sky)).toBe('unknown');
  });

  it('is hidden over missing terrain when the terrain that did load is already higher', () => {
    // angleDeg of a ray with missing tiles is the highest loaded sample: a lower bound on the true skyline.
    expect(occlusion({ azimuthDeg: 200, altitudeDeg: 1 }, sky)).toBe('hidden');
  });
});

describe('landmarkTopM', () => {
  it('uses elevationM for peaks and spots and the light height for lighthouses', () => {
    expect(landmarkTopM(QILAI)).toBe(3560);
    expect(landmarkTopM(lm({ type: 'lighthouse', elevationM: null, lightHeightM: 57.4, towerHeightM: 11 }))).toBe(57.4);
    expect(landmarkTopM(lm({ type: 'spot', elevationM: null }))).toBeNull();
  });
});

describe('landmarksInView', () => {
  it('昆陽 sees the top of 奇萊主山 at 4.90430°', () => {
    const [v] = landmarksInView(KUNYANG, [QILAI], open);
    expect(v.landmark.id).toBe('qilai');
    expect(v.elevationDeg).toBeCloseTo(4.90430, 4);
    expect(v.azimuthDeg).toBeCloseTo(127.6, 1);
    expect(v.status).toBe('clear');
  });

  it('a landmark behind a higher ridge is hidden; the slope right in front of the summit does not hide it', () => {
    const ridgeAt3km = (_az: number, upTo: number) => ({ angleDeg: upTo >= 3_000 ? 6 : -1, noData: false });
    expect(landmarksInView(KUNYANG, [QILAI], ridgeAt3km)[0].status).toBe('hidden');
    // Terrain within 200 m of the summit (d ≈ 6 493 m) rises to 10°; it is the mountain itself.
    const ownSlope = (_az: number, upTo: number) => ({ angleDeg: upTo > 6_400 ? 10 : -1, noData: false });
    expect(landmarksInView(KUNYANG, [QILAI], ownSlope)[0].status).toBe('clear');
  });

  it('is unknown when the ray to it has missing terrain', () => {
    expect(landmarksInView(KUNYANG, [QILAI], () => ({ angleDeg: -1, noData: true }))[0].status).toBe('unknown');
  });

  it('skips landmarks without a height, within 60 m, or beyond 200 km', () => {
    const list = [
      lm({ id: 'noHeight', type: 'spot', elevationM: null }),
      lm({ id: 'here', lat: KUNYANG.lat, lon: KUNYANG.lon + 0.0001 }),
      lm({ id: 'far', lat: 22.0, lon: 120.8 }),
      QILAI,
    ];
    expect(landmarksInView(KUNYANG, list, open).map((v) => v.landmark.id)).toEqual(['qilai']);
  });
});

describe('siteInView', () => {
  it('works for any top position (a map-clicked landmark) the same way', () => {
    const v = siteInView(KUNYANG, { lat: 24.08646, lon: 121.32326, elevationM: 3560 }, open)!;
    expect(v.elevationDeg).toBeCloseTo(4.90430, 4);
    expect(v.status).toBe('clear');
    expect(siteInView(KUNYANG, { ...KUNYANG, elevationM: 3100 }, open)).toBeNull();
  });
});
