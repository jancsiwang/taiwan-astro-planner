import { describe, expect, it } from 'vitest';
import fixture from './fixtures/celestrak-20261210.json';
import { groundTrack, observeSatellite, parseOmmList } from './orbit';

// Wuling, the same location used for the Heavens-Above queries below.
const WULING = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };

describe('parseOmmList', () => {
  it('accepts the CelesTrak records (ISS 25544, Tiangong 48274) fetched on 20261210', () => {
    const r = parseOmmList(fixture);
    expect(r.rejected).toBe(0);
    expect(r.sats.map((s) => s.noradId)).toEqual([25544, 48274]);
    expect(r.sats[0].name).toBe('ISS (ZARYA)');
    expect(r.sats[0].epoch.toISOString()).toBe('2026-12-09T20:11:15.278Z');
  });

  it('rejects malformed entries and non-array input', () => {
    const bad = [{}, { ...fixture[0], MEAN_MOTION: 'abc' }, null, { ...fixture[0], EPOCH: 'not a date' }];
    expect(parseOmmList(bad)).toEqual({ sats: [], rejected: 4 });
    expect(parseOmmList('oops')).toEqual({ sats: [], rejected: 0 });
  });
});

describe('observeSatellite', () => {
  const iss = parseOmmList(fixture).sats[0];

  // Heavens-Above, ISS visible passes for lat 24.1371, lng 121.2761, alt 3275 m, times in UTC
  // (https://www.heavens-above.com/PassSummary.aspx?satid=25544&lat=24.1371&lng=121.2761&loc=Wuling&alt=3275&tz=UCT,
  // retrieved 20261210, orbit epoch 9 December): 10 Dec, highest point 21:03:33, 25°, SE.
  it('matches the Heavens-Above highest point of the 20261210 pass', () => {
    const v = observeSatellite(iss, WULING, new Date('2026-12-10T21:03:33Z'))!;
    expect(Math.abs(v.altitudeDeg - 25)).toBeLessThanOrEqual(2);
    expect(v.azimuthDeg).toBeGreaterThanOrEqual(112.5);
    expect(v.azimuthDeg).toBeLessThanOrEqual(157.5);
    expect(v.sunlit).toBe(true);
  });

  // Same source: 11 Dec, start 20:14:35 at 11° SE — the pass starts when the ISS leaves Earth's shadow.
  it('is in shadow before the Heavens-Above start of the 20261211 20:14 pass and sunlit at its highest point', () => {
    expect(observeSatellite(iss, WULING, new Date('2026-12-11T20:14:00Z'))!.sunlit).toBe(false);
    expect(observeSatellite(iss, WULING, new Date('2026-12-11T20:15:28Z'))!.sunlit).toBe(true);
  });
});

describe('groundTrack', () => {
  // Geodetic latitude of the sub-point peaks at atan(tan i / (1 − e²)) = 51.82° for i = 51.63° (WGS84 e² = 0.00669438).
  it('splits at the antimeridian and stays within the geodetic latitude limit of the orbit', () => {
    const iss = parseOmmList(fixture).sats[0];
    const from = new Date('2026-12-10T12:00:00Z');
    const segs = groundTrack(iss, from, new Date(from.getTime() + 90 * 60_000), 30);
    expect(segs.length).toBeGreaterThanOrEqual(1);
    for (const seg of segs) {
      for (let i = 1; i < seg.length; i++) expect(Math.abs(seg[i].lon - seg[i - 1].lon)).toBeLessThan(180);
      for (const p of seg) expect(Math.abs(p.lat)).toBeLessThanOrEqual(51.85);
    }
    expect(segs.reduce((n, s) => n + s.length, 0)).toBe(181);
  });
});
