// KML export of pins, azimuth line and stand-line segments for viewing in Google Earth.
import type { LatLon, Site, StandStatus } from '../types';

export interface KmlInput {
  title: string;
  camera?: Site & { name: string };
  landmark?: Site & { name: string };
  azimuthLine?: LatLon[];
  standSegments?: { status: StandStatus; coords: LatLon[] }[];
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const ll = (p: LatLon) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;

// KML colors are aabbggrr.
const STYLES: Record<string, { color: string; width: number }> = {
  azimuth: { color: 'ff00d7ff', width: 3 },
  'stand-match': { color: 'ff00ff66', width: 6 },
  'stand-visible': { color: 'ffffcc66', width: 2 },
  'stand-blocked': { color: 'ff888888', width: 2 },
  'stand-noData': { color: 'ff3333ff', width: 2 },
};

const STATUS_LABEL: Record<StandStatus, string> = {
  match: '站位線：角度吻合',
  visible: '站位線：可見但角度不吻合',
  blocked: '站位線：視線被地形遮蔽',
  noData: '站位線：無地形資料',
};

function point(name: string, s: Site): string {
  return `<Placemark><name>${esc(name)}</name><Point><coordinates>${ll(s)},${Math.round(s.elevationM)}</coordinates></Point></Placemark>`;
}

function line(name: string, style: string, coords: LatLon[]): string {
  return `<Placemark><name>${esc(name)}</name><styleUrl>#${style}</styleUrl><LineString><tessellate>1</tessellate><altitudeMode>clampToGround</altitudeMode><coordinates>${coords.map(ll).join(' ')}</coordinates></LineString></Placemark>`;
}

export function buildKml(input: KmlInput): string {
  const parts: string[] = [];
  for (const [id, s] of Object.entries(STYLES)) {
    parts.push(`<Style id="${id}"><LineStyle><color>${s.color}</color><width>${s.width}</width></LineStyle></Style>`);
  }
  if (input.camera) parts.push(point(input.camera.name, input.camera));
  if (input.landmark) parts.push(point(input.landmark.name, input.landmark));
  if (input.azimuthLine && input.azimuthLine.length > 1) parts.push(line('方位線', 'azimuth', input.azimuthLine));
  for (const seg of input.standSegments ?? []) {
    if (seg.coords.length > 1) parts.push(line(STATUS_LABEL[seg.status], `stand-${seg.status}`, seg.coords));
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(input.title)}</name>${parts.join('')}</Document></kml>\n`;
}
