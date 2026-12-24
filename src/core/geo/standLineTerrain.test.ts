// End to end: terrain tiles -> elevation sampler -> stand line classification, covering the
// 無地形資料 (noData) state when one tile is missing or unreadable.
import { describe, expect, it } from 'vitest';
import { GALACTIC_CENTER } from '../astro/body';
import { culmination } from '../astro/riseSet';
import { createElevationSampler, TERRAIN_SAMPLE_ZOOM, worldPixel, type TileImage } from '../terrain/terrarium';
import { classifyStandLine, defaultTolerance, standLinePoints } from './standLine';

const L = { lat: 24.0, lon: 121.0 };
const landmarkTop = { ...L, elevationM: 3000 };
const time = culmination(GALACTIC_CENTER, { ...L, elevationM: 1000 }, new Date('2027-05-01T04:00:00Z')).time;
// The galactic centre culminates due south, so the stand line runs north from the summit.
const points = standLinePoints(L, 180, 10_000, 100);

/** A 256x256 Terrarium tile with the same elevation everywhere. */
function flatTile(elevationM: number): TileImage {
  const v = elevationM + 32768;
  const data = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.floor(v / 256);
    data[i + 1] = v % 256;
    data[i + 3] = 255;
  }
  return { width: 256, height: 256, data };
}

// The z13 tile (about 4.5 km tall here) holding the stand point 5 km from the summit.
const at5km = worldPixel(points.find((p) => p.distanceM === 5000)!.point, TERRAIN_SAMPLE_ZOOM);
const badTile = { x: Math.floor(at5km.x / 256), y: Math.floor(at5km.y / 256) };

describe.each([
  ['fails to load', () => Promise.reject(new Error('network'))],
  ['is unreadable (too few pixels, decodes to NaN)', () => Promise.resolve({ width: 256, height: 256, data: new Uint8Array(4) })],
] as [string, () => Promise<TileImage>][])('stand line over sampled terrain when one tile %s', (_name, loadBad) => {
  it('gives noData from the first missing sample outward and never reports a missing stretch as visible', async () => {
    const sampler = createElevationSampler((_z, x, y) => (x === badTile.x && y === badTile.y ? loadBad() : Promise.resolve(flatTile(1000))));
    const ground = await sampler.sample(points.map((p) => p.point));
    const s = classifyStandLine({ landmarkTop, points, ground, target: GALACTIC_CENTER, time, tolerance: defaultTolerance(GALACTIC_CENTER) });

    const firstGap = s.findIndex((x) => x.groundM === null);
    expect(firstGap).toBeGreaterThan(0);
    expect(s.find((x) => x.distanceM === 5000)!.status).toBe('noData');
    s.forEach((x, i) => {
      expect(x.groundM === null || Number.isFinite(x.groundM)).toBe(true);
      // Nearer than the gap: flat 1000 m ground under a 3000 m summit is always in sight.
      if (i < firstGap) expect(['match', 'visible']).toContain(x.status);
      // At or beyond it: the point's own ground or its sight line crosses missing terrain.
      else expect(x.status).toBe('noData');
    });
  });
});
