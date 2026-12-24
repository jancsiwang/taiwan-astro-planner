import { describe, expect, it } from 'vitest';
import { GALACTIC_CENTER, horizontalAt } from './body';

describe('GALACTIC_CENTER', () => {
  it('uses RA 17h45m40s, Dec -29°00′28″ (J2000)', () => {
    expect(GALACTIC_CENTER).toMatchObject({ kind: 'star', id: 'gc', name: '銀河中心' });
    if (GALACTIC_CENTER.kind !== 'star') throw new Error('unreachable');
    expect(GALACTIC_CENTER.raHours).toBeCloseTo(17 + 45 / 60 + 40 / 3600, 12);
    expect(GALACTIC_CENTER.decDeg).toBeCloseTo(-(29 + 0 / 60 + 28 / 3600), 12);
  });
});

// Reference: JPL Horizons API v1.2 (DE441), topocentric site E 121.5654, N 25.0330, 0.010 km,
// APPARENT='REFRACTED', QUANTITIES='4', times in UT, retrieved 20261210. Query (Sun; Moon uses COMMAND='301'):
// https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%2710%27&OBJ_DATA=%27NO%27&MAKE_EPHEM=%27YES%27&EPHEM_TYPE=%27OBSERVER%27&CENTER=%27coord%40399%27&COORD_TYPE=%27GEODETIC%27&SITE_COORD=%27121.5654%2C25.0330%2C0.01%27&TLIST_TYPE=%27CAL%27&TIME_TYPE=%27UT%27&TLIST=%272027-05-01+22%3A00%27%2C%272027-05-02+04%3A00%27%2C%272027-05-02+12%3A00%27%2C%272027-05-02+16%3A00%27&QUANTITIES=%274%27&ANG_FORMAT=%27DEG%27&APPARENT=%27REFRACTED%27&EXTRA_PREC=%27YES%27
// Below-horizon elevations are not compared: both models apply an arbitrary refraction there.
// Tolerance 0.05 deg (3 arcmin), ten times tighter than the 0.5 deg alignment tolerance for the Sun and Moon.
describe('horizontalAt vs JPL Horizons', () => {
  const site = { lat: 25.033, lon: 121.5654, elevationM: 10 };
  const cases = [
    { body: 'sun', utc: '2027-05-01T22:00:00Z', az: 77.060190252, el: 8.504822273 },
    { body: 'sun', utc: '2027-05-02T04:00:00Z', az: 192.93172526, el: 80.029279615 },
    { body: 'sun', utc: '2027-05-02T12:00:00Z', az: 299.372419124, el: null },
    { body: 'sun', utc: '2027-05-02T16:00:00Z', az: 3.436850046, el: null },
    { body: 'moon', utc: '2027-05-01T22:00:00Z', az: 125.579225524, el: 45.405500485 },
    { body: 'moon', utc: '2027-05-02T04:00:00Z', az: 250.197577084, el: 31.19186402 },
    { body: 'moon', utc: '2027-05-02T12:00:00Z', az: 336.435812179, el: null },
    { body: 'moon', utc: '2027-05-02T16:00:00Z', az: 68.215566055, el: null },
  ] as const;
  for (const c of cases) {
    it(`${c.body} at ${c.utc}`, () => {
      const p = horizontalAt({ kind: c.body }, site, new Date(c.utc));
      expect(Math.abs(p.azimuthDeg - c.az)).toBeLessThan(0.05);
      if (c.el !== null) expect(Math.abs(p.altitudeDeg - c.el)).toBeLessThan(0.05);
    });
  }
});

describe('horizontalAt', () => {
  it('two star targets do not leak into each other (each call defines its own star)', () => {
    const site = { lat: 24, lon: 121, elevationM: 0 };
    const t = new Date('2027-05-01T19:00:00Z');
    const other = { kind: 'star' as const, id: 'x', name: 'x', raHours: 2, decDeg: 50 };
    const gc1 = horizontalAt(GALACTIC_CENTER, site, t);
    horizontalAt(other, site, t);
    const gc2 = horizontalAt(GALACTIC_CENTER, site, t);
    expect(gc2).toEqual(gc1);
  });

  it('returns azimuth in [0, 360)', () => {
    const p = horizontalAt({ kind: 'moon' }, { lat: 24, lon: 121, elevationM: 0 }, new Date('2027-05-01T19:00:00Z'));
    expect(p.azimuthDeg).toBeGreaterThanOrEqual(0);
    expect(p.azimuthDeg).toBeLessThan(360);
  });
});
