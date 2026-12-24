import { describe, expect, it } from 'vitest';
import { GALACTIC_CENTER } from './body';
import { culmination, moonPhase, phaseName, riseSet, twilight } from './riseSet';

const TAIPEI = { lat: 25.033, lon: 121.5654, elevationM: 0 };
const WULING = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };
const START = new Date('2027-05-01T16:00:00Z'); // 2027-05-02 00:00 UTC+8

describe('riseSet', () => {
  it('a 3275 m observer sees sunrise earlier than a sea-level observer at the same spot (horizon dip)', () => {
    const high = riseSet({ kind: 'sun' }, WULING, 'rise', START, 1)!;
    const low = riseSet({ kind: 'sun' }, { ...WULING, elevationM: 0 }, 'rise', START, 1)!;
    const diffMin = (low.getTime() - high.getTime()) / 60_000;
    // Geometric dip at 3275 m is ~1.8 deg; at Taiwan's latitude in May the Sun climbs ~0.2 deg/min.
    expect(diffMin).toBeGreaterThan(5);
    expect(diffMin).toBeLessThan(15);
  });

  it('returns null when no event happens in the window', () => {
    // The Sun is up at local noon and does not rise again within the next 1 min.
    expect(riseSet({ kind: 'sun' }, TAIPEI, 'rise', new Date('2027-05-02T04:00:00Z'), 1 / 1440)).toBeNull();
  });
});

// Reference: CWA daily astronomy data for 臺北市 (sea level), retrieved 20261210:
//   https://www.cwa.gov.tw/Data/js/astronomy/astronomy_TaipeiCity_2027.js
// cross-checked with USNO https://aa.usno.navy.mil/api/rstt/oneday?date=2027-05-02&coords=25.0330,121.5654&tz=8
// and the USNO RS_OneYear tables (task 0..4), which agree to the minute except Dec 22 sunrise
// (USNO year 06:34), Dec 22 sunset (USNO 17:09) and civil twilight (USNO 06:09 / 17:34).
// Published values are whole minutes, so the check allows 90 s: 30 s rounding + the 1 min target.
const TOL_MS = 90_000;
function tw(day: string, hhmm: string): Date {
  return new Date(`${day}T${hhmm}:00+08:00`);
}
function twMidnight(day: string): Date {
  return new Date(`${day}T00:00:00+08:00`);
}
function expectNear(actual: Date | null, expected: Date): void {
  expect(actual).not.toBeNull();
  expect(Math.abs(actual!.getTime() - expected.getTime())).toBeLessThanOrEqual(TOL_MS);
}

const CWA_TAIPEI = [
  { day: '2027-05-02', sr: '05:18', ss: '18:24', mr: '02:20', ms: '14:29',
    cDawn: '04:54', nDawn: '04:25', aDawn: '03:56', cDusk: '18:48', nDusk: '19:17', aDusk: '19:46' },
  { day: '2027-12-22', sr: '06:35', ss: '17:10', mr: '01:09', ms: '12:43',
    cDawn: '06:10', nDawn: '05:41', aDawn: '05:13', cDusk: '17:35', nDusk: '18:03', aDusk: '18:31' },
];

describe('rise/set and twilight vs CWA 臺北市', () => {
  for (const r of CWA_TAIPEI) {
    const start = twMidnight(r.day);
    it(`${r.day} sunrise, sunset, moonrise, moonset`, () => {
      expectNear(riseSet({ kind: 'sun' }, TAIPEI, 'rise', start, 1), tw(r.day, r.sr));
      expectNear(riseSet({ kind: 'sun' }, TAIPEI, 'set', start, 1), tw(r.day, r.ss));
      expectNear(riseSet({ kind: 'moon' }, TAIPEI, 'rise', start, 1), tw(r.day, r.mr));
      expectNear(riseSet({ kind: 'moon' }, TAIPEI, 'set', start, 1), tw(r.day, r.ms));
    });
    it(`${r.day} civil, nautical, astronomical twilight`, () => {
      expectNear(twilight(TAIPEI, 'civil', 'dawn', start, 1), tw(r.day, r.cDawn));
      expectNear(twilight(TAIPEI, 'nautical', 'dawn', start, 1), tw(r.day, r.nDawn));
      expectNear(twilight(TAIPEI, 'astronomical', 'dawn', start, 1), tw(r.day, r.aDawn));
      expectNear(twilight(TAIPEI, 'civil', 'dusk', start, 1), tw(r.day, r.cDusk));
      expectNear(twilight(TAIPEI, 'nautical', 'dusk', start, 1), tw(r.day, r.nDusk));
      expectNear(twilight(TAIPEI, 'astronomical', 'dusk', start, 1), tw(r.day, r.aDusk));
    });
  }

  it('Moon illumination matches USNO fracillum (20% on 2027-05-02, 31% on 2027-12-22)', () => {
    // The USNO oneday response does not state the instant of fracillum. Our values agree with it at
    // local noon (12:00 UTC+8) to its 1% rounding but differ by ~4% at local midnight, so this test
    // assumes local noon. That instant is inferred, not documented.
    expect(Math.abs(moonPhase(tw('2027-05-02', '12:00')).illumination - 0.20)).toBeLessThanOrEqual(0.015);
    expect(Math.abs(moonPhase(tw('2027-12-22', '12:00')).illumination - 0.31)).toBeLessThanOrEqual(0.015);
  });
});

describe('twilight', () => {
  it('orders dusk: civil < nautical < astronomical', () => {
    const noon = new Date('2027-05-02T04:00:00Z');
    const c = twilight(TAIPEI, 'civil', 'dusk', noon, 1)!;
    const n = twilight(TAIPEI, 'nautical', 'dusk', noon, 1)!;
    const a = twilight(TAIPEI, 'astronomical', 'dusk', noon, 1)!;
    expect(c < n && n < a).toBe(true);
  });
});

describe('culmination', () => {
  it('the galactic centre culminates due south from Taiwan', () => {
    const c = culmination(GALACTIC_CENTER, WULING, START);
    expect(c.pos.azimuthDeg).toBeCloseTo(180, 1);
    // 90 - 24.14 - 29.01 = 36.85 deg geometric, plus ~0.02 deg refraction.
    expect(c.pos.altitudeDeg).toBeGreaterThan(36.5);
    expect(c.pos.altitudeDeg).toBeLessThan(37.2);
  });
});

describe('moon phase names', () => {
  it('splits the ecliptic elongation into eight 45-degree sectors centred on 0, 45, ... 315', () => {
    expect([0, 45, 90, 135, 180, 225, 270, 315, 359].map(phaseName)).toEqual([
      '新月', '眉月', '上弦月', '盈凸月', '滿月', '虧凸月', '下弦月', '殘月', '新月',
    ]);
    expect(phaseName(22.4)).toBe('新月');
    expect(phaseName(22.6)).toBe('眉月');
  });

  it('moonPhase returns a consistent angle, illumination fraction and name', () => {
    const p = moonPhase(new Date('2027-05-20T12:00:00Z'));
    expect(p.illumination).toBeGreaterThanOrEqual(0);
    expect(p.illumination).toBeLessThanOrEqual(1);
    expect(p.name).toBe(phaseName(p.phaseAngleDeg));
  });
});
