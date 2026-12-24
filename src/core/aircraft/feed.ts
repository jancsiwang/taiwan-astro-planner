// Aircraft around a point through the local proxy: adsb.lol first, adsb.fi when adsb.lol answers
// 429 or fails. At most one request in flight; a failing source is paused, never retried faster.
import { formatTw } from '../time';
import type { LatLon } from '../types';
import { parseAdsbResponse, radiusNmFromKm, STALE_POSITION_S, type Aircraft } from './adsb';

export type AircraftSource = 'adsb-lol' | 'adsb-fi';
const ORDER: AircraftSource[] = ['adsb-lol', 'adsb-fi'];
export const SOURCE_NAME: Record<AircraftSource, string> = { 'adsb-lol': 'adsb.lol', 'adsb-fi': 'adsb.fi' };
/** Pause after a 429 without Retry-After, ms. */
const DEFAULT_RATE_LIMIT_PAUSE_MS = 3_600_000;
const MAX_RATE_LIMIT_PAUSE_MS = 86_400_000;
/** Pause after any other upstream failure, ms. */
const FAILURE_PAUSE_MS = 60_000;

export const PROXY_UNAVAILABLE_MESSAGE = '需要本機轉送，目前無法取得資料';
/** Set by the local proxy (src/proxy/aircraftProxy.ts) on every response it relays from an upstream. */
export const PROXY_MARK_HEADER = 'x-aircraft-proxy';

export type FeedFailureReason = 'proxyUnavailable' | 'upstream' | 'busy' | 'cancelled';
export type FeedResult =
  | { ok: true; source: AircraftSource; aircraft: Aircraft[]; rejected: number; fetchedAt: number }
  | { ok: false; reason: FeedFailureReason; message: string };

const CANCELLED: FeedResult = { ok: false, reason: 'cancelled', message: '已停止' };

type Attempt =
  | { kind: 'ok'; aircraft: Aircraft[]; rejected: number }
  | { kind: 'cancelled' }
  | { kind: 'proxyUnavailable' }
  | { kind: 'rateLimited'; pauseMs: number }
  | { kind: 'failed'; detail: string };

function retryAfterMs(h: string | null, now: number): number {
  if (h === null) return DEFAULT_RATE_LIMIT_PAUSE_MS;
  const s = Number(h);
  const ms = h.trim() !== '' && Number.isFinite(s) ? s * 1000 : Date.parse(h) - now;
  return Number.isFinite(ms) ? Math.min(MAX_RATE_LIMIT_PAUSE_MS, Math.max(0, ms)) : DEFAULT_RATE_LIMIT_PAUSE_MS;
}

async function attempt(fetchFn: typeof fetch, url: string, now: number, signal: AbortSignal | undefined): Promise<Attempt> {
  let res: Response;
  try {
    res = await fetchFn(url, { signal });
  } catch {
    if (signal?.aborted) return { kind: 'cancelled' };
    return { kind: 'proxyUnavailable' }; // the page's own server did not answer
  }
  // Only the proxy marks its responses; an unmarked 404 or HTML page comes from a server without one.
  const proxied = res.headers.get(PROXY_MARK_HEADER) === '1';
  if (res.status === 404) return proxied ? { kind: 'failed', detail: 'HTTP 404' } : { kind: 'proxyUnavailable' };
  if (res.status === 429) return { kind: 'rateLimited', pauseMs: retryAfterMs(res.headers.get('retry-after'), now) };
  if (!res.ok) return { kind: 'failed', detail: `HTTP ${res.status}` };
  // Static hosting answers unknown paths with the app's HTML page.
  if (!(res.headers.get('content-type') ?? '').includes('json')) return proxied ? { kind: 'failed', detail: '回傳格式不符' } : { kind: 'proxyUnavailable' };
  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    return { kind: 'failed', detail: '回傳內容無法讀取' };
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { ac?: unknown }).ac)) return { kind: 'failed', detail: '回傳格式不符' };
  const p = parseAdsbResponse(raw);
  return { kind: 'ok', aircraft: p.aircraft, rejected: p.rejected };
}

/**
 * The list to keep on screen after a failed update: the last one only while its positions are at most
 * STALE_POSITION_S old, so frozen aircraft and their in-frame flags do not linger on the map.
 */
export function keepAfterFailure<T extends { fetchedAt: number }>(prev: T | null, reason: FeedFailureReason, nowMs: number): T | null {
  if (!prev || reason === 'proxyUnavailable') return null;
  return nowMs - prev.fetchedAt <= STALE_POSITION_S * 1000 ? prev : null;
}

export function createAircraftFeed(deps: { fetchFn: typeof fetch; now: () => number }): {
  /** Aborting the signal stops the call: the request in flight is cancelled and no further source is tried. */
  fetchAround(center: LatLon, radiusKm: number, signal?: AbortSignal): Promise<FeedResult>;
} {
  const pausedUntil: Record<AircraftSource, number> = { 'adsb-lol': 0, 'adsb-fi': 0 };
  let current: { signal?: AbortSignal; settled: Promise<void> } | null = null;

  return {
    async fetchAround(center, radiusKm, signal) {
      // A cancelled call ends within moments; a new call waits for it rather than being refused as busy.
      while (current?.signal?.aborted) await current.settled;
      if (current) return { ok: false, reason: 'busy', message: '上一次請求尚未完成' };
      if (signal?.aborted) return CANCELLED;
      let release!: () => void;
      current = { signal, settled: new Promise<void>((r) => (release = r)) };
      try {
        // Only the centre (to 0.01°, about 1 km) and the radius leave the browser.
        const lat = Math.min(90, Math.max(-90, center.lat)).toFixed(2);
        const lon = ((((center.lon + 180) % 360) + 360) % 360 - 180).toFixed(2);
        const r = radiusNmFromKm(radiusKm);
        const failures: string[] = [];
        for (const source of ORDER) {
          if (signal?.aborted) return CANCELLED;
          const t = deps.now();
          if (pausedUntil[source] > t) {
            failures.push(`${SOURCE_NAME[source]} 暫停使用到 ${formatTw(new Date(pausedUntil[source]))}`);
            continue;
          }
          const a = await attempt(deps.fetchFn, `/api/aircraft/${source}/${lat}/${lon}/${r}`, t, signal);
          // A stop by the user is not a failure of the source: nothing is paused.
          if (a.kind === 'cancelled' || signal?.aborted) return CANCELLED;
          if (a.kind === 'ok') return { ok: true, source, aircraft: a.aircraft, rejected: a.rejected, fetchedAt: deps.now() };
          if (a.kind === 'proxyUnavailable') return { ok: false, reason: 'proxyUnavailable', message: PROXY_UNAVAILABLE_MESSAGE };
          if (a.kind === 'rateLimited') {
            pausedUntil[source] = t + a.pauseMs;
            failures.push(`${SOURCE_NAME[source]} 要求稍後再試`);
          } else {
            pausedUntil[source] = t + FAILURE_PAUSE_MS;
            failures.push(`${SOURCE_NAME[source]} ${a.detail}`);
          }
        }
        return { ok: false, reason: 'upstream', message: failures.join('；') };
      } finally {
        current = null;
        release();
      }
    },
  };
}
