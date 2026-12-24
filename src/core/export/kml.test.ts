import { describe, expect, it } from 'vitest';
import { buildKml } from './kml';

describe('buildKml', () => {
  const kml = buildKml({
    title: 'A&B 計畫',
    camera: { name: '拍攝點', lat: 24.13711, lon: 121.27614, elevationM: 3275 },
    landmark: { name: '合歡山主峰', lat: 24.1425, lon: 121.27111, elevationM: 3417 },
    azimuthLine: [
      { lat: 24.13711, lon: 121.27614 },
      { lat: 24.2, lon: 121.2 },
    ],
    standSegments: [
      { status: 'match', coords: [{ lat: 24.1425, lon: 121.27111 }, { lat: 24.13, lon: 121.28 }] },
      { status: 'blocked', coords: [{ lat: 24.13, lon: 121.28 }, { lat: 24.12, lon: 121.29 }] },
    ],
  });

  it('is a KML 2.2 document', () => {
    expect(kml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(kml).toContain('<kml xmlns="http://www.opengis.net/kml/2.2">');
  });

  it('escapes XML special characters in names', () => {
    expect(kml).toContain('<name>A&amp;B 計畫</name>');
  });

  it('writes points as lon,lat,alt', () => {
    expect(kml).toContain('<coordinates>121.27111,24.14250,3417</coordinates>');
    expect(kml).toContain('<coordinates>121.27614,24.13711,3275</coordinates>');
  });

  it('clamps lines to the ground and styles stand segments by status', () => {
    expect(kml).toContain('<altitudeMode>clampToGround</altitudeMode>');
    expect(kml).toContain('<styleUrl>#stand-blocked</styleUrl>');
    expect(kml).toContain('<Style id="stand-blocked">');
    expect(kml).toContain('<styleUrl>#stand-match</styleUrl>');
  });
});
