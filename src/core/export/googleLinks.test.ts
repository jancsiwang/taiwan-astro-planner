import { describe, expect, it } from 'vitest';
import { googleEarthUrl, googleMapsUrl, streetViewUrl } from './googleLinks';

// Formats verified in a browser on 20261210.
describe('Google links', () => {
  it('Maps search URL (official Maps URLs, api=1)', () => {
    expect(googleMapsUrl({ lat: 24.1425, lon: 121.27111 })).toBe(
      'https://www.google.com/maps/search/?api=1&query=24.14250%2C121.27111',
    );
  });

  it('Street View URL with heading and pitch', () => {
    expect(streetViewUrl({ lat: 24.13711, lon: 121.27614 }, 330, 5)).toBe(
      'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=24.13711%2C121.27614&heading=330.0&pitch=5.0&fov=80',
    );
  });

  it('normalises heading to [0, 360) and clamps pitch to [-90, 90]', () => {
    expect(streetViewUrl({ lat: 24, lon: 121 }, -30, 120)).toContain('&heading=330.0&pitch=90.0&');
  });

  it('Google Earth web URL (unofficial format): tilt = 90 + pitch', () => {
    expect(googleEarthUrl({ lat: 24.13711, lon: 121.27614 }, 3277, 330, 2)).toBe(
      'https://earth.google.com/web/@24.13711,121.27614,3277a,0d,60y,330.0h,92.0t,0r',
    );
  });
});
