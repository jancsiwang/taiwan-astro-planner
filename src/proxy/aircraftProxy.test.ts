import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { PROXY_MARK_HEADER } from '../core/aircraft/feed';
import { aircraftProxyConfig, cleanProxyRequest, cleanProxyResponse, upstreamPath } from './aircraftProxy';

describe('upstreamPath', () => {
  it('maps the two fixed local routes to their upstream paths', () => {
    expect(upstreamPath('adsb-lol', '/api/aircraft/adsb-lol/24.14/121.28/54', 'GET')).toBe('/v2/point/24.14/121.28/54');
    expect(upstreamPath('adsb-fi', '/api/aircraft/adsb-fi/24.14/121.28/54', 'GET')).toBe('/api/v3/lat/24.14/lon/121.28/dist/54');
    expect(upstreamPath('adsb-lol', '/api/aircraft/adsb-lol/-33.5/-70/1', 'GET')).toBe('/v2/point/-33.5/-70/1');
  });

  it.each([
    ['POST', '/api/aircraft/adsb-lol/24.14/121.28/54'],
    [undefined, '/api/aircraft/adsb-lol/24.14/121.28/54'],
    ['GET', '/api/aircraft/adsb-fi/24.14/121.28/54'], // wrong source for this route
    ['GET', '/api/aircraft/adsb-lol/24.14/121.28/54?x=1'],
    ['GET', '/api/aircraft/adsb-lol/24.14/121.28/54/extra'],
    ['GET', '/api/aircraft/adsb-lol/../../v2/all'],
    ['GET', '/api/aircraft/adsb-lol/24.14%2F121.28/54'],
    ['GET', '/api/aircraft/adsb-lol/abc/121.28/54'],
    ['GET', '/api/aircraft/adsb-lol/91/121.28/54'],
    ['GET', '/api/aircraft/adsb-lol/24.14/-181/54'],
    ['GET', '/api/aircraft/adsb-lol/24.14/121.28/0'],
    ['GET', '/api/aircraft/adsb-lol/24.14/121.28/251'],
    ['GET', '/api/aircraft/adsb-lol/24.14/121.28/5.5'],
    ['GET', '/api/aircraft/adsb-lol/24.123/121.28/54'], // more precision than the client sends
    ['GET', undefined],
  ])('rejects %s %s', (method, url) => {
    expect(upstreamPath('adsb-lol', url, method)).toBeNull();
  });
});

describe('aircraftProxyConfig', () => {
  const cfg = aircraftProxyConfig();
  const req = (url: string, method = 'GET', headers: Record<string, string> = {}) => ({ url, method, headers }) as IncomingMessage;
  const GOOD = '/api/aircraft/adsb-lol/24.14/121.28/54';

  it('has exactly the two routes, each pinned to one upstream host', () => {
    expect(Object.keys(cfg).sort()).toEqual(['/api/aircraft/adsb-fi/', '/api/aircraft/adsb-lol/']);
    expect(cfg['/api/aircraft/adsb-lol/'].target).toBe('https://api.adsb.lol');
    expect(cfg['/api/aircraft/adsb-fi/'].target).toBe('https://opendata.adsb.fi');
  });

  it('answers bad requests locally (bypass → false means 404) and rewrites good ones', () => {
    const lol = cfg['/api/aircraft/adsb-lol/'];
    expect(lol.bypass!(req('/api/aircraft/adsb-lol/24.14/121.28/54', 'POST'), undefined, lol)).toBe(false);
    expect(lol.bypass!(req('/api/aircraft/adsb-lol/24.14/121.28/999'), undefined, lol)).toBe(false);
    expect(lol.bypass!(req('/api/aircraft/adsb-lol/24.14/121.28/54'), undefined, lol)).toBeUndefined();
    expect(lol.rewrite!('/api/aircraft/adsb-lol/24.14/121.28/54')).toBe('/v2/point/24.14/121.28/54');
  });

  // A GET body is piped upstream unframed, so its bytes arrive there as a second request (seen on loopback).
  it.each([
    ['a body (content-length)', { 'content-length': '40' }],
    ['a chunked body', { 'transfer-encoding': 'chunked' }],
    ['expect: 100-continue (skips the proxyReq header cleaning)', { expect: '100-continue' }],
    ['a cross-site browser request', { 'sec-fetch-site': 'cross-site' }],
    ['a page on another localhost port (same-site)', { 'sec-fetch-site': 'same-site' }],
  ])('answers a GET with %s locally', (_, headers) => {
    const lol = cfg['/api/aircraft/adsb-lol/'];
    expect(lol.bypass!(req(GOOD, 'GET', headers), undefined, lol)).toBe(false);
  });

  it.each([
    ['the app itself', { 'sec-fetch-site': 'same-origin' }],
    ['the address bar', { 'sec-fetch-site': 'none' }],
    ['a non-browser client', {}],
    ['an explicit empty body', { 'content-length': '0' }],
  ])('forwards a request from %s', (_, headers) => {
    const lol = cfg['/api/aircraft/adsb-lol/'];
    expect(lol.bypass!(req(GOOD, 'GET', headers), undefined, lol)).toBeUndefined();
  });
});

describe('header cleaning', () => {
  it('forwards only a generic user agent and accept header', () => {
    const headers: Record<string, string> = {
      host: 'api.adsb.lol',
      cookie: 'a=b',
      referer: 'http://localhost:5173/',
      origin: 'http://localhost:5173',
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0)',
      'accept-language': 'zh-TW',
      'x-forwarded-for': '127.0.0.1',
      accept: '*/*',
    };
    cleanProxyRequest({
      getHeaderNames: () => Object.keys(headers),
      removeHeader: (n) => void delete headers[n],
      setHeader: (n, v) => void (headers[n] = v),
    });
    expect(headers).toEqual({ host: 'api.adsb.lol', accept: 'application/json', 'user-agent': 'local-dev-proxy' });
  });

  it('drops cookies set by the upstream', () => {
    const res = { headers: { 'content-type': 'application/json', 'set-cookie': ['x=1'] } as Record<string, unknown> };
    cleanProxyResponse(res);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('marks responses that came through the proxy, with the header the feed client checks', () => {
    const res = { headers: { 'content-type': 'text/html' } as Record<string, unknown> };
    cleanProxyResponse(res);
    expect(res.headers[PROXY_MARK_HEADER]).toBe('1');
  });
});
