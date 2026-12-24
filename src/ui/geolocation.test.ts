import { describe, expect, it } from 'vitest';
import { geolocationErrorText, validFix } from './geolocation';

describe('geolocationErrorText', () => {
  it('explains denial, unavailable position, timeout and anything else', () => {
    expect(geolocationErrorText(1)).toContain('拒絕');
    expect(geolocationErrorText(2)).toContain('無法取得');
    expect(geolocationErrorText(3)).toContain('逾時');
    expect(geolocationErrorText(99)).toContain('定位失敗');
  });
});

describe('validFix', () => {
  it('accepts a normal fix and rejects out-of-range or non-finite values', () => {
    expect(validFix(24.12, 121.27, 15)).toBe(true);
    expect(validFix(91, 121, 15)).toBe(false);
    expect(validFix(24, 181, 15)).toBe(false);
    expect(validFix(Number.NaN, 121, 15)).toBe(false);
    expect(validFix(24, 121, -1)).toBe(false);
    expect(validFix(24, 121, Number.POSITIVE_INFINITY)).toBe(false);
  });
});
