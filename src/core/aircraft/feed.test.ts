import { describe, expect, it } from 'vitest';
import { createAircraftFeed, keepAfterFailure, PROXY_MARK_HEADER } from './feed';

const CENTER = { lat: 24.1371, lon: 121.2761 };
const T0 = Date.parse('2026-12-10T12:00:00Z');
const body = { now: T0, ac: [{ hex: '789295', flight: 'HKE182', alt_geom: 20450, gs: 379, track: 48, lat: 23.35, lon: 119.78, seen_pos: 0.5 }] };

const json = (status = 200, headers: Record<string, string> = {}) => () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const text = (status: number, type = 'text/plain', headers: Record<string, string> = {}) => () =>
  new Response('x', { status, headers: { 'content-type': type, ...headers } });
const PROXIED = { [PROXY_MARK_HEADER]: '1' };

/** Fake fetch: routes by source in the URL; records every URL. */
function fakeFetch(answers: { lol: Array<() => Response>; fi: Array<() => Response> }) {
  const calls: string[] = [];
  const next = (list: Array<() => Response>) => (list.length > 1 ? list.shift()! : list[0]);
  const fn = (async (url: string) => {
    calls.push(url);
    const a = next(url.includes('/adsb-lol/') ? answers.lol : answers.fi);
    return a();
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe('createAircraftFeed', () => {
  it('does not try adsb.fi once the signal is aborted', async () => {
    const ctrl = new AbortController();
    const seen: Array<AbortSignal | undefined> = [];
    const calls: string[] = [];
    const fn = (async (url: string, init?: RequestInit) => {
      calls.push(url);
      seen.push(init?.signal ?? undefined);
      ctrl.abort(); // the layer is switched off while adsb.lol is answering
      throw new DOMException('aborted', 'AbortError');
    }) as unknown as typeof fetch;
    const r = await createAircraftFeed({ fetchFn: fn, now: () => T0 }).fetchAround(CENTER, 100, ctrl.signal);
    expect(r).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(calls).toEqual(['/api/aircraft/adsb-lol/24.14/121.28/54']);
    expect(seen[0]).toBe(ctrl.signal);
  });

  it('a call made while an aborted call is still finishing waits for it instead of reporting busy', async () => {
    // React StrictMode in development runs an effect, cleans it up (abort) and runs it again at once.
    const ctrl = new AbortController();
    let n = 0;
    const fn = ((_url: string, init?: RequestInit) => {
      n++;
      if (n > 1) return Promise.resolve(json()());
      return new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => setTimeout(() => reject(new DOMException('aborted', 'AbortError')), 5)),
      );
    }) as unknown as typeof fetch;
    const feed = createAircraftFeed({ fetchFn: fn, now: () => T0 });
    const first = feed.fetchAround(CENTER, 100, ctrl.signal);
    ctrl.abort();
    const second = await feed.fetchAround(CENTER, 100);
    expect(second.ok).toBe(true);
    expect(await first).toMatchObject({ ok: false, reason: 'cancelled' });
  });

  it('returns cancelled without a request when the signal is already aborted', async () => {
    const f = fakeFetch({ lol: [json()], fi: [json()] });
    const ctrl = new AbortController();
    ctrl.abort();
    const r = await createAircraftFeed({ fetchFn: f.fn, now: () => T0 }).fetchAround(CENTER, 100, ctrl.signal);
    expect(r).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(f.calls).toEqual([]);
  });

  it('asks the local proxy for the rounded centre and radius in NM, adsb.lol first', async () => {
    const f = fakeFetch({ lol: [json()], fi: [json()] });
    const r = await createAircraftFeed({ fetchFn: f.fn, now: () => T0 }).fetchAround(CENTER, 100);
    expect(f.calls).toEqual(['/api/aircraft/adsb-lol/24.14/121.28/54']);
    expect(r.ok && r.source).toBe('adsb-lol');
    expect(r.ok && r.aircraft.map((a) => a.callsign)).toEqual(['HKE182']);
  });

  it('switches to adsb.fi on 429 and stays there for Retry-After seconds', async () => {
    let now = T0;
    const f = fakeFetch({ lol: [json(429, { 'retry-after': '120' }), json()], fi: [json()] });
    const feed = createAircraftFeed({ fetchFn: f.fn, now: () => now });
    const first = await feed.fetchAround(CENTER, 100);
    expect(first.ok && first.source).toBe('adsb-fi');
    expect(f.calls.map((u) => u.split('/')[3])).toEqual(['adsb-lol', 'adsb-fi']);

    now = T0 + 119_000;
    await feed.fetchAround(CENTER, 100);
    expect(f.calls.slice(2).map((u) => u.split('/')[3])).toEqual(['adsb-fi']);

    now = T0 + 120_000;
    const back = await feed.fetchAround(CENTER, 100);
    expect(back.ok && back.source).toBe('adsb-lol');
  });

  it('blocks adsb.lol for 1 h when a 429 has no Retry-After', async () => {
    let now = T0;
    const f = fakeFetch({ lol: [json(429)], fi: [json()] });
    const feed = createAircraftFeed({ fetchFn: f.fn, now: () => now });
    await feed.fetchAround(CENTER, 100);
    now = T0 + 3_599_000;
    await feed.fetchAround(CENTER, 100);
    expect(f.calls.filter((u) => u.includes('adsb-lol'))).toHaveLength(1);
  });

  it.each([
    ['404', text(404)],
    ['an HTML page (static hosting fallback)', text(200, 'text/html')],
    ['a network error', () => { throw new TypeError('Failed to fetch'); }],
  ])('reports the proxy as unavailable on %s without trying the second source', async (_, answer) => {
    const f = fakeFetch({ lol: [answer], fi: [json()] });
    const r = await createAircraftFeed({ fetchFn: f.fn, now: () => T0 }).fetchAround(CENTER, 100);
    expect(r).toMatchObject({ ok: false, reason: 'proxyUnavailable' });
    expect(f.calls).toHaveLength(1);
  });

  it.each([
    ['404', text(404, 'text/plain', PROXIED)],
    ['HTML page', text(200, 'text/html', PROXIED)],
  ])('treats an upstream %s that came through the proxy as an upstream failure and pauses that source', async (_, answer) => {
    let now = T0;
    const f = fakeFetch({ lol: [answer], fi: [json(200, PROXIED)] });
    const feed = createAircraftFeed({ fetchFn: f.fn, now: () => now });
    const r = await feed.fetchAround(CENTER, 100);
    expect(r.ok && r.source).toBe('adsb-fi');
    now = T0 + 30_000;
    await feed.fetchAround(CENTER, 100);
    expect(f.calls.filter((u) => u.includes('adsb-lol'))).toHaveLength(1);
  });

  it('reports an upstream error when both sources fail', async () => {
    const f = fakeFetch({ lol: [text(502)], fi: [text(503)] });
    const r = await createAircraftFeed({ fetchFn: f.fn, now: () => T0 }).fetchAround(CENTER, 100);
    expect(r).toMatchObject({ ok: false, reason: 'upstream' });
    expect(f.calls).toHaveLength(2);
  });

  it('does not send a second request while one is in flight', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const calls: string[] = [];
    const fn = (async (url: string) => {
      calls.push(url);
      await gate;
      return json()();
    }) as unknown as typeof fetch;
    const feed = createAircraftFeed({ fetchFn: fn, now: () => T0 });
    const a = feed.fetchAround(CENTER, 100);
    const b = await feed.fetchAround(CENTER, 100);
    expect(b).toMatchObject({ ok: false, reason: 'busy' });
    release();
    expect((await a).ok).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('wraps the longitude and clamps the latitude of a map centre', async () => {
    const f = fakeFetch({ lol: [json()], fi: [json()] });
    await createAircraftFeed({ fetchFn: f.fn, now: () => T0 }).fetchAround({ lat: 95, lon: 481.2761 }, 100);
    expect(f.calls[0]).toBe('/api/aircraft/adsb-lol/90.00/121.28/54');
  });
});

describe('keepAfterFailure', () => {
  const list = (ageS: number) => ({ fetchedAt: T0 - ageS * 1000 });
  it('keeps the last list after an upstream failure while its positions are at most 60 s old', () => {
    expect(keepAfterFailure(list(50), 'upstream', T0)).toEqual(list(50));
  });
  it('drops a list older than 60 s, so frozen aircraft and their frame flags do not stay on the map', () => {
    expect(keepAfterFailure(list(70), 'upstream', T0)).toBeNull();
  });
  it('drops the list when the proxy is unavailable', () => {
    expect(keepAfterFailure(list(5), 'proxyUnavailable', T0)).toBeNull();
  });
});
