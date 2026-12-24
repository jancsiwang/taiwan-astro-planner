import { describe, expect, it } from 'vitest';
import { twDateString } from '../time';
import { GALACTIC_CENTER, horizontalAt } from './body';
import { MILKY_WAY_MIN_ALT_DEG, milkyWayNight, milkyWaySeason } from './milkyWay';

const WULING = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };

describe('milkyWayNight', () => {
  const n = milkyWayNight(WULING, '2027-05-02');

  it('culminates due south', () => {
    expect(n.culmination.pos.azimuthDeg).toBeCloseTo(180, 1);
  });

  it('rise and set are horizon crossings (dip-corrected), not the 10 deg visibility threshold', () => {
    // At 3,275 m the horizon dip is about 1.8 deg, so the centre is below 0 deg when it "rises".
    for (const t of [n.rise!, n.set!]) {
      const alt = horizontalAt(GALACTIC_CENTER, WULING, t).altitudeDeg;
      expect(alt).toBeLessThan(0);
      expect(alt).toBeGreaterThan(-3);
    }
    expect(n.visibleDark[0].start.getTime() - n.rise!.getTime()).toBeGreaterThan(30 * 60_000);
  });

  it('visible-dark windows have the galactic centre >= 10 deg and the Sun <= -18 deg', () => {
    expect(n.visibleDark.length).toBeGreaterThan(0);
    for (const w of n.visibleDark) {
      for (const f of [0.01, 0.5, 0.99]) {
        const t = new Date(w.start.getTime() + f * (w.end.getTime() - w.start.getTime()));
        expect(horizontalAt(GALACTIC_CENTER, WULING, t).altitudeDeg).toBeGreaterThanOrEqual(MILKY_WAY_MIN_ALT_DEG - 0.1);
        expect(horizontalAt({ kind: 'sun' }, WULING, t).altitudeDeg).toBeLessThanOrEqual(-17.9);
      }
    }
  });

  it('lists whole hours (UTC+8) while the Sun is down, in order', () => {
    expect(n.hourly.length).toBeGreaterThan(8);
    for (let i = 0; i < n.hourly.length; i++) {
      expect(n.hourly[i].time.getUTCMinutes()).toBe(0);
      if (i > 0) expect(n.hourly[i].time > n.hourly[i - 1].time).toBe(true);
    }
  });
});

describe('milkyWaySeason', () => {
  it('has weekly samples and more dark visible hours in June than in December', () => {
    const s = milkyWaySeason(WULING, 2027);
    expect(s.length).toBe(53);
    const avg = (month: string) => {
      const xs = s.filter((x) => x.twDate.slice(5, 7) === month).map((x) => x.darkVisibleHours);
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    expect(avg('06')).toBeGreaterThan(avg('12'));
    expect(s[0].twDate).toBe('2027-01-01');
    expect(s[52].twDate).toBe(twDateString(new Date('2027-12-31T04:00:00Z')));
  });
});
