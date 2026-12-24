import { describe, expect, it } from 'vitest';
import { direct, inverse } from './geodesy';

// Reference: GeographicLib GeodSolve 2.5.2 online (WGS84), retrieved 20261210.
// https://geographiclib.sourceforge.io/cgi-bin/GeodSolve?type=I&input=24.1371+121.2761+23.47002+120.95727&format=g&azi2=f&unroll=r&prec=9&radius=6378137&flattening=1%2F298.257223563&option=Submit
// https://geographiclib.sourceforge.io/cgi-bin/GeodSolve?type=I&input=24.1425+121.27111+24.3834+121.2318&format=g&azi2=f&unroll=r&prec=9&radius=6378137&flattening=1%2F298.257223563&option=Submit
// https://geographiclib.sourceforge.io/cgi-bin/GeodSolve?type=D&input=24.1425+121.27111+135+30000&format=g&azi2=f&unroll=r&prec=9&radius=6378137&flattening=1%2F298.257223563&option=Submit
describe('geodesics vs GeographicLib', () => {
  it('inverse: Wuling area -> Yushan main peak', () => {
    const r = inverse({ lat: 24.1371, lon: 121.2761 }, { lat: 23.47002, lon: 120.95727 });
    expect(Math.abs(r.distanceM - 80711.047057297)).toBeLessThan(0.01);
    expect(Math.abs(r.azimuth1Deg - (360 - 156.19757137704108))).toBeLessThan(1e-6);
    expect(Math.abs(r.azimuth2Deg - (360 - 156.32625431716991))).toBeLessThan(1e-6);
  });

  it('inverse: Hehuan main peak -> Xueshan main peak', () => {
    const r = inverse({ lat: 24.1425, lon: 121.27111 }, { lat: 24.3834, lon: 121.2318 });
    expect(Math.abs(r.distanceM - 26979.498165556)).toBeLessThan(0.01);
    expect(Math.abs(r.azimuth1Deg - (360 - 8.50023794175238))).toBeLessThan(1e-6);
    expect(Math.abs(r.azimuth2Deg - (360 - 8.51639143666356))).toBeLessThan(1e-6);
  });

  it('direct: 30 km at azimuth 135 deg from Hehuan main peak', () => {
    const p = direct({ lat: 24.1425, lon: 121.27111 }, 135, 30_000);
    expect(Math.abs(p.lat - 23.95083193125722)).toBeLessThan(1e-8);
    expect(Math.abs(p.lon - 121.47951052296127)).toBeLessThan(1e-8);
  });
});

describe('WGS84 geodesics (Vincenty)', () => {
  it('round-trips: direct(inverse(a, b)) lands on b', () => {
    const a = { lat: 24.1371, lon: 121.2761 };
    const b = { lat: 23.47002, lon: 120.95727 };
    const inv = inverse(a, b);
    const p = direct(a, inv.azimuth1Deg, inv.distanceM);
    expect(p.lat).toBeCloseTo(b.lat, 8);
    expect(p.lon).toBeCloseTo(b.lon, 8);
  });

  it('returns azimuths in [0, 360)', () => {
    const inv = inverse({ lat: 24.1425, lon: 121.27111 }, { lat: 24.0, lon: 121.0 });
    expect(inv.azimuth1Deg).toBeGreaterThanOrEqual(0);
    expect(inv.azimuth1Deg).toBeLessThan(360);
    expect(inv.azimuth2Deg).toBeGreaterThanOrEqual(0);
    expect(inv.azimuth2Deg).toBeLessThan(360);
  });

  it('returns zero distance for identical points', () => {
    expect(inverse({ lat: 24, lon: 121 }, { lat: 24, lon: 121 }).distanceM).toBe(0);
  });
});
