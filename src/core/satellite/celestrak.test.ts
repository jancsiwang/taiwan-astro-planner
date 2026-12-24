import { describe, expect, it } from 'vitest';
import csv from './fixtures/celestrak-20261210.csv?raw';
import fixture from './fixtures/celestrak-20261210.json';
import { CELESTRAK_MAX_CHARS, CELESTRAK_MIN_REFETCH_MS, CELESTRAK_VISUAL_URL, createCelestrakClient, MANUAL_RETRY_MIN_MS } from './celestrak';

const T0 = Date.parse('2026-12-10T08:00:00Z');
const MIN = 60_000;

function memoryStorage(init: Record<string, string> = {}) {
  const data = { ...init };
  return {
    data,
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

/** Fake fetch answering from a queue of responses; counts calls. */
function fakeFetch(...answers: Array<() => Response>) {
  const calls: string[] = [];
  const fn = (async (url: string) => {
    calls.push(url);
    const next = answers.length > 1 ? answers.shift()! : answers[0];
    return next();
  }) as unknown as typeof fetch;
  return { fn, calls };
}
const ok = () => new Response(csv, { status: 200 });
const forbidden = () => new Response('Forbidden', { status: 403 });

describe('createCelestrakClient', () => {
  it('asks for CSV, as the CelesTrak usage policy does', () => {
    expect(new URL(CELESTRAK_VISUAL_URL).searchParams.get('FORMAT')).toBe('CSV');
  });

  it('uses the cache an earlier version filled from JSON, then replaces it with CSV data after 2 h', async () => {
    const old = { raw: fixture, fetchedAt: T0, lastAttemptAt: T0, error: null, errorAt: null };
    const storage = memoryStorage({ 'celestrak-visual-v1': JSON.stringify(old) });
    const f = fakeFetch(ok);
    let now = T0 + MIN;
    const cached = await createCelestrakClient({ fetchFn: f.fn, storage, now: () => now }).load();
    expect(f.calls).toHaveLength(0);
    expect(cached.sats.map((s) => s.noradId)).toEqual([25544, 48274]);
    now = T0 + CELESTRAK_MIN_REFETCH_MS;
    const renewed = await createCelestrakClient({ fetchFn: f.fn, storage, now: () => now }).load();
    expect(f.calls).toHaveLength(1);
    expect(renewed.error).toBeNull();
    // Same layout as before, so either version can read what the other stored.
    expect(JSON.parse(storage.data['celestrak-visual-v1'])).toEqual({ ...old, fetchedAt: now, lastAttemptAt: now });
  });

  it('fetches the visual group once and caches it across reloads for 2 h', async () => {
    const storage = memoryStorage();
    const f = fakeFetch(ok);
    let now = T0;
    const first = await createCelestrakClient({ fetchFn: f.fn, storage, now: () => now }).load();
    expect(f.calls).toEqual([CELESTRAK_VISUAL_URL]);
    expect(first.sats.map((s) => s.noradId)).toEqual([25544, 48274]);
    expect(first.fetchedAt).toBe(T0);
    expect(first.error).toBeNull();

    now = T0 + CELESTRAK_MIN_REFETCH_MS - MIN; // a page reload 1 h 59 min later
    const cached = await createCelestrakClient({ fetchFn: f.fn, storage, now: () => now }).load();
    expect(f.calls).toHaveLength(1);
    expect(cached.sats).toHaveLength(2);
    expect(cached.fetchedAt).toBe(T0);

    now = T0 + CELESTRAK_MIN_REFETCH_MS;
    await createCelestrakClient({ fetchFn: f.fn, storage, now: () => now }).load();
    expect(f.calls).toHaveLength(2);
  });

  it('never retries an error on its own; a manual retry needs 60 s since the last request', async () => {
    const storage = memoryStorage();
    const f = fakeFetch(forbidden, ok);
    let now = T0;
    const client = createCelestrakClient({ fetchFn: f.fn, storage, now: () => now });
    const failed = await client.load();
    expect(failed.error).toMatch(/403/);
    expect(failed.errorAt).toBe(T0);
    expect(failed.sats).toEqual([]);

    now = T0 + 10 * MIN;
    expect((await client.load()).error).toMatch(/403/);
    // A reload is not a manual retry either.
    await createCelestrakClient({ fetchFn: f.fn, storage, now: () => now }).load();
    expect(f.calls).toHaveLength(1);

    const fresh = createCelestrakClient({ fetchFn: f.fn, storage, now: () => now });
    now = T0 + 30_000;
    await fresh.load({ manual: true });
    expect(f.calls).toHaveLength(1);
    now = T0 + MANUAL_RETRY_MIN_MS + 1_000;
    const retried = await fresh.load({ manual: true });
    expect(f.calls).toHaveLength(2);
    expect(retried.error).toBeNull();
    expect(retried.sats).toHaveLength(2);
  });

  it('keeps the last good data when a later refresh fails', async () => {
    const storage = memoryStorage();
    const f = fakeFetch(ok, forbidden);
    let now = T0;
    await createCelestrakClient({ fetchFn: f.fn, storage, now: () => now }).load();
    now = T0 + CELESTRAK_MIN_REFETCH_MS + MIN;
    const s = await createCelestrakClient({ fetchFn: f.fn, storage, now: () => now }).load();
    expect(s.error).toMatch(/403/);
    expect(s.sats).toHaveLength(2);
    expect(s.fetchedAt).toBe(T0);
  });

  it('reports network failures, unreadable bodies and empty lists as errors', async () => {
    for (const answer of [
      () => {
        throw new TypeError('Failed to fetch');
      },
      () => new Response('No GP data found', { status: 200 }),
      () => new Response('<!DOCTYPE html><html><body>Service unavailable</body></html>', { status: 200 }),
      () => new Response(JSON.stringify(fixture), { status: 200 }),
      () => new Response(csv.split('\n')[0], { status: 200 }),
      () => new Response(csv + '\n'.repeat(CELESTRAK_MAX_CHARS), { status: 200 }),
    ]) {
      const s = await createCelestrakClient({ fetchFn: fakeFetch(answer).fn, storage: memoryStorage(), now: () => T0 }).load();
      expect(s.error).not.toBeNull();
      expect(s.sats).toEqual([]);
    }
  });

  it('treats a corrupt cache entry as no cache', async () => {
    const storage = memoryStorage();
    const f = fakeFetch(ok);
    await createCelestrakClient({ fetchFn: f.fn, storage, now: () => T0 }).load();
    for (const k of Object.keys(storage.data)) storage.data[k] = '{not json';
    const s = await createCelestrakClient({ fetchFn: f.fn, storage, now: () => T0 + MIN }).load();
    expect(f.calls).toHaveLength(2);
    expect(s.sats).toHaveLength(2);
  });

  it('a request that hangs past the timeout is an error and is not retried automatically', async () => {
    const calls: string[] = [];
    const hang = ((url: string, init?: RequestInit) => {
      calls.push(url);
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')));
      });
    }) as unknown as typeof fetch;
    const storage = memoryStorage();
    const s = await createCelestrakClient({ fetchFn: hang, storage, now: () => T0, timeoutMs: 20 }).load();
    expect(s.error).toContain('沒有回應');
    await createCelestrakClient({ fetchFn: hang, storage, now: () => T0 + MIN }).load();
    expect(calls).toHaveLength(1);
  });

  it('shares one request between overlapping loads', async () => {
    const f = fakeFetch(ok);
    const client = createCelestrakClient({ fetchFn: f.fn, storage: memoryStorage(), now: () => T0 });
    const [a, b] = await Promise.all([client.load(), client.load()]);
    expect(f.calls).toHaveLength(1);
    expect(a.sats).toHaveLength(2);
    expect(b.sats).toHaveLength(2);
  });
});
