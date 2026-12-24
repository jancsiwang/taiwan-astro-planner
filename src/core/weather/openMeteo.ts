// Hourly cloud cover from the Open-Meteo forecast API: URL, response validation, the hours of one
// night, and a client that asks at most once per rounded position per hour and never retries on its own.
import type { LatLon } from '../types';

/** Request timeout, ms. */
export const OPEN_METEO_TIMEOUT_MS = 10_000;
/** A successful forecast for a rounded position is reused for this long, ms (1 h). */
export const OPEN_METEO_CACHE_MS = 3_600_000;
export const FORECAST_DAYS = 16;
/** Most hours a valid response can hold (16 days × 24). */
export const MAX_HOURS = FORECAST_DAYS * 24;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** 2 decimals (about 1 km): the model grid is 9 km or coarser, and the exact spot is not sent. */
export function roundCoord(x: number): number {
  const r = Math.round(x * 100) / 100;
  return r === 0 ? 0 : r;
}

export function cloudForecastUrl(pos: LatLon): string {
  const lat = roundCoord(pos.lat).toFixed(2);
  const lon = roundCoord(pos.lon).toFixed(2);
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high&forecast_days=${FORECAST_DAYS}&timeformat=unixtime`
  );
}

export interface CloudForecast {
  /** Start of each hour, unix time in s. */
  times: number[];
  /** Cloud cover, %; null where the model has no value. */
  total: (number | null)[];
  low: (number | null)[];
  mid: (number | null)[];
  high: (number | null)[];
}

const LAYERS = { total: 'cloud_cover', low: 'cloud_cover_low', mid: 'cloud_cover_mid', high: 'cloud_cover_high' } as const;

const isCover = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100);

/** The forecast, or null if any part of the response is not as expected (nothing partial is shown). */
export function parseCloudForecast(raw: unknown): CloudForecast | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const hourly = (raw as Record<string, unknown>).hourly;
  if (typeof hourly !== 'object' || hourly === null || Array.isArray(hourly)) return null;
  const h = hourly as Record<string, unknown>;
  const times = h.time;
  if (!Array.isArray(times) || times.length === 0 || times.length > MAX_HOURS) return null;
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (typeof t !== 'number' || !Number.isInteger(t) || (i > 0 && t <= times[i - 1])) return null;
  }
  const out: Partial<CloudForecast> = { times: times as number[] };
  for (const [key, name] of Object.entries(LAYERS) as [keyof typeof LAYERS, string][]) {
    const a = h[name];
    if (!Array.isArray(a) || a.length !== times.length || !a.every(isCover)) return null;
    out[key] = a as (number | null)[];
  }
  return out as CloudForecast;
}

/** The night of `first` and the next 15 nights, as YYYY-MM-DD. */
export function forecastWindow(first: string): { first: string; last: string } {
  const [y, m, d] = first.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1, d) + (FORECAST_DAYS - 1) * DAY_MS).toISOString().slice(0, 10);
  return { first, last };
}

/**
 * Nights (UTC+8 dates) a forecast fetched at `now` covers. Without a time zone Open-Meteo returns days from 00:00 UTC
 * of the current UTC date, and the night of UTC+8 date N (N 10:00Z to N 22:00Z) lies inside UTC day N; so the
 * window starts at the UTC date, which is the day before the UTC+8 date from 00:00 to 08:00 UTC+8.
 */
export function cloudWindowAt(now: Date): { first: string; last: string } {
  return forecastWindow(now.toISOString().slice(0, 10));
}

export interface CloudHour {
  /** Start of the hour. */
  time: Date;
  total: number | null;
  low: number | null;
  mid: number | null;
  high: number | null;
}

/**
 * The whole hours from sunset to the next sunrise (18:00 to 06:00 UTC+8 when either is missing), each with the
 * forecast for that hour, or nulls where the forecast has none. `noon` is 12:00 UTC+8 of the night's date.
 */
export function nightHours(f: CloudForecast | null, sunset: Date | null, sunrise: Date | null, noon: Date): CloudHour[] {
  const from = sunset && sunrise ? Math.ceil(sunset.getTime() / HOUR_MS) * HOUR_MS : noon.getTime() + 6 * HOUR_MS;
  const to = sunset && sunrise ? Math.floor(sunrise.getTime() / HOUR_MS) * HOUR_MS : noon.getTime() + 18 * HOUR_MS;
  const index = new Map(f?.times.map((t, i) => [t * 1000, i]));
  const hours: CloudHour[] = [];
  for (let t = from; t <= to; t += HOUR_MS) {
    const i = index.get(t);
    hours.push(
      f && i !== undefined
        ? { time: new Date(t), total: f.total[i], low: f.low[i], mid: f.mid[i], high: f.high[i] }
        : { time: new Date(t), total: null, low: null, mid: null, high: null },
    );
  }
  return hours;
}

export type CloudResult = { ok: true; data: CloudForecast; fetchedAt: number } | { ok: false; error: string };

export function createCloudClient(deps: { fetchFn: typeof fetch; now: () => number; timeoutMs?: number }) {
  const timeoutMs = deps.timeoutMs ?? OPEN_METEO_TIMEOUT_MS;
  const cache = new Map<string, { data: CloudForecast; fetchedAt: number }>();
  const inFlight = new Map<string, Promise<CloudResult>>();

  async function download(url: string): Promise<CloudResult> {
    const signal = AbortSignal.timeout(timeoutMs);
    const timedOut: CloudResult = { ok: false, error: `Open-Meteo 在 ${timeoutMs / 1000} s 內沒有回應` };
    let res: Response;
    try {
      res = await deps.fetchFn(url, { signal });
    } catch {
      return signal.aborted ? timedOut : { ok: false, error: '無法連線到 Open-Meteo' };
    }
    if (!res.ok) return { ok: false, error: `Open-Meteo 回應 HTTP ${res.status}` };
    let raw: unknown;
    try {
      raw = await res.json();
    } catch {
      return signal.aborted ? timedOut : { ok: false, error: 'Open-Meteo 回傳的資料格式不符' };
    }
    const data = parseCloudForecast(raw);
    return data ? { ok: true, data, fetchedAt: deps.now() } : { ok: false, error: 'Open-Meteo 回傳的資料格式不符' };
  }

  return {
    /** The cached forecast for pos if under 1 h old, else one request (shared by concurrent callers). Failures are not kept. */
    get(pos: LatLon): Promise<CloudResult> {
      const url = cloudForecastUrl(pos);
      const hit = cache.get(url);
      if (hit && deps.now() - hit.fetchedAt <= OPEN_METEO_CACHE_MS) return Promise.resolve({ ok: true, ...hit });
      const pending = inFlight.get(url);
      if (pending) return pending;
      const p = download(url).then((r) => {
        inFlight.delete(url);
        if (r.ok) cache.set(url, { data: r.data, fetchedAt: r.fetchedAt });
        return r;
      });
      inFlight.set(url, p);
      return p;
    },
  };
}
