// Terrain skyline around the camera: for each azimuth, the highest apparent elevation of the
// terrain along a ray, with Earth curvature and terrestrial refraction. Tiles are found and
// loaded first, then rays are sampled synchronously in chunks that yield to the browser.
import { direct } from '../geo/geodesy';
import { apparentElevationDeg, NEAR_SKIP_M } from '../geo/sightline';
import { worldPixel, type TileGrid } from '../terrain/terrarium';
import type { LatLon, Site } from '../types';

export interface Band {
  zoom: number;
  fromM: number;
  toM: number;
  stepM: number;
}

/** z13 (~17 m/px) to 10 km, z11 (~70 m/px) to 40 km, z9 (~280 m/px) to 200 km. */
export const SKYLINE_BANDS: Band[] = [
  { zoom: 13, fromM: NEAR_SKIP_M, toM: 10_000, stepM: 50 },
  { zoom: 11, fromM: 10_000, toM: 40_000, stepM: 150 },
  { zoom: 9, fromM: 40_000, toM: 200_000, stepM: 500 },
];
export const SKYLINE_AZ_STEP_DEG = 0.1;

/** Ray points come from the geodesic at knots this far apart, m, and linear interpolation between them. */
const KNOT_M = 2_000;
const RAYS_PER_CHUNK = 100;

export interface Skyline {
  azStepDeg: number;
  /** Highest apparent terrain elevation along azimuth i·azStepDeg, deg. */
  angleDeg: Float32Array;
  /** Distance of that highest point, m. */
  distanceM: Float32Array;
  /** 1 where any sample along the ray had no terrain data. */
  noData: Uint8Array;
  /** Highest apparent elevation along any azimuth up to upToM, from the loaded tiles. */
  rayMaxAngle(azDeg: number, upToM: number): { angleDeg: number; noData: boolean };
}

export type SkylineProgress = { phase: 'tiles' | 'rays'; done: number; total: number };

const abortError = () => new DOMException('Skyline computation aborted', 'AbortError');
const nextMacrotask = () => new Promise<void>((r) => setTimeout(r, 0));

export async function computeSkyline(args: {
  camera: Site;
  grids: Map<number, TileGrid>;
  bands?: Band[];
  azStepDeg?: number;
  signal?: AbortSignal;
  onProgress?: (p: SkylineProgress) => void;
}): Promise<Skyline> {
  const { camera, grids, bands = SKYLINE_BANDS, azStepDeg = SKYLINE_AZ_STEP_DEG, signal, onProgress } = args;
  if (!Number.isFinite(camera.elevationM) || !Number.isFinite(camera.lat) || !Number.isFinite(camera.lon)) {
    throw new Error('camera position or elevation is not a number');
  }
  const check = () => {
    if (signal?.aborted) throw abortError();
  };
  check();

  const samples: { d: number; grid: TileGrid }[] = [];
  for (const b of bands) {
    const grid = grids.get(b.zoom);
    if (!grid) throw new Error(`no tile grid for zoom ${b.zoom}`);
    for (let d = Math.max(b.fromM, NEAR_SKIP_M); d <= b.toM; d += b.stepM) samples.push({ d, grid });
  }
  const maxM = samples.length ? samples[samples.length - 1].d : 0;

  /** Calls visit for every sample of the ray up to upToM, with its geodesic position. */
  const walk = (azDeg: number, upToM: number, visit: (p: LatLon, s: { d: number; grid: TileGrid }) => void) => {
    const knots: LatLon[] = [];
    for (let k = 0; k * KNOT_M < upToM + KNOT_M; k++) knots.push(direct(camera, azDeg, k * KNOT_M));
    for (const s of samples) {
      if (s.d > upToM) break;
      const f = s.d / KNOT_M;
      const k = Math.min(Math.floor(f), knots.length - 2);
      const t = f - k;
      const a = knots[k], b = knots[k + 1];
      visit({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }, s);
    }
  };

  const n = Math.round(360 / azStepDeg);

  // Pass 1: the tiles the samples read. tilesAt is only asked when the sample's pixel block changes tile.
  const keys = new Map<TileGrid, Set<string>>();
  for (const g of grids.values()) keys.set(g, new Set());
  for (let i = 0; i < n; i++) {
    let lastGrid: TileGrid | null = null;
    let lastTx = NaN, lastTy = NaN;
    walk(i * azStepDeg, maxM, (p, s) => {
      const { x, y } = worldPixel(p, s.grid.zoom);
      const x0 = Math.floor(x - 0.5), y0 = Math.floor(y - 0.5);
      const tx = x0 >> 8, ty = y0 >> 8; // 256-px tiles
      // Skip only when the whole bilinear block is in one tile and it is the tile just recorded.
      if (tx === (x0 + 1) >> 8 && ty === (y0 + 1) >> 8) {
        if (s.grid === lastGrid && tx === lastTx && ty === lastTy) return;
        lastGrid = s.grid;
        lastTx = tx;
        lastTy = ty;
      }
      for (const k of s.grid.tilesAt(p)) keys.get(s.grid)!.add(k);
    });
    if (i % RAYS_PER_CHUNK === RAYS_PER_CHUNK - 1) {
      await nextMacrotask();
      check();
    }
  }

  // Pass 2: load them.
  const total = [...keys.values()].reduce((a, s) => a + s.size, 0);
  let loaded = 0;
  onProgress?.({ phase: 'tiles', done: 0, total });
  for (const [grid, set] of keys) {
    await grid.load(set, { signal, onTile: () => onProgress?.({ phase: 'tiles', done: ++loaded, total }) });
  }
  check();

  const rayMaxAngle = (azDeg: number, upToM: number) => {
    let max = -90;
    let noData = false;
    walk(azDeg, upToM, (p, s) => {
      const e = s.grid.elevationAt(p);
      if (e === null) noData = true;
      else max = Math.max(max, apparentElevationDeg(e, camera.elevationM, s.d));
    });
    return { angleDeg: max, noData };
  };

  // Pass 3: the rays.
  const angleDeg = new Float32Array(n);
  const distanceM = new Float32Array(n);
  const noData = new Uint8Array(n);
  onProgress?.({ phase: 'rays', done: 0, total: n });
  for (let i = 0; i < n; i++) {
    let max = -90;
    let at = 0;
    walk(i * azStepDeg, maxM, (p, s) => {
      const e = s.grid.elevationAt(p);
      if (e === null) {
        noData[i] = 1;
        return;
      }
      const a = apparentElevationDeg(e, camera.elevationM, s.d);
      if (a > max) {
        max = a;
        at = s.d;
      }
    });
    angleDeg[i] = max;
    distanceM[i] = at;
    if (i % RAYS_PER_CHUNK === RAYS_PER_CHUNK - 1 || i === n - 1) {
      onProgress?.({ phase: 'rays', done: i + 1, total: n });
      await nextMacrotask();
      check();
    }
  }
  return { azStepDeg, angleDeg, distanceM, noData, rayMaxAngle };
}

/** Skyline at any azimuth: linear between the two neighbouring rays; noData if either has missing terrain. */
export function skylineAt(s: Skyline, azDeg: number): { angleDeg: number; noData: boolean } {
  const n = s.angleDeg.length;
  const f = ((((azDeg % 360) + 360) % 360) / s.azStepDeg) % n;
  const i = Math.floor(f);
  const j = (i + 1) % n;
  const t = f - i;
  return { angleDeg: s.angleDeg[i] * (1 - t) + s.angleDeg[j] * t, noData: s.noData[i] === 1 || s.noData[j] === 1 };
}
