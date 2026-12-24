import { describe, expect, it } from 'vitest';
import { addMinutes, clampDateRange, formatTw, formatTwTime, twDateString, twNoonUtc } from './time';

describe('UTC+8 formatting', () => {
  it('formats a UTC instant as Taiwan local date, weekday and time', () => {
    // 2027-05-01T19:04Z is 2027-05-02 03:04 in UTC+8, a Sunday.
    expect(formatTw(new Date('2027-05-01T19:04:00Z'))).toBe('2027/05/02（日）03:04');
  });

  it('formats only the time of day, rounded to the nearest minute like CWA tables', () => {
    expect(formatTwTime(new Date('2027-05-01T19:04:29Z'))).toBe('03:04');
    expect(formatTwTime(new Date('2027-05-01T19:04:59Z'))).toBe('03:05');
  });

  it('rounds before formatting, so 23:59:45 shows as 00:00 of the next day', () => {
    expect(formatTw(new Date('2027-05-02T15:59:45Z'))).toBe('2027/05/03（一）00:00');
  });

  it('gives the Taiwan calendar date across the UTC midnight boundary', () => {
    expect(twDateString(new Date('2027-05-01T16:00:00Z'))).toBe('2027-05-02');
    expect(twDateString(new Date('2027-05-01T15:59:59Z'))).toBe('2027-05-01');
  });

  it('returns 12:00 UTC+8 of a Taiwan date as a UTC instant', () => {
    expect(twNoonUtc('2027-05-02').toISOString()).toBe('2027-05-02T04:00:00.000Z');
  });

  it('adds minutes', () => {
    expect(addMinutes(new Date('2027-05-02T04:00:00Z'), 90).toISOString()).toBe('2027-05-02T05:30:00.000Z');
  });
});

describe('clampDateRange', () => {
  it('swaps an inverted range', () => {
    expect(clampDateRange('2027-06-01', '2027-05-01')).toEqual({ from: '2027-05-01', to: '2027-06-01', clamped: false });
  });

  it('limits the range to maxDays (default 366 days)', () => {
    expect(clampDateRange('2027-01-01', '2029-01-01')).toEqual({ from: '2027-01-01', to: '2028-01-02', clamped: true });
  });

  it('keeps a valid range unchanged', () => {
    expect(clampDateRange('2027-05-01', '2027-05-03')).toEqual({ from: '2027-05-01', to: '2027-05-03', clamped: false });
  });

  it('rejects an empty or invalid date (a cleared <input type="date"> gives "")', () => {
    expect(clampDateRange('2027-01-01', '')).toBeNull();
    expect(clampDateRange('', '2027-01-01')).toBeNull();
    expect(clampDateRange('2027-02-30', '2027-03-01')).toBeNull();
  });
});
