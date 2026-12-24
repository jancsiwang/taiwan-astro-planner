import { describe, expect, it } from 'vitest';
import { GALACTIC_CENTER, horizontalAt } from './body';
import { galacticPlane, galacticToEquatorialJ2000 } from './galactic';

// IAU galactic frame in J2000 as given in The Hipparcos and Tycho Catalogues (ESA SP-1200, 1997), vol. 1
// §1.5.3: north galactic pole RA 192.85948°, Dec +27.12825°; the origin l = 0, b = 0 at RA 266.40500°,
// Dec −28.93617°. astronomy-engine's IAU 1958 matrix differs from these by up to 8.2″ (0.0023°, the origin's
// declination), far below what the view can show, so the tolerance is 0.005°.
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.005);
describe('galacticToEquatorialJ2000', () => {
  it('(l 0°, b 0°) is RA 266.40500°, Dec −28.93617°', () => {
    const e = galacticToEquatorialJ2000(0, 0);
    near(e.raDeg, 266.405);
    near(e.decDeg, -28.93617);
  });

  it('b 90° is the north galactic pole, RA 192.85948°, Dec 27.12825°', () => {
    const e = galacticToEquatorialJ2000(123, 90);
    near(e.raDeg, 192.85948);
    near(e.decDeg, 27.12825);
  });
});

describe('galacticPlane', () => {
  const KUNYANG = { lat: 24.1222, lon: 121.27264, elevationM: 3000 };
  const t = new Date('2027-05-02T22:48:00+08:00');

  it('has one point per degree of galactic longitude', () => {
    const p = galacticPlane(KUNYANG, t);
    expect(p).toHaveLength(360);
    expect(p[0].lDeg).toBe(0);
    expect(p[359].lDeg).toBe(359);
  });

  it('its l = 0 point is within 0.2° of the galactic-centre target (Sgr A* is 0.07° from l = b = 0)', () => {
    const p0 = galacticPlane(KUNYANG, t)[0];
    const gc = horizontalAt(GALACTIC_CENTER, KUNYANG, t);
    expect(Math.abs(p0.altitudeDeg - gc.altitudeDeg)).toBeLessThan(0.2);
    expect(Math.abs(p0.azimuthDeg - gc.azimuthDeg) * Math.cos((gc.altitudeDeg * Math.PI) / 180)).toBeLessThan(0.2);
  });
});
