// Links that open the same place in Google Maps, Street View and Google Earth.
// Maps and Street View use the documented Maps URLs (api=1). The Earth web URL is undocumented.
import type { LatLon } from '../types';

const coord = (p: LatLon) => `${p.lat.toFixed(5)}%2C${p.lon.toFixed(5)}`;
const norm360 = (deg: number) => ((deg % 360) + 360) % 360;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const STREET_VIEW_FOV_DEG = 80;
const EARTH_FOV_DEG = 60;

export function googleMapsUrl(p: LatLon): string {
  return `https://www.google.com/maps/search/?api=1&query=${coord(p)}`;
}

export function streetViewUrl(p: LatLon, headingDeg: number, pitchDeg: number): string {
  const heading = norm360(headingDeg).toFixed(1);
  const pitch = clamp(pitchDeg, -90, 90).toFixed(1);
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${coord(p)}&heading=${heading}&pitch=${pitch}&fov=${STREET_VIEW_FOV_DEG}`;
}

/** Camera at altitudeM above sea level looking along headingDeg; Earth's tilt 90 = horizontal. */
export function googleEarthUrl(p: LatLon, altitudeM: number, headingDeg: number, pitchDeg: number): string {
  const tilt = clamp(90 + pitchDeg, 0, 180).toFixed(1);
  return `https://earth.google.com/web/@${p.lat.toFixed(5)},${p.lon.toFixed(5)},${Math.round(altitudeM)}a,0d,${EARTH_FOV_DEG}y,${norm360(headingDeg).toFixed(1)}h,${tilt}t,0r`;
}
