import { describe, expect, it } from 'vitest';
import { direct, inverse } from '../geo/geodesy';
import { apparentElevationDeg } from '../geo/sightline';
import { createTileGrid, type TileGrid, type TileImage } from '../terrain/terrarium';
import type { LatLon } from '../types';
import { computeSkyline, skylineAt, type Band, type Skyline } from './skyline';

const R2D = 180 / Math.PI;

/** Tile loader that encodes elev(lat, lon) at every pixel centre, for any zoom. */
function terrainLoader(elev: (p: LatLon) => number, failing?: (z: number, x: number, y: number) => boolean) {
  return async (z: number, tx: number, ty: number): Promise<TileImage> => {
    if (failing?.(z, tx, ty)) throw new Error('network');
    const n = 256 * 2 ** z;
    const data = new Uint8Array(256 * 256 * 4);
    for (let py = 0; py < 256; py++) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty * 256 + py + 0.5)) / n))) * R2D;
      for (let px = 0; px < 256; px++) {
        const lon = ((tx * 256 + px + 0.5) / n) * 360 - 180;
        const v = elev({ lat, lon }) + 32768;
        const i = (py * 256 + px) * 4;
        data[i] = Math.floor(v / 256);
        data[i + 1] = Math.floor(v) % 256;
        data[i + 2] = Math.round((v - Math.floor(v)) * 256);
        data[i + 3] = 255;
      }
    }
    return { width: 256, height: 256, data };
  };
}

// Short bands and 1° rays keep the synthetic tiles few.
const BANDS: Band[] = [
  { zoom: 13, fromM: 60, toM: 6_000, stepM: 50 },
  { zoom: 11, fromM: 6_000, toM: 20_000, stepM: 150 },
];
const grids = (load: ReturnType<typeof terrainLoader>) => new Map<number, TileGrid>(BANDS.map((b) => [b.zoom, createTileGrid(load, b.zoom)]));

const CAMERA = { lat: 24.0, lon: 121.0, elevationM: 1000 };
// Flat-topped cone: 3000 m plateau (radius 100 m) 5 km east of the camera on a flat 1000 m plain.
const SUMMIT = direct(CAMERA, 90, 5_000);
const coneTerrain = (p: LatLon) => {
  const r = inverse(SUMMIT, p).distanceM;
  return 1000 + 2000 * Math.min(1, Math.max(0, (1500 - r) / 1400));
};

describe('computeSkyline', () => {
  it('flat sea-level ground seen from 1000 m: every azimuth tops out at the farthest sample', async () => {
    const load = terrainLoader(() => 0);
    const s = await computeSkyline({ camera: CAMERA, grids: grids(load), bands: BANDS, azStepDeg: 1 });
    // The last sample is 6000 + 150·93 = 19 950 m (the next, 20 100 m, is past the band).
    const expected = apparentElevationDeg(0, 1000, 19_950);
    expect(s.angleDeg).toHaveLength(360);
    for (let i = 0; i < 360; i++) {
      expect(s.angleDeg[i]).toBeCloseTo(expected, 2);
      expect(s.noData[i]).toBe(0);
    }
  });

  it('a cone summit 5 km east is the skyline at 90° and not at 270°', async () => {
    const s = await computeSkyline({ camera: CAMERA, grids: grids(terrainLoader(coneTerrain)), bands: BANDS, azStepDeg: 1 });
    // The plateau's near edge (4900 m) and its centre (5000 m) bound the highest angle.
    expect(s.angleDeg[90]).toBeGreaterThan(apparentElevationDeg(3000, 1000, 5_000) - 0.05);
    expect(s.angleDeg[90]).toBeLessThan(apparentElevationDeg(3000, 1000, 4_900) + 0.05);
    expect(s.distanceM[90]).toBeGreaterThanOrEqual(4_850);
    expect(s.distanceM[90]).toBeLessThanOrEqual(5_000);
    // Flat plain at the camera's height: the nearest sample (60 m) is the highest.
    expect(s.angleDeg[270]).toBeCloseTo(apparentElevationDeg(1000, 1000, 60), 2);
  });

  it('a failed tile makes only the azimuths through it noData', async () => {
    const summitTile = createTileGrid(async () => ({ width: 1, height: 1, data: new Uint8Array(4) }), 13).tilesAt(SUMMIT)[0];
    const load = terrainLoader(coneTerrain, (z, x, y) => z === 13 && `${x}/${y}` === summitTile);
    const s = await computeSkyline({ camera: CAMERA, grids: grids(load), bands: BANDS, azStepDeg: 1 });
    expect(s.noData[90]).toBe(1);
    expect(s.noData[270]).toBe(0);
  });

  it('rayMaxAngle stops at the given distance', async () => {
    const s = await computeSkyline({ camera: CAMERA, grids: grids(terrainLoader(coneTerrain)), bands: BANDS, azStepDeg: 1 });
    const before = s.rayMaxAngle(90, 4_000);
    expect(before.noData).toBe(false);
    expect(before.angleDeg).toBeLessThan(apparentElevationDeg(3000, 1000, 5_000) - 5);
    expect(before.angleDeg).toBeGreaterThan(5);
  });

  it('reports tile and ray progress and can be aborted', async () => {
    const phases = new Set<string>();
    await computeSkyline({ camera: CAMERA, grids: grids(terrainLoader(() => 0)), bands: BANDS, azStepDeg: 1, onProgress: (p) => phases.add(p.phase) });
    expect([...phases]).toEqual(['tiles', 'rays']);

    const ac = new AbortController();
    const run = computeSkyline({
      camera: CAMERA,
      grids: grids(terrainLoader(() => 0)),
      bands: BANDS,
      azStepDeg: 1,
      signal: ac.signal,
      onProgress: (p) => p.phase === 'rays' && ac.abort(),
    });
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects a camera elevation that is not a number', async () => {
    await expect(computeSkyline({ camera: { ...CAMERA, elevationM: NaN }, grids: grids(terrainLoader(() => 0)), bands: BANDS })).rejects.toThrow();
  });
});

describe('skylineAt', () => {
  const s: Skyline = {
    azStepDeg: 90,
    angleDeg: new Float32Array([0, 10, 20, 30]),
    distanceM: new Float32Array(4),
    noData: new Uint8Array([0, 0, 0, 1]),
    rayMaxAngle: () => ({ angleDeg: 0, noData: false }),
  };

  it('interpolates between neighbouring rays and wraps across 360°', () => {
    expect(skylineAt(s, 45)).toEqual({ angleDeg: 5, noData: false });
    expect(skylineAt(s, 315).angleDeg).toBeCloseTo(15, 9);
    expect(skylineAt(s, 405).angleDeg).toBeCloseTo(5, 9);
  });

  it('is noData when either neighbouring ray is', () => {
    expect(skylineAt(s, 315).noData).toBe(true);
    expect(skylineAt(s, 225).noData).toBe(true);
    expect(skylineAt(s, 135).noData).toBe(false);
  });
});
