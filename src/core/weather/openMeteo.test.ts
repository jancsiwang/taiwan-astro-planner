import { describe, expect, it } from 'vitest';
import sample from './fixtures/open-meteo-20261211.json';
import {
  cloudForecastUrl,
  cloudWindowAt,
  createCloudClient,
  forecastWindow,
  MAX_HOURS,
  nightHours,
  OPEN_METEO_CACHE_MS,
  parseCloudForecast,
  roundCoord,
  type CloudForecast,
} from './openMeteo';

// The fixture is a real response (latitude=24.12, longitude=121.27, requested 20261211) trimmed to its
// first 48 hours and last 8 hours; the last 5 hours of the real response are null.
const forecast = parseCloudForecast(sample) as CloudForecast;
const twNoon = (d: string) => new Date(`${d}T04:00:00Z`); // 12:00 UTC+8
const clone = () => JSON.parse(JSON.stringify(sample));

describe('cloudForecastUrl', () => {
  it('rounds the position to 2 decimals and asks for the four cloud layers as unix time for 16 days', () => {
    expect(cloudForecastUrl({ lat: 24.12151, lon: 121.27372 })).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=24.12&longitude=121.27&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high&forecast_days=16&timeformat=unixtime',
    );
    expect(roundCoord(-0.004)).toBe(0);
    expect(roundCoord(121.276)).toBe(121.28);
  });
});

describe('parseCloudForecast', () => {
  it('reads the real response', () => {
    expect(forecast.times).toHaveLength(56);
    expect(forecast.times[0]).toBe(1796947200);
    expect(forecast.total.slice(-5)).toEqual([null, null, null, null, null]);
    expect(forecast.low.slice(-5)).toEqual([null, null, null, null, null]);
  });

  const bad: [string, (r: any) => unknown][] = [
    ['not an object', () => 'x'],
    ['null', () => null],
    ['an array', () => []],
    ['no hourly', (r) => ({ ...r, hourly: undefined })],
    ['a missing layer', (r) => (delete r.hourly.cloud_cover_mid, r)],
    ['arrays of unequal length', (r) => (r.hourly.cloud_cover_low.pop(), r)],
    ['more than 384 hours', (r) => {
      const n = MAX_HOURS + 1;
      for (const k of Object.keys(r.hourly)) r.hourly[k] = Array.from({ length: n }, (_, i) => (k === 'time' ? 1796947200 + i * 3600 : 0));
      return r;
    }],
    ['no hours', (r) => {
      for (const k of Object.keys(r.hourly)) r.hourly[k] = [];
      return r;
    }],
    ['a time that does not increase', (r) => ((r.hourly.time[5] = r.hourly.time[4]), r)],
    ['a time that is not an integer', (r) => ((r.hourly.time[0] = 1.5), r)],
    ['a time that is a string', (r) => ((r.hourly.time[0] = '1796947200'), r)],
    ['a value above 100', (r) => ((r.hourly.cloud_cover[3] = 101), r)],
    ['a value below 0', (r) => ((r.hourly.cloud_cover_high[3] = -1), r)],
    ['a value that is a string', (r) => ((r.hourly.cloud_cover_low[3] = '50'), r)],
    ['a value that is not finite', (r) => ((r.hourly.cloud_cover[3] = Number.NaN), r)],
  ];
  it.each(bad)('rejects the whole response for %s', (_, change) => {
    expect(parseCloudForecast(change(clone()))).toBeNull();
  });
});

describe('forecastWindow', () => {
  it('covers today and the next 15 days', () => {
    expect(forecastWindow('2026-12-11')).toEqual({ first: '2026-12-11', last: '2026-12-26' });
    expect(forecastWindow('2026-12-31')).toEqual({ first: '2026-12-31', last: '2027-01-15' });
  });
});

describe('cloudWindowAt', () => {
  // Open-Meteo without a time zone returns 16 days from 00:00 UTC of the current UTC date (the fixture starts
  // at 2026-12-11T00:00Z). The night of UTC+8 date N runs from N 10:00Z to N 22:00Z, inside UTC day N.
  it('starts at the UTC date, so the night in progress after midnight UTC+8 is covered', () => {
    // 01:30 UTC+8 on 12-11: the night of 12-10 is still in progress, and the response starts on 12-10.
    expect(cloudWindowAt(new Date('2026-12-10T17:30:00Z'))).toEqual({ first: '2026-12-10', last: '2026-12-25' });
    // 00:00 UTC+8 on 12-11.
    expect(cloudWindowAt(new Date('2026-12-10T16:00:00Z'))).toEqual({ first: '2026-12-10', last: '2026-12-25' });
  });

  it('matches the UTC+8 date from 08:00 UTC+8 on', () => {
    expect(cloudWindowAt(new Date('2026-12-11T00:00:00Z'))).toEqual({ first: '2026-12-11', last: '2026-12-26' });
    expect(cloudWindowAt(new Date('2026-12-11T03:24:00Z'))).toEqual({ first: '2026-12-11', last: '2026-12-26' });
  });

  it('agrees with the fixture: its first hour is 00:00 UTC of the first night, its last day is the last night', () => {
    const f = parseCloudForecast(sample)!;
    const fetched = new Date(f.times[0] * 1000 + 3 * 3_600_000);
    const w = cloudWindowAt(fetched);
    expect(new Date(f.times[0] * 1000).toISOString().slice(0, 10)).toBe(w.first);
    expect(new Date(f.times[f.times.length - 1] * 1000).toISOString().slice(0, 10)).toBe(w.last);
  });
});

describe('nightHours', () => {
  // 2026-12-11 night at 昆陽: sunset 17:13, sunrise 06:44 next morning (UTC+8).
  const sunset = new Date('2026-12-11T09:13:00Z');
  const sunrise = new Date('2026-12-11T22:44:00Z');

  it('lists the whole hours from sunset to sunrise with the four layers', () => {
    const hours = nightHours(forecast, sunset, sunrise, twNoon('2026-12-11'));
    expect(hours).toHaveLength(13);
    expect(hours[0].time.toISOString()).toBe('2026-12-11T10:00:00.000Z'); // 18:00
    expect(hours[12].time.toISOString()).toBe('2026-12-11T22:00:00.000Z'); // 06:00
    expect(hours[4]).toEqual({ time: new Date('2026-12-11T14:00:00Z'), total: 22, low: 10, mid: 15, high: 0 }); // 22:00
  });

  it('uses 18:00 to 06:00 when there is no sunset or sunrise', () => {
    const hours = nightHours(forecast, null, null, twNoon('2026-12-11'));
    expect(hours.map((h) => h.time.getUTCHours())).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
  });

  it('gives no data for hours the forecast does not cover, or no forecast', () => {
    const noon = twNoon('2026-12-28');
    const hours = nightHours(forecast, new Date('2026-12-28T09:20:00Z'), new Date('2026-12-28T22:50:00Z'), noon);
    expect(hours).toHaveLength(13);
    expect(hours.every((h) => h.total === null && h.low === null && h.mid === null && h.high === null)).toBe(true);
    expect(nightHours(null, sunset, sunrise, twNoon('2026-12-11')).every((h) => h.total === null)).toBe(true);
  });
});

describe('createCloudClient', () => {
  const ok = () => new Response(JSON.stringify(sample), { status: 200 });
  const setup = (fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, timeoutMs?: number) => {
    let now = 1_000_000;
    const calls: string[] = [];
    const client = createCloudClient({
      fetchFn: ((url: string, init?: RequestInit) => (calls.push(url), fetchImpl(url, init))) as typeof fetch,
      now: () => now,
      timeoutMs,
    });
    return { client, calls, advance: (ms: number) => (now += ms) };
  };
  const pos = { lat: 24.1215, lon: 121.2737 };

  it('asks once per rounded position within 1 h, and again after it', async () => {
    const t = setup(async () => ok());
    const a = await t.client.get(pos);
    expect(a).toMatchObject({ ok: true, fetchedAt: 1_000_000 });
    await t.client.get({ lat: 24.1249, lon: 121.2651 }); // rounds to the same 24.12, 121.27
    t.advance(OPEN_METEO_CACHE_MS);
    await t.client.get(pos);
    expect(t.calls).toHaveLength(1);
    t.advance(1);
    await t.client.get(pos);
    expect(t.calls).toHaveLength(2);
  });

  it('shares one request between calls made while it is in flight', async () => {
    const t = setup(async () => ok());
    await Promise.all([t.client.get(pos), t.client.get(pos)]);
    expect(t.calls).toHaveLength(1);
  });

  it('keeps no failure, so the next call asks again', async () => {
    let fail = true;
    const t = setup(async () => {
      if (fail) throw new TypeError('Failed to fetch');
      return ok();
    });
    expect(await t.client.get(pos)).toEqual({ ok: false, error: '無法連線到 Open-Meteo' });
    fail = false;
    expect(await t.client.get(pos)).toMatchObject({ ok: true });
    expect(t.calls).toHaveLength(2);
  });

  it('reports an HTTP error, a malformed body and a timeout', async () => {
    expect(await setup(async () => new Response('busy', { status: 429 })).client.get(pos)).toEqual({ ok: false, error: 'Open-Meteo 回應 HTTP 429' });
    expect(await setup(async () => new Response('{"hourly":{}}', { status: 200 })).client.get(pos)).toEqual({ ok: false, error: 'Open-Meteo 回傳的資料格式不符' });
    expect(await setup(async () => new Response('not json', { status: 200 })).client.get(pos)).toEqual({ ok: false, error: 'Open-Meteo 回傳的資料格式不符' });
    const hang = (_: string, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    expect(await setup(hang, 20).client.get(pos)).toEqual({ ok: false, error: 'Open-Meteo 在 0.02 s 內沒有回應' });
  });
});
