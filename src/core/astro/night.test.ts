import { describe, expect, it } from 'vitest';
import { twNoonUtc } from '../time';
import { horizontalAt } from './body';
import { moonlightAt, moonlightForWindow, moonlightText, moonUpIntervals, nightSummary, skyStateAt } from './night';
import { riseSet } from './riseSet';

const TAIPEI = { lat: 25.033, lon: 121.5654, elevationM: 0 };
const H = 3_600_000;

describe('skyStateAt', () => {
  it('is day at local noon and dark at local 01:00 in May', () => {
    expect(skyStateAt(TAIPEI, new Date('2027-05-02T04:00:00Z'))).toBe('day');
    expect(skyStateAt(TAIPEI, new Date('2027-05-01T17:00:00Z'))).toBe('dark');
  });

  // CWA 臺北市 2027-05-02: sunset 18:24, astronomical dusk 19:46 (whole minutes), from
  // https://www.cwa.gov.tw/Data/js/astronomy/astronomy_TaipeiCity_2027.js (retrieved 20261210).
  // The thresholds are defined on geometric altitude, so the state must flip within 90 s of them.
  it('flips day -> twilight at CWA sunset and twilight -> dark at CWA astronomical dusk', () => {
    const at = (hhmmss: string) => skyStateAt(TAIPEI, new Date(`2027-05-02T${hhmmss}+08:00`));
    expect(at('18:22:30')).toBe('day');
    expect(at('18:25:30')).toBe('twilight');
    expect(at('19:44:30')).toBe('twilight');
    expect(at('19:47:30')).toBe('dark');
  });
});

describe('moonUpIntervals', () => {
  it('every interval is bounded by a real moonrise/moonset or the window edge', () => {
    const a = twNoonUtc('2027-05-10');
    const b = new Date(a.getTime() + 24 * H);
    for (const iv of moonUpIntervals(TAIPEI, a, b)) {
      expect(iv.start >= a && iv.end <= b && iv.start < iv.end).toBe(true);
      const mid = new Date((iv.start.getTime() + iv.end.getTime()) / 2);
      expect(horizontalAt({ kind: 'moon' }, TAIPEI, mid).altitudeDeg).toBeGreaterThan(0);
    }
  });

  it('starts at the CWA moonrise 2027-05-02 02:20 and runs to the window end (CWA moonset is 14:29)', () => {
    // CWA 臺北市, https://www.cwa.gov.tw/Data/js/astronomy/astronomy_TaipeiCity_2027.js (retrieved 20261210).
    const a = twNoonUtc('2027-05-01');
    const b = new Date(a.getTime() + 24 * H);
    const up = moonUpIntervals(TAIPEI, a, b);
    const last = up[up.length - 1];
    expect(Math.abs(last.start.getTime() - new Date('2027-05-02T02:20:00+08:00').getTime())).toBeLessThanOrEqual(90_000);
    expect(last.end.getTime()).toBe(b.getTime());
  });
});

describe('nightSummary', () => {
  it('dark windows are the astronomical night minus the time the Moon is up', () => {
    for (const d of ['2027-05-02', '2027-05-10', '2027-05-20', '2027-05-27']) {
      const n = nightSummary(TAIPEI, d);
      const nightMs = n.astroDawn!.getTime() - n.astroDusk!.getTime();
      const darkMs = n.darkWindows.reduce((s, w) => s + w.end.getTime() - w.start.getTime(), 0);
      const moonInNightMs = n.moonUp.reduce((s, w) => {
        const lo = Math.max(w.start.getTime(), n.astroDusk!.getTime());
        const hi = Math.min(w.end.getTime(), n.astroDawn!.getTime());
        return s + Math.max(0, hi - lo);
      }, 0);
      expect(Math.abs(darkMs + moonInNightMs - nightMs)).toBeLessThan(1000);
    }
  });

  it('does not throw on a date with no moonrise in the noon-to-noon window', () => {
    // Find such a date by search instead of hard-coding one.
    let found: string | null = null;
    for (let day = 1; day <= 31 && !found; day++) {
      const d = `2027-07-${String(day).padStart(2, '0')}`;
      const noon = twNoonUtc(d);
      const r = riseSet({ kind: 'moon' }, TAIPEI, 'rise', noon, 1);
      if (!r || r.getTime() >= noon.getTime() + 24 * H) found = d;
    }
    expect(found).not.toBeNull();
    const n = nightSummary(TAIPEI, found!);
    expect(n.moonRise).toBeNull();
  });
});

describe('moonlight labels', () => {
  const noon = twNoonUtc('2027-05-15');
  const rise = riseSet({ kind: 'moon' }, TAIPEI, 'rise', noon, 2)!;
  const set = riseSet({ kind: 'moon' }, TAIPEI, 'set', rise, 2)!;
  const min = 60_000;

  it('none: the Moon is down for the whole window', () => {
    expect(moonlightForWindow(TAIPEI, { start: new Date(set.getTime() + 10 * min), end: new Date(set.getTime() + 60 * min) })).toEqual({ kind: 'none' });
  });

  it('afterMoonset: the Moon sets inside the window', () => {
    const l = moonlightForWindow(TAIPEI, { start: new Date(set.getTime() - 60 * min), end: new Date(set.getTime() + 60 * min) });
    expect(l.kind).toBe('afterMoonset');
    if (l.kind === 'afterMoonset') expect(Math.abs(l.at.getTime() - set.getTime())).toBeLessThan(2000);
  });

  it('beforeMoonrise: the Moon rises inside the window', () => {
    const l = moonlightForWindow(TAIPEI, { start: new Date(rise.getTime() - 60 * min), end: new Date(rise.getTime() + 60 * min) });
    expect(l.kind).toBe('beforeMoonrise');
  });

  it('moonlit: the Moon is up for the whole window, with illumination', () => {
    const l = moonlightForWindow(TAIPEI, { start: new Date(rise.getTime() + 30 * min), end: new Date(rise.getTime() + 90 * min) });
    expect(l.kind).toBe('moonlit');
    if (l.kind === 'moonlit') expect(l.illumination).toBeGreaterThan(0);
  });

  it('moonlightAt follows the Moon altitude', () => {
    expect(moonlightAt(TAIPEI, new Date(rise.getTime() + 60 * min)).kind).toBe('moonlit');
    expect(moonlightAt(TAIPEI, new Date(set.getTime() + 60 * min)).kind).toBe('none');
  });

  it('renders Traditional Chinese text', () => {
    expect(moonlightText({ kind: 'none' })).toBe('無月光');
    expect(moonlightText({ kind: 'moonlit', illumination: 0.426 })).toBe('月光干擾（照明 43%）');
    expect(moonlightText({ kind: 'afterMoonset', at: new Date('2027-05-01T19:04:00Z') })).toBe('月落後才可拍（月落 03:04）');
    expect(moonlightText({ kind: 'beforeMoonrise', at: new Date('2027-05-01T19:04:00Z') })).toBe('月出前可拍（月出 03:04）');
  });
});
