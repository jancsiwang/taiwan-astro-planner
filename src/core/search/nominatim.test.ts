import { describe, expect, it } from 'vitest';
import { createNominatimClient } from './nominatim';

const SAMPLE = [
  { lat: '24.1426062', lon: '121.2711951', name: '合歡山', display_name: '合歡山, 仁愛鄉, 南投縣, 臺灣', type: 'peak', category: 'natural' },
];

function harness() {
  let clock = 0;
  const sleeps: number[] = [];
  const urls: string[] = [];
  const client = createNominatimClient({
    fetchFn: (async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => SAMPLE } as Response;
    }) as unknown as typeof fetch,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  return { client, sleeps, urls, advance: (ms: number) => (clock += ms) };
}

describe('Nominatim client', () => {
  it('maps results to PlaceResult', async () => {
    const { client } = harness();
    expect(await client.search('合歡山')).toEqual([
      { name: '合歡山', displayName: '合歡山, 仁愛鄉, 南投縣, 臺灣', lat: 24.1426062, lon: 121.2711951, type: 'natural/peak' },
    ]);
  });

  it('waits so that requests are at least 1100 ms apart (policy: max 1 request/s)', async () => {
    const { client, sleeps, advance } = harness();
    await client.search('合歡山');
    advance(300);
    await client.search('武嶺');
    expect(sleeps).toEqual([800]);
  });

  it('serves a repeated (normalised) query from cache without a new request', async () => {
    const { client, urls } = harness();
    await client.search('合歡山');
    await client.search(' 合歡山 ');
    expect(urls).toHaveLength(1);
  });

  it('limits to Taiwan and sends no personal identifiers', async () => {
    const { client, urls } = harness();
    await client.search('武嶺');
    expect(urls[0]).toContain('countrycodes=tw');
    expect(urls[0]).toContain('format=jsonv2');
    expect(urls[0]).not.toContain('email');
  });
});
