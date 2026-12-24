import { describe, expect, it } from 'vitest';
import { horizontalAt } from './body';
import { METEOR_SHOWERS, meteorPeak, radiantTarget, solarLongitudeJ2000Deg } from './meteors';
import { moonlightAt, nightSummary, skyStateAt } from './night';
import { twDateString } from '../time';

// Reference: IMO Meteor Shower Calendar 2026 and 2027 (Table 5 and the per-shower text), retrieved 20261210:
//   https://www.imo.net/files/meteor-shower/cal2026.pdf
//   https://www.imo.net/files/data/calendar/cal2027.pdf
// λ⊙ is solar longitude, J2000 equinox. Times are UT.

const shower = (id: string) => METEOR_SHOWERS.find((s) => s.id === id)!;
const WULING = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };
const MIN = 60_000;

describe('METEOR_SHOWERS', () => {
  it('holds the eight IMO 2027 Table 5 showers with their published values', () => {
    expect(METEOR_SHOWERS.map((s) => s.id)).toEqual(['QUA', 'LYR', 'ETA', 'PER', 'ORI', 'LEO', 'GEM', 'URS']);
    expect(shower('LYR')).toMatchObject({ maxSolarLongitudeDeg: 32.32, raDeg: 271, decDeg: 34, velocityKmS: 49, zhr: '18' });
    expect(shower('GEM')).toMatchObject({ maxSolarLongitudeDeg: 262.2, raDeg: 112, decDeg: 33, velocityKmS: 35, zhr: '150' });
    expect(shower('ETA')).toMatchObject({ maxSolarLongitudeDeg: 45.5, raDeg: 338, decDeg: -1, velocityKmS: 66, zhr: '50' });
    expect(shower('PER')).toMatchObject({ maxSolarLongitudeDeg: 140.0, raDeg: 48, decDeg: 58, zhr: '110+' });
    for (const s of METEOR_SHOWERS) expect(s.source).toContain('imo.net');
  });

  it('radiantTarget converts the radiant to a star target (RA in hours)', () => {
    expect(radiantTarget(shower('GEM'))).toEqual({ kind: 'star', id: 'meteor-GEM', name: '雙子座流星雨輻射點', raHours: 112 / 15, decDeg: 33 });
  });
});

describe('solarLongitudeJ2000Deg vs IMO', () => {
  // Times given to the minute with λ⊙ to 0.01 deg: allow 0.01 deg (about 15 min of solar motion).
  const minuteCases = [
    ['2026-04-22T19:40:00Z', 32.32], // LYR 2026
    ['2026-11-17T23:45:00Z', 235.27], // LEO 2026
    ['2027-01-04T03:25:00Z', 283.15], // QUA 2027
    ['2027-04-23T01:40:00Z', 32.32], // LYR 2027
  ] as const;
  for (const [iso, lon] of minuteCases) {
    it(`${iso} -> ${lon}`, () => {
      expect(Math.abs(solarLongitudeJ2000Deg(new Date(iso)) - lon)).toBeLessThanOrEqual(0.01);
    });
  }
  // Times given to the hour with λ⊙ to 0.1 deg: 0.05 deg rounding + 0.021 deg (30 min) of motion.
  // Not used: ETA 2027 "Maximum: May 6, 09h UT (λ⊙ = 45.5)" (cal2027.pdf, η-Aquariids text) is inconsistent within
  // itself: λ⊙ = 45.5 falls near May 6 15h UT, while every other IMO time/λ⊙ pair here agrees to 0.01 deg.
  const hourCases = [
    ['2026-12-14T14:00:00Z', 262.2], // GEM 2026
    ['2027-12-23T04:00:00Z', 270.7], // URS 2027
    ['2027-08-13T03:00:00Z', 139.8], // PER 2027 traditional maximum, start ("139.8 to 140.3 ... 03h - 16h UT")
    ['2027-08-13T16:00:00Z', 140.3], // PER 2027 traditional maximum, end
    ['2027-08-13T08:00:00Z', 140.0], // PER 2027 node, start ("08h to 10h UT (node at 140.0 - 140.1)")
    ['2027-08-13T10:00:00Z', 140.1], // PER 2027 node, end
  ] as const;
  for (const [iso, lon] of hourCases) {
    it(`${iso} -> ${lon}`, () => {
      expect(Math.abs(solarLongitudeJ2000Deg(new Date(iso)) - lon)).toBeLessThanOrEqual(0.071);
    });
  }
});

describe('meteorPeak', () => {
  it('finds the IMO maximum time within 15 min when IMO gives it to the minute', () => {
    const cases = [
      ['LYR', 2027, '2027-04-23T01:40:00Z'],
      ['QUA', 2027, '2027-01-04T03:25:00Z'],
      ['LEO', 2026, '2026-11-17T23:45:00Z'],
    ] as const;
    for (const [id, year, iso] of cases) {
      const p = meteorPeak(shower(id), year, WULING);
      expect(Math.abs(p.peak.getTime() - new Date(iso).getTime())).toBeLessThan(15 * MIN);
    }
  });

  it('finds the IMO maximum within 35 min when IMO gives the hour only', () => {
    const p = meteorPeak(shower('URS'), 2027, WULING);
    expect(Math.abs(p.peak.getTime() - new Date('2027-12-23T04:00:00Z').getTime())).toBeLessThan(35 * MIN);
  });

  it('reports the radiant position and sky state at the peak', () => {
    const p = meteorPeak(shower('GEM'), 2027, WULING);
    const pos = horizontalAt(radiantTarget(shower('GEM')), WULING, p.peak);
    expect(p.radiantAtPeak.azimuthDeg).toBeCloseTo(pos.azimuthDeg, 6);
    expect(p.radiantAtPeak.altitudeDeg).toBeCloseTo(pos.altitudeDeg, 6);
    expect(p.skyAtPeak).toBe(skyStateAt(WULING, p.peak));
  });

  it('bestDark is the highest radiant during astronomical night of the peak night (10-min samples)', () => {
    const s = shower('GEM');
    const p = meteorPeak(s, 2027, WULING);
    expect(p.bestDark).not.toBeNull();
    const best = p.bestDark!;
    expect(skyStateAt(WULING, best.time)).toBe('dark');
    expect(best.pos.altitudeDeg).toBeGreaterThan(0);
    const night = nightSummary(WULING, twDateString(new Date(best.time.getTime() - 12 * 3_600_000)));
    // The chosen night is within one night of the peak.
    expect(Math.abs(best.time.getTime() - p.peak.getTime())).toBeLessThan(36 * 3_600_000);
    for (let t = night.astroDusk!.getTime(); t <= night.astroDawn!.getTime(); t += 10 * MIN) {
      const alt = horizontalAt(radiantTarget(s), WULING, new Date(t)).altitudeDeg;
      expect(alt).toBeLessThanOrEqual(best.pos.altitudeDeg + 0.01);
    }
  });

  it('for a daytime peak, bestDark is in the dark sky nearest the peak, not simply the following night', () => {
    // Leonids 2027 peak ≈ Nov 18 06h UT (14h UTC+8): the morning of Nov 18 (≈9 h before) beats Nov 19 (≈15 h after).
    const p = meteorPeak(shower('LEO'), 2027, WULING);
    expect(p.bestDark).not.toBeNull();
    expect(Math.abs(p.bestDark!.time.getTime() - p.peak.getTime())).toBeLessThan(12 * 3_600_000);
  });

  it('reports the Moon at the best time separately from the night-window label', () => {
    // Leonids 2027: the waning gibbous Moon rises in the evening and is still up before dawn.
    const p = meteorPeak(shower('LEO'), 2027, WULING);
    expect(p.moonAtBest).toEqual(moonlightAt(WULING, p.bestDark!.time));
    expect(p.moonAtBest!.kind).toBe('moonlit');
  });

  it('never throws for any shower in the years the app offers', () => {
    for (const s of METEOR_SHOWERS) for (const y of [2026, 2027, 2030]) expect(() => meteorPeak(s, y, WULING)).not.toThrow();
  });
});
