import { describe, expect, it } from 'vitest';
import { visibleTickDue } from './useSatellites';

describe('visibleTickDue', () => {
  it('a visibility tick runs only when the last run is at least one period old', () => {
    expect(visibleTickDue(null, 0, 10_000)).toBe(true);
    expect(visibleTickDue(5_000, 14_999, 10_000)).toBe(false);
    expect(visibleTickDue(5_000, 15_000, 10_000)).toBe(true);
  });
});
