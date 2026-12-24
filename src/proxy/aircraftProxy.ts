// Local aircraft proxy for the Vite dev and preview servers. Browsers cannot call the
// ADS-B APIs directly (no CORS headers), so Vite forwards exactly two fixed routes. It is not an open proxy:
// only GET without a body, only from the app's own pages, only a numeric centre and radius, one fixed upstream
// host and path per route, and no browser headers (cookies, referer, origin, language) go upstream; upstream
// cookies do not come back.
import type { IncomingHttpHeaders } from 'node:http';
import type { ProxyOptions } from 'vite';
import { PROXY_MARK_HEADER } from '../core/aircraft/feed';

export const AIRCRAFT_PROXY_PREFIX = '/api/aircraft';

export const AIRCRAFT_SOURCES = {
  'adsb-lol': { target: 'https://api.adsb.lol', path: (lat: string, lon: string, r: number) => `/v2/point/${lat}/${lon}/${r}` },
  'adsb-fi': { target: 'https://opendata.adsb.fi', path: (lat: string, lon: string, r: number) => `/api/v3/lat/${lat}/lon/${lon}/dist/${r}` },
} as const;
export type AircraftSource = keyof typeof AIRCRAFT_SOURCES;

/** Centre to at most 0.01° (what the client sends), radius in whole nautical miles. */
const PATH_RE = /^\/api\/aircraft\/(adsb-lol|adsb-fi)\/(-?\d{1,3}(?:\.\d{1,2})?)\/(-?\d{1,3}(?:\.\d{1,2})?)\/(\d{1,3})$/;
const MAX_RADIUS_NM = 250;
/** Upstream must answer within this, ms; otherwise Vite answers 502. */
const UPSTREAM_TIMEOUT_MS = 10_000;
const FORWARDED_HEADERS = new Set(['host', 'accept', 'user-agent']);

export function upstreamPath(source: AircraftSource, url: string | undefined, method: string | undefined): string | null {
  if (method !== 'GET' || !url) return null;
  const m = PATH_RE.exec(url);
  if (!m || m[1] !== source) return null;
  const lat = Number(m[2]);
  const lon = Number(m[3]);
  const r = Number(m[4]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || r < 1 || r > MAX_RADIUS_NM) return null;
  return AIRCRAFT_SOURCES[source].path(String(lat), String(lon), r);
}

/**
 * A body on a GET is piped upstream without framing, so its bytes would arrive there as a second, arbitrary
 * request; Expect also skips the proxyReq header cleaning. Any sign of a body is refused.
 */
function announcesBody(h: IncomingHttpHeaders): boolean {
  const len = h['content-length'];
  return (len !== undefined && len !== '0') || h['transfer-encoding'] !== undefined || h.expect !== undefined;
}

/** Browsers send Sec-Fetch-Site; only the app's own pages (same-origin) or a typed address (none) may use the proxy. */
function fromAnotherSite(h: IncomingHttpHeaders): boolean {
  const site = h['sec-fetch-site'];
  return site !== undefined && site !== 'same-origin' && site !== 'none';
}

export function cleanProxyRequest(req: { getHeaderNames(): string[]; removeHeader(name: string): void; setHeader(name: string, value: string): void }): void {
  for (const name of req.getHeaderNames()) if (!FORWARDED_HEADERS.has(name.toLowerCase())) req.removeHeader(name);
  req.setHeader('accept', 'application/json');
  // Generic client name: no project, user or browser details go upstream.
  req.setHeader('user-agent', 'local-dev-proxy');
}

export function cleanProxyResponse(res: { headers: Record<string, unknown> }): void {
  delete res.headers['set-cookie'];
  // Lets the client tell an upstream 404 or HTML page from "no proxy here" (static hosting).
  res.headers[PROXY_MARK_HEADER] = '1';
}

export function aircraftProxyConfig(): Record<string, ProxyOptions> {
  const out: Record<string, ProxyOptions> = {};
  for (const source of Object.keys(AIRCRAFT_SOURCES) as AircraftSource[]) {
    out[`${AIRCRAFT_PROXY_PREFIX}/${source}/`] = {
      target: AIRCRAFT_SOURCES[source].target,
      changeOrigin: true,
      secure: true,
      timeout: UPSTREAM_TIMEOUT_MS,
      proxyTimeout: UPSTREAM_TIMEOUT_MS,
      // false makes Vite answer 404 itself, so a rejected request never reaches the upstream.
      bypass: (req) =>
        upstreamPath(source, req.url, req.method) === null || announcesBody(req.headers) || fromAnotherSite(req.headers) ? false : undefined,
      rewrite: (url) => upstreamPath(source, url, 'GET') ?? '/',
      configure: (proxy) => {
        proxy.on('proxyReq', (proxyReq) => cleanProxyRequest(proxyReq));
        proxy.on('proxyRes', (proxyRes) => cleanProxyResponse(proxyRes));
      },
    };
  }
  return out;
}
