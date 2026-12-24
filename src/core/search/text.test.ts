import { describe, expect, it } from 'vitest';
import type { Landmark } from '../../data/landmarkTypes';
import { normalizeZh, parseCoordinates, searchLandmarks } from './text';

const lm = (id: string, name: string): Landmark => ({
  id, name, type: 'peak', lat: 24, lon: 121, elevationM: 3000, towerHeightM: null, lightHeightM: null, note: '', sources: [], confidence: 'high',
});
const LIST = [lm('a', '北合歡山'), lm('b', '合歡山主峰'), lm('c', '合歡山東峰'), lm('d', '臺灣燈塔測試'), lm('e', '玉山主峰')];

describe('normalizeZh', () => {
  it('folds 臺 to 台, full-width to half-width, spaces and case', () => {
    expect(normalizeZh(' 臺灣 ＡＢ１ ')).toBe('台灣ab1');
  });
});

describe('parseCoordinates', () => {
  it('parses a decimal pair with a full-width comma', () => {
    expect(parseCoordinates('24.1425，121.27111')).toEqual({ lat: 24.1425, lon: 121.27111 });
  });

  it('parses a decimal pair separated by spaces', () => {
    expect(parseCoordinates('24.1425 121.27111')).toEqual({ lat: 24.1425, lon: 121.27111 });
  });

  it("parses Google's DMS format", () => {
    const p = parseCoordinates(`24°08'33.0"N 121°16'16.0"E`)!;
    expect(p.lat).toBeCloseTo(24.1425, 5);
    expect(p.lon).toBeCloseTo(121.271111, 5);
  });

  it('rejects text and out-of-range values', () => {
    expect(parseCoordinates('合歡山')).toBeNull();
    expect(parseCoordinates('95, 121')).toBeNull();
    expect(parseCoordinates('24, 200')).toBeNull();
  });
});

describe('searchLandmarks', () => {
  it('treats 臺 and 台 the same', () => {
    expect(searchLandmarks('台灣', LIST).map((l) => l.id)).toEqual(['d']);
    expect(searchLandmarks('臺灣', LIST).map((l) => l.id)).toEqual(['d']);
  });

  it('ranks prefix matches before substring matches', () => {
    expect(searchLandmarks('合歡', LIST).map((l) => l.id)).toEqual(['b', 'c', 'a']);
  });

  it('returns nothing for an empty query', () => {
    expect(searchLandmarks('  ', LIST)).toEqual([]);
  });
});
