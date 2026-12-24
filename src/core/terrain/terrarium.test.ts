import { describe, expect, it } from 'vitest';
import { createElevationSampler, createTileGrid, decodeTerrarium, worldPixel, type TileImage } from './terrarium';

describe('decodeTerrarium', () => {
  it('decodes r*256 + g + b/256 - 32768', () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(143, 112, 128)).toBe(3952.5);
  });

  it('gives NaN outside -11,000 to 9,000 m (no such terrain on Earth: a corrupt tile)', () => {
    expect(decodeTerrarium(163, 40, 0)).toBe(9000);
    expect(decodeTerrarium(85, 8, 0)).toBe(-11000);
    expect(decodeTerrarium(163, 41, 0)).toBeNaN();
    expect(decodeTerrarium(0, 0, 0)).toBeNaN();
  });
});

describe('worldPixel', () => {
  it('maps (0, 0) to the centre of the z0 tile', () => {
    expect(worldPixel({ lat: 0, lon: 0 }, 0)).toEqual({ x: 128, y: 128 });
  });

  it('puts Hsinchu in z12 tile x=3423, y=1756 (checked by fetching the tile)', () => {
    const p = worldPixel({ lat: 24.8, lon: 120.89 }, 12);
    expect(Math.floor(p.x / 256)).toBe(3423);
    expect(Math.floor(p.y / 256)).toBe(1756);
  });
});

/** A 256x256 tile whose every pixel encodes the given elevation function of (px, py). */
function syntheticTile(elev: (px: number, py: number) => number): TileImage {
  const data = new Uint8Array(256 * 256 * 4);
  for (let py = 0; py < 256; py++)
    for (let px = 0; px < 256; px++) {
      const v = elev(px, py) + 32768;
      const i = (py * 256 + px) * 4;
      data[i] = Math.floor(v / 256);
      data[i + 1] = Math.floor(v) % 256;
      data[i + 2] = Math.round((v - Math.floor(v)) * 256);
      data[i + 3] = 255;
    }
  return { width: 256, height: 256, data };
}

/** Inverse of worldPixel at z0 so tests can address pixel centres exactly. */
function lonLatOfPixel(x: number, y: number, z: number) {
  const n = 256 * 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lat, lon };
}

describe('createElevationSampler', () => {
  it('interpolates bilinearly between pixel centres', async () => {
    // Elevation grows 10 m per pixel to the east: halfway between pixel centres 100 and 101 is 1005 m.
    const sampler = createElevationSampler(async () => syntheticTile((px) => px * 10), 0);
    const [e] = await sampler.sample([lonLatOfPixel(101, 50.5, 0)]);
    expect(e).toBeCloseTo(1005, 6);
  });

  it('clamps sea-floor (negative) values to 0', async () => {
    const sampler = createElevationSampler(async () => syntheticTile(() => -120), 0);
    expect(await sampler.sample([{ lat: 10, lon: 10 }])).toEqual([0]);
  });

  it('returns null for points whose tile failed to load, without losing other points', async () => {
    const sampler = createElevationSampler(async (_z, x) => {
      if (x === 0) throw new Error('network');
      return syntheticTile(() => 500);
    }, 1);
    const result = await sampler.sample([{ lat: 10, lon: -90 }, { lat: 10, lon: 90 }]);
    expect(result).toEqual([null, 500]);
  });

  it('returns null, not NaN, for a tile that holds fewer pixels than its size says', async () => {
    const sampler = createElevationSampler(async () => ({ width: 256, height: 256, data: new Uint8Array(4) }), 0);
    expect(await sampler.sample([{ lat: 10, lon: 10 }])).toEqual([null]);
  });

  it('loads each tile once and reuses it', async () => {
    let calls = 0;
    const sampler = createElevationSampler(async () => {
      calls++;
      return syntheticTile(() => 100);
    }, 0);
    await sampler.sample([{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }]);
    await sampler.sample([{ lat: 3, lon: 3 }]);
    expect(calls).toBe(1);
  });
});

describe('createTileGrid', () => {
  const slope = () => syntheticTile((px, py) => px * 10 + py);

  it('elevationAt matches createElevationSampler', async () => {
    const load = async () => slope();
    const grid = createTileGrid(load, 0);
    const sampler = createElevationSampler(load, 0);
    const pts = [[101, 50.5], [10.2, 200.7], [128, 128], [0.6, 0.6], [254.3, 3.3]].map(([x, y]) => lonLatOfPixel(x, y, 0));
    await grid.load(pts.flatMap((p) => grid.tilesAt(p)));
    const expected = await sampler.sample(pts);
    pts.forEach((p, i) => expect(grid.elevationAt(p)).toBeCloseTo(expected[i]!, 9));
  });

  it('treats a tile that is not 256 x 256 as missing', async () => {
    const big = { width: 512, height: 512, data: new Uint8Array(512 * 512 * 4).fill(128) };
    const grid = createTileGrid(async () => big, 0);
    const p = lonLatOfPixel(100.5, 100.5, 0);
    await grid.load(grid.tilesAt(p));
    expect(grid.elevationAt(p)).toBeNull();
    expect(await createElevationSampler(async () => big, 0).sample([p])).toEqual([null]);
  });

  it('a point near a tile edge needs two tiles', () => {
    const grid = createTileGrid(async () => slope(), 1);
    expect(grid.tilesAt(lonLatOfPixel(255.9, 100, 1)).sort()).toEqual(['0/0', '1/0']);
    expect(grid.tilesAt(lonLatOfPixel(100, 100, 1))).toEqual(['0/0']);
  });

  it('gives null for a tile that failed, was not loaded, or is too short to decode', async () => {
    const grid = createTileGrid(async (_z, x, y) => {
      if (x === 0) throw new Error('network');
      return y === 1 ? { width: 256, height: 256, data: new Uint8Array(4) } : slope();
    }, 1);
    const inFailed = lonLatOfPixel(100, 100, 1);
    const inGood = lonLatOfPixel(400.5, 100.5, 1); // centre of pixel (144, 100) in tile 1/0
    const inShort = lonLatOfPixel(400, 400, 1);
    expect(grid.elevationAt(inGood)).toBeNull();
    await grid.load(['0/0', '1/0', '1/1']);
    expect(grid.elevationAt(inFailed)).toBeNull();
    expect(grid.elevationAt(inGood)).toBeCloseTo(144 * 10 + 100, 6);
    expect(grid.elevationAt(inShort)).toBeNull();
  });

  it('loads each good tile once across calls, and retries a failed one on a later call', async () => {
    const calls: string[] = [];
    let fail = true;
    const grid = createTileGrid(async (_z, x, y) => {
      calls.push(`${x}/${y}`);
      if (x === 0 && fail) throw new Error('network');
      return slope();
    }, 1);
    await Promise.all([grid.load(['0/0', '1/0']), grid.load(['1/0'])]);
    await grid.load(['1/0']);
    expect(calls.filter((k) => k === '1/0')).toHaveLength(1);
    fail = false;
    await grid.load(['0/0']);
    expect(calls.filter((k) => k === '0/0')).toHaveLength(2);
    expect(grid.elevationAt(lonLatOfPixel(100, 100, 1))).not.toBeNull();
  });

  it('rejects with AbortError when aborted and stops starting further tiles', async () => {
    const ac = new AbortController();
    let calls = 0;
    const grid = createTileGrid(async () => {
      calls++;
      ac.abort();
      return slope();
    }, 2);
    const keys = Array.from({ length: 16 }, (_, i) => `${i % 4}/${Math.floor(i / 4)}`);
    await expect(grid.load(keys, { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toBeLessThan(16);
    await expect(grid.load(keys, { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
