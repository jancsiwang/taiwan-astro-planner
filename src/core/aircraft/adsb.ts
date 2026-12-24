// ADS-B responses from adsb.lol (/v2/point) and adsb.fi (/v3), both in the ADSBExchange v2 format.
// Everything is validated: the data comes from a third party through the local proxy.
import type { LatLon } from '../types';

/** International foot, nautical mile and knot. */
export const FT_TO_M = 0.3048;
export const NM_TO_M = 1852;
export const KT_TO_MS = 1852 / 3600;
/** Positions older than this are dropped, s. */
export const STALE_POSITION_S = 60;
/** The upstream APIs accept whole nautical miles up to 250. */
export const MAX_RADIUS_NM = 250;

const ALT_MIN_FT = -2_000;
const ALT_MAX_FT = 70_000;
const GS_MAX_KT = 1_000;
const HEX_RE = /^~?[0-9a-f]{6}$/i;
const CALLSIGN_RE = /^[A-Z0-9 -]{1,8}$/i;

export interface Aircraft {
  /** ICAO 24-bit address (a leading "~" marks a non-ICAO TIS-B id). */
  hex: string;
  /** Trimmed flight callsign, '' when absent. */
  callsign: string;
  pos: LatLon;
  /** Metres; geometric (GNSS) altitude when sent, else barometric. Null on the ground or when unknown. */
  altitudeM: number | null;
  altitudeKind: 'geometric' | 'baro' | 'ground' | 'unknown';
  /** Track over ground, degrees clockwise from true north. */
  trackDeg: number | null;
  groundSpeedMs: number | null;
}

export function radiusNmFromKm(km: number): number {
  const nm = Math.round((km * 1000) / NM_TO_M);
  return Number.isFinite(nm) ? Math.min(MAX_RADIUS_NM, Math.max(1, nm)) : 1;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const altFt = (v: unknown) => (finite(v) && v >= ALT_MIN_FT && v <= ALT_MAX_FT ? v : null);

function toAircraft(item: unknown): Aircraft | null {
  if (!item || typeof item !== 'object') return null;
  const o = item as Record<string, unknown>;
  if (typeof o.hex !== 'string' || !HEX_RE.test(o.hex)) return null;
  if (!finite(o.lat) || !finite(o.lon) || Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) return null;
  if (o.seen_pos !== undefined && !(finite(o.seen_pos) && o.seen_pos >= 0 && o.seen_pos <= STALE_POSITION_S)) return null;

  const geom = altFt(o.alt_geom);
  const baro = altFt(o.alt_baro);
  const [altitudeKind, ft]: [Aircraft['altitudeKind'], number | null] =
    o.alt_baro === 'ground' ? ['ground', null] : geom !== null ? ['geometric', geom] : baro !== null ? ['baro', baro] : ['unknown', null];
  const flight = typeof o.flight === 'string' ? o.flight.trim() : '';
  return {
    hex: o.hex.toLowerCase(),
    callsign: CALLSIGN_RE.test(flight) ? flight : '',
    pos: { lat: o.lat, lon: o.lon },
    altitudeM: ft === null ? null : ft * FT_TO_M,
    altitudeKind,
    trackDeg: finite(o.track) && o.track >= 0 && o.track <= 360 ? o.track % 360 : null,
    groundSpeedMs: finite(o.gs) && o.gs >= 0 && o.gs <= GS_MAX_KT ? o.gs * KT_TO_MS : null,
  };
}

export function parseAdsbResponse(raw: unknown): { aircraft: Aircraft[]; rejected: number; nowMs: number | null } {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { ac?: unknown }).ac)) return { aircraft: [], rejected: 0, nowMs: null };
  const r = raw as { ac: unknown[]; now?: unknown };
  const aircraft: Aircraft[] = [];
  let rejected = 0;
  for (const item of r.ac) {
    const a = toAircraft(item);
    if (a) aircraft.push(a);
    else rejected++;
  }
  return { aircraft, rejected, nowMs: finite(r.now) ? r.now : null };
}
