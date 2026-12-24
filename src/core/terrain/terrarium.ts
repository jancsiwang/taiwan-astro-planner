// Terrarium-encoded elevation tiles (AWS Terrain Tiles): decoding, Web Mercator tile math and
// bilinear sampling. The tile loader is injected so this module stays free of DOM/network code.
import type { LatLon } from '../types';

export const TERRAIN_TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const TERRAIN_MAX_ZOOM = 15;
/** z13 is ~17.5 m/px at Taiwan's latitude, finer than the ~30 m SRTM source. */
export const TERRAIN_SAMPLE_ZOOM = 13;
const TILE = 256;
const MAX_CACHED_TILES = 256;

export interface TileImage {
  width: number;
  height: number;
  /** RGBA bytes, row-major. */
  data: Uint8Array | Uint8ClampedArray;
}

/** Decoded values outside this range (deepest trench, highest summit, rounded out) mean a corrupt tile, m. */
const MIN_ELEVATION_M = -11_000;
const MAX_ELEVATION_M = 9_000;

/** Elevation in m, or NaN when the value cannot be real terrain. */
export function decodeTerrarium(r: number, g: number, b: number): number {
  const e = r * 256 + g + b / 256 - 32768;
  return e >= MIN_ELEVATION_M && e <= MAX_ELEVATION_M ? e : NaN;
}

/** Tiles must be TILE x TILE RGBA; anything else would be indexed wrongly, so it counts as a failed load. */
function checkedTile(img: TileImage): TileImage {
  if (img.width !== TILE || img.height !== TILE || img.data.length < TILE * TILE * 4) throw new Error('terrain tile is not 256 x 256 RGBA');
  return img;
}

/** Web Mercator world pixel coordinates (256 px tiles) at zoom z. */
export function worldPixel(p: LatLon, z: number): { x: number; y: number } {
  const n = TILE * 2 ** z;
  const latRad = (p.lat * Math.PI) / 180;
  return {
    x: ((p.lon + 180) / 360) * n,
    y: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  };
}

export function createElevationSampler(
  loadTile: (z: number, x: number, y: number) => Promise<TileImage>,
  zoom: number = TERRAIN_SAMPLE_ZOOM,
): { sample(points: LatLon[]): Promise<(number | null)[]> } {
  const cache = new Map<string, Promise<TileImage>>();
  const maxIndex = 2 ** zoom - 1;

  const getTile = (tx: number, ty: number): Promise<TileImage> => {
    const key = `${tx}/${ty}`;
    let p = cache.get(key);
    if (!p) {
      p = loadTile(zoom, tx, ty).then(checkedTile);
      cache.set(key, p);
      // Failed loads are forgotten so a later call can retry.
      p.catch(() => cache.delete(key));
      if (cache.size > MAX_CACHED_TILES) cache.delete(cache.keys().next().value!);
    }
    return p;
  };

  const pixel = async (gx: number, gy: number): Promise<number> => {
    const maxPx = (maxIndex + 1) * TILE - 1;
    const cx = Math.min(Math.max(gx, 0), maxPx);
    const cy = Math.min(Math.max(gy, 0), maxPx);
    const tx = Math.floor(cx / TILE), ty = Math.floor(cy / TILE);
    const img = await getTile(tx, ty);
    const i = ((cy - ty * TILE) * img.width + (cx - tx * TILE)) * 4;
    return decodeTerrarium(img.data[i], img.data[i + 1], img.data[i + 2]);
  };

  const one = async (p: LatLon): Promise<number | null> => {
    const { x, y } = worldPixel(p, zoom);
    // Pixel centres sit at integer + 0.5.
    const fx = x - 0.5, fy = y - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    try {
      const [a, b, c, d] = await Promise.all([pixel(x0, y0), pixel(x0 + 1, y0), pixel(x0, y0 + 1), pixel(x0 + 1, y0 + 1)]);
      const e = a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
      // A corrupt value decodes to NaN: report it as missing.
      if (!Number.isFinite(e)) return null;
      // Below-sea-level values are bathymetry; the usable surface there is the sea surface.
      return Math.max(0, e);
    } catch {
      return null;
    }
  };

  return { sample: (points) => Promise.all(points.map(one)) };
}

/** Tiles fetched at the same time by TileGrid.load (browsers allow about 6 per host). */
const TILE_LOAD_CONCURRENCY = 6;

export interface TileGrid {
  readonly zoom: number;
  /** Keys "x/y" of the tiles holding the four pixels a bilinear sample at p reads (1, 2 or 4 keys). */
  tilesAt(p: LatLon): string[];
  /**
   * Loads the given tiles; a tile already loaded is not fetched again, one that failed is tried again.
   * Rejects with a DOMException named AbortError once the signal aborts (no further tiles are started).
   */
  load(keys: Iterable<string>, opts?: { signal?: AbortSignal; onTile?: () => void }): Promise<void>;
  /** Synchronous bilinear elevation, same rules as createElevationSampler; null when a tile is missing. */
  elevationAt(p: LatLon): number | null;
}

/** Terrain tiles at one zoom level, loaded up front and then sampled synchronously (skyline). */
export function createTileGrid(loadTile: (z: number, x: number, y: number) => Promise<TileImage>, zoom: number): TileGrid {
  const side = 2 ** zoom;
  const maxPx = side * TILE - 1;
  // Numeric keys (ty * side + tx) keep the per-sample lookup free of string building.
  const tiles = new Map<number, TileImage>();
  const pending = new Map<number, Promise<void>>();
  const clamp = (v: number) => Math.min(Math.max(v, 0), maxPx);
  const tileKey = (gx: number, gy: number) => Math.floor(clamp(gy) / TILE) * side + Math.floor(clamp(gx) / TILE);
  const keyText = (k: number) => `${k % side}/${Math.floor(k / side)}`;
  const parse = (key: string) => {
    const [x, y] = key.split('/').map(Number);
    return y * side + x;
  };

  const pixel = (gx: number, gy: number): number => {
    const cx = clamp(gx), cy = clamp(gy);
    const tx = Math.floor(cx / TILE), ty = Math.floor(cy / TILE);
    const img = tiles.get(ty * side + tx);
    if (!img) return NaN;
    const i = ((cy - ty * TILE) * img.width + (cx - tx * TILE)) * 4;
    return decodeTerrarium(img.data[i], img.data[i + 1], img.data[i + 2]);
  };

  const loadOne = (k: number): Promise<void> => {
    if (tiles.has(k)) return Promise.resolve();
    let p = pending.get(k);
    if (!p) {
      p = loadTile(zoom, k % side, Math.floor(k / side))
        .then(checkedTile)
        .then(
          (img) => void tiles.set(k, img),
          () => undefined, // a failed tile stays absent (missing) and is tried again by a later load()
        )
        .finally(() => pending.delete(k));
      pending.set(k, p);
    }
    return p;
  };

  return {
    zoom,
    tilesAt(p) {
      const { x, y } = worldPixel(p, zoom);
      const x0 = Math.floor(x - 0.5), y0 = Math.floor(y - 0.5);
      return [...new Set([tileKey(x0, y0), tileKey(x0 + 1, y0), tileKey(x0, y0 + 1), tileKey(x0 + 1, y0 + 1)])].map(keyText);
    },
    async load(keys, opts = {}) {
      const queue = [...new Set([...keys].map(parse))];
      const aborted = () => opts.signal?.aborted === true;
      const abortError = () => new DOMException('Terrain loading aborted', 'AbortError');
      if (aborted()) throw abortError();
      let next = 0;
      const worker = async () => {
        while (next < queue.length) {
          if (aborted()) throw abortError();
          await loadOne(queue[next++]);
          opts.onTile?.();
        }
        if (aborted()) throw abortError();
      };
      await Promise.all(Array.from({ length: Math.min(TILE_LOAD_CONCURRENCY, queue.length) }, worker));
    },
    elevationAt(p) {
      const { x, y } = worldPixel(p, zoom);
      // Pixel centres sit at integer + 0.5.
      const fx = x - 0.5, fy = y - 0.5;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const e =
        pixel(x0, y0) * (1 - tx) * (1 - ty) + pixel(x0 + 1, y0) * tx * (1 - ty) + pixel(x0, y0 + 1) * (1 - tx) * ty + pixel(x0 + 1, y0 + 1) * tx * ty;
      // NaN from a missing tile or a corrupt value is missing terrain; below sea level is the sea surface.
      return Number.isFinite(e) ? Math.max(0, e) : null;
    },
  };
}
