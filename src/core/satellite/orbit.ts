// Satellite orbits from CelesTrak GP records, propagated locally with SGP4 (satellite.js).
import {
  degreesToRadians,
  ecfToLookAngles,
  eciToEcf,
  eciToGeodetic,
  gstime,
  jday,
  json2satrec,
  propagate,
  shadowFraction,
  sunPos,
  type OMMJsonObject,
  type SatRec,
} from './sgp4';
import type { LatLon, Site } from '../types';

export interface Satellite {
  noradId: number;
  name: string;
  epoch: Date;
  satrec: SatRec;
}

export interface SatView {
  /** Degrees clockwise from true north, 0..360. */
  azimuthDeg: number;
  /** Geometric elevation (no refraction), degrees. */
  altitudeDeg: number;
  rangeKm: number;
  /** Sun centre outside Earth's limb as seen from the satellite (shadowFraction < 0.5). */
  sunlit: boolean;
  subpoint: LatLon;
  heightKm: number;
}

const R2D = 180 / Math.PI;
/** Fraction of the solar disc hidden by Earth above which the satellite counts as in shadow. */
const SHADOW_THRESHOLD = 0.5;

/** Record fields the orbit needs as finite numbers. */
export const NUMERIC_FIELDS = [
  'NORAD_CAT_ID',
  'MEAN_MOTION',
  'ECCENTRICITY',
  'INCLINATION',
  'RA_OF_ASC_NODE',
  'ARG_OF_PERICENTER',
  'MEAN_ANOMALY',
  'BSTAR',
  'MEAN_MOTION_DOT',
  'MEAN_MOTION_DDOT',
] as const;

/** CelesTrak EPOCH is UTC without a zone designator. */
function parseEpoch(s: unknown): Date | null {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) return null;
  const d = new Date(`${s}Z`);
  return Number.isFinite(d.getTime()) ? d : null;
}

function toSatellite(item: unknown): Satellite | null {
  if (!item || typeof item !== 'object') return null;
  const o = item as Record<string, unknown>;
  if (typeof o.OBJECT_NAME !== 'string' || typeof o.OBJECT_ID !== 'string') return null;
  if (!NUMERIC_FIELDS.every((k) => typeof o[k] === 'number' && Number.isFinite(o[k]))) return null;
  const epoch = parseEpoch(o.EPOCH);
  if (!epoch) return null;
  try {
    const satrec = json2satrec(o as unknown as OMMJsonObject);
    if (satrec.error !== 0) return null;
    return { noradId: o.NORAD_CAT_ID as number, name: o.OBJECT_NAME.trim(), epoch, satrec };
  } catch {
    return null;
  }
}

/** Validates CelesTrak GP records (parseGpCsv, or cached ones); malformed entries are counted, never propagated. */
export function parseOmmList(raw: unknown): { sats: Satellite[]; rejected: number } {
  if (!Array.isArray(raw)) return { sats: [], rejected: 0 };
  const sats: Satellite[] = [];
  let rejected = 0;
  for (const item of raw) {
    const s = toSatellite(item);
    if (s) sats.push(s);
    else rejected++;
  }
  return { sats, rejected };
}

function normLon(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

export function observeSatellite(sat: Satellite, site: Site, t: Date): SatView | null {
  const pv = propagate(sat.satrec, t);
  if (!pv || !pv.position || !Number.isFinite(pv.position.x)) return null;
  const gmst = gstime(t);
  const observer = { latitude: degreesToRadians(site.lat), longitude: degreesToRadians(site.lon), height: site.elevationM / 1000 };
  const look = ecfToLookAngles(observer, eciToEcf(pv.position, gmst));
  const geo = eciToGeodetic(pv.position, gmst);
  const shadow = shadowFraction(sunPos(jday(t)).rsun, pv.position);
  return {
    azimuthDeg: ((look.azimuth * R2D) % 360 + 360) % 360,
    altitudeDeg: look.elevation * R2D,
    rangeKm: look.rangeSat,
    sunlit: shadow < SHADOW_THRESHOLD,
    subpoint: { lat: geo.latitude * R2D, lon: normLon(geo.longitude * R2D) },
    heightKm: geo.height,
  };
}

/** Sub-satellite points from `from` to `to` every stepS s, split where the track crosses ±180° longitude. */
export function groundTrack(sat: Satellite, from: Date, to: Date, stepS: number): LatLon[][] {
  const segs: LatLon[][] = [];
  let cur: LatLon[] = [];
  for (let ms = from.getTime(); ms <= to.getTime(); ms += stepS * 1000) {
    const t = new Date(ms);
    const pv = propagate(sat.satrec, t);
    if (!pv || !pv.position) continue;
    const geo = eciToGeodetic(pv.position, gstime(t));
    const p = { lat: geo.latitude * R2D, lon: normLon(geo.longitude * R2D) };
    const prev = cur[cur.length - 1];
    if (prev && Math.abs(p.lon - prev.lon) > 180) {
      segs.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) segs.push(cur);
  return segs;
}
