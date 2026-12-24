// Opt-in network check (npm run verify:landmarks): compares every built-in landmark with the
// AWS Terrarium DEM (SRTM, ~30 m). DEM flattens sharp summits, so peaks are compared with the
// highest DEM value within 100 m and may sit 15 m below to 80 m above it.
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { createElevationSampler, TERRAIN_TILE_URL, type TileImage } from '../src/core/terrain/terrarium';
import { LANDMARKS } from '../src/data/landmarks';
import type { LatLon } from '../src/core/types';

const PEAK_BELOW_MAX_M = 15;
const PEAK_ABOVE_MAX_M = 80;
const GROUND_TOL_M = 40;
const RADIUS_M = 100;
const GRID_STEP_M = 20;
const M_PER_DEG_LAT = 111_320;

/** Checked by hand on 20261210: the DEM, not the entry, is wrong here. */
const DEM_EXCEPTIONS: Record<string, { maxDiffM: number; reason: string }> = {
  dabajian: {
    maxDiffM: 110,
    reason: 'rock spire with near-vertical walls; the triangulation point on top is 3491.5 m; SRTM/ASTER flatten it',
  },
  'keelung-islet-lighthouse': {
    maxDiffM: 90,
    reason: 'the light is 20 m from the DEM high point of a small steep islet; SRTM tops out at 105 m',
  },
};

async function nodeTileLoader(z: number, x: number, y: number): Promise<TileImage> {
  const url = TERRAIN_TILE_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const png = PNG.sync.read(Buffer.from(await res.arrayBuffer()));
  return { width: png.width, height: png.height, data: png.data };
}

const sampler = createElevationSampler(nodeTileLoader);

function disc(p: LatLon): LatLon[] {
  const out: LatLon[] = [];
  const mPerDegLon = M_PER_DEG_LAT * Math.cos((p.lat * Math.PI) / 180);
  for (let dy = -RADIUS_M; dy <= RADIUS_M; dy += GRID_STEP_M) {
    for (let dx = -RADIUS_M; dx <= RADIUS_M; dx += GRID_STEP_M) {
      if (dx * dx + dy * dy <= RADIUS_M * RADIUS_M) out.push({ lat: p.lat + dy / M_PER_DEG_LAT, lon: p.lon + dx / mPerDegLon });
    }
  }
  return out;
}

describe('landmarks vs DEM', () => {
  for (const l of LANDMARKS) {
    it(`${l.id} ${l.name}`, async () => {
      const [here] = await sampler.sample([l]);
      expect(here, 'terrain tile missing').not.toBeNull();
      if (l.type === 'peak') {
        const all = await sampler.sample(disc(l));
        const max = Math.max(...all.filter((v): v is number => v !== null));
        const msg = `DB ${l.elevationM} vs DEM max ${max.toFixed(1)}`;
        expect(l.elevationM! - max, msg).toBeGreaterThanOrEqual(-PEAK_BELOW_MAX_M);
        expect(l.elevationM! - max, msg).toBeLessThanOrEqual(DEM_EXCEPTIONS[l.id]?.maxDiffM ?? PEAK_ABOVE_MAX_M);
      } else if (l.type === 'lighthouse') {
        // No source gives the ground elevation; DEM ground + tower height should be near the light height.
        const msg = `DEM ${here!.toFixed(1)} + tower ${l.towerHeightM} vs light ${l.lightHeightM}`;
        expect(Math.abs(here! + l.towerHeightM! - l.lightHeightM!), msg).toBeLessThanOrEqual(DEM_EXCEPTIONS[l.id]?.maxDiffM ?? GROUND_TOL_M);
      } else if (l.elevationM !== null) {
        expect(Math.abs(l.elevationM - here!), `DB ${l.elevationM} vs DEM ${here!.toFixed(1)}`).toBeLessThanOrEqual(GROUND_TOL_M);
      }
    });
  }
});
