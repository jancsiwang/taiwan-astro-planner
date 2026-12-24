import { describe, expect, it } from 'vitest';
import { exposureWindow, parseExposureMinutes } from './LongExposureCheck';

describe('parseExposureMinutes', () => {
  it('accepts whole minutes from 1 to 240', () => {
    expect(parseExposureMinutes('1')).toBe(1);
    expect(parseExposureMinutes('30')).toBe(30);
    expect(parseExposureMinutes('240')).toBe(240);
  });

  it('rejects anything else', () => {
    for (const t of ['', '0', '241', '1.5', '-5', '3e1', ' 30', 'abc', '30分', '99999999999999999999']) expect(parseExposureMinutes(t)).toBeNull();
  });
});

describe('exposureWindow', () => {
  const now = new Date('2026-12-11T04:00:00Z');
  const MIN = 60_000;
  const DAY = 86_400_000;

  it('keeps an exposure inside now to 10 days as it is', () => {
    const start = new Date(now.getTime() + DAY);
    expect(exposureWindow(now, start, 30)).toEqual({ from: start, to: new Date(start.getTime() + 30 * MIN), clipped: false });
  });

  it('cuts the part before now or after 10 days, and says so', () => {
    const early = new Date(now.getTime() - 10 * MIN);
    expect(exposureWindow(now, early, 30)).toEqual({ from: now, to: new Date(early.getTime() + 30 * MIN), clipped: true });
    const late = new Date(now.getTime() + 10 * DAY - 10 * MIN);
    expect(exposureWindow(now, late, 30)).toEqual({ from: late, to: new Date(now.getTime() + 10 * DAY), clipped: true });
  });

  it('is null when the whole exposure is outside', () => {
    expect(exposureWindow(now, new Date(now.getTime() - 60 * MIN), 30)).toBeNull();
    expect(exposureWindow(now, new Date(now.getTime() + 10 * DAY), 30)).toBeNull();
  });
});
