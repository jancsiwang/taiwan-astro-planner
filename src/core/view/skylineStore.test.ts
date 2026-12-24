import { describe, expect, it } from 'vitest';
import type { Skyline } from './skyline';
import { createSkylineStore, MAX_STORED_SKYLINES, restoreSkyline, shouldRecomputeInBackground, SKYLINE_STORAGE_KEY, skylineStorageKey, type SkylineStorage } from './skylineStore';

const N = 3600;

function memory(): SkylineStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

/** A skyline with varied values: angles over the whole −90..90 range, distances to 200 km, some rays without data. */
function sample(seed: number): Skyline {
  const angleDeg = new Float32Array(N);
  const distanceM = new Float32Array(N);
  const noData = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    angleDeg[i] = 90 * Math.sin(i * 0.0137 + seed) * Math.cos(i * 0.0011);
    distanceM[i] = 200_000 * Math.abs(Math.sin(i * 0.007 + seed * 3));
    noData[i] = (i + seed) % 97 === 0 ? 1 : 0;
  }
  angleDeg[0] = -90;
  distanceM[0] = 0;
  return { azStepDeg: 0.1, angleDeg, distanceM, noData, rayMaxAngle: () => ({ angleDeg: 0, noData: false }) };
}

const keyOf = (i: number) => `24.1${i},121.27,3100`;

/** The skyline a computation gives when no tile loads (offline): every ray without data. */
function allMissing(): Skyline {
  const s = sample(0);
  return { ...s, noData: new Uint8Array(N).fill(1) };
}
/** sample(seed) with 100 more rays without data. */
function worse(seed: number): Skyline {
  const s = sample(seed);
  const noData = s.noData.slice();
  for (let i = 1; i <= 100; i++) noData[i * 31] = 1;
  return { ...s, noData };
}

/** Little-endian bytes as base64, the stored form of each array. */
function b64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
const f32 = (values: number[]) => {
  const v = new DataView(new ArrayBuffer(values.length * 4));
  values.forEach((x, i) => v.setFloat32(i * 4, x, true));
  return b64(new Uint8Array(v.buffer));
};

describe('skyline store', () => {
  it('gives back exactly the stored arrays, with the date of the computation', () => {
    const store = createSkylineStore(memory(), () => '20261211');
    const s = sample(1);
    store.put(keyOf(1), s);
    const got = store.get(keyOf(1))!;
    expect(got.computedOn).toBe('20261211');
    expect(got.skyline.azStepDeg).toBe(0.1);
    expect(got.skyline.angleDeg).toEqual(s.angleDeg);
    expect(got.skyline.distanceM).toEqual(s.distanceM);
    expect(got.skyline.noData).toEqual(s.noData);
    let worst = 0;
    for (let i = 0; i < N; i++) worst = Math.max(worst, Math.abs(got.skyline.angleDeg[i] - s.angleDeg[i]));
    expect(worst).toBeLessThanOrEqual(0.001);
    expect(store.get('elsewhere')).toBeNull();
  });

  it('keeps the 10 most recently used sites within 1.5 MB', () => {
    const mem = memory();
    const store = createSkylineStore(mem, () => '20261211');
    for (let i = 0; i < MAX_STORED_SKYLINES; i++) store.put(keyOf(i), sample(i));
    // Using site 0 makes site 1 the least recently used.
    expect(store.get(keyOf(0))).not.toBeNull();
    store.put(keyOf(10), sample(10));
    expect(store.get(keyOf(1))).toBeNull();
    for (const i of [0, 2, 3, 4, 5, 6, 7, 8, 9, 10]) expect(store.get(keyOf(i))).not.toBeNull();
    const text = mem.data.get(SKYLINE_STORAGE_KEY)!;
    // localStorage keeps UTF-16: 2 bytes a character.
    expect(text.length * 2).toBeLessThanOrEqual(1_500_000);
  });

  it('replaces the entry of a site computed again', () => {
    const mem = memory();
    let day = '20261211';
    const store = createSkylineStore(mem, () => day);
    store.put(keyOf(1), sample(1));
    day = '20261212';
    expect(store.put(keyOf(1), sample(2))).toBeNull();
    expect(store.get(keyOf(1))!.computedOn).toBe('20261212');
    expect(store.get(keyOf(1))!.skyline.angleDeg).toEqual(sample(2).angleDeg);
    expect(JSON.parse(mem.data.get(SKYLINE_STORAGE_KEY)!).entries).toHaveLength(1);
  });

  it('keeps nothing for a skyline without data on any ray, and drops no other site for it', () => {
    const store = createSkylineStore(memory(), () => '20261211');
    for (let i = 0; i < MAX_STORED_SKYLINES; i++) store.put(keyOf(i), sample(i));
    expect(store.put(keyOf(10), allMissing())).toBeNull();
    expect(store.get(keyOf(10))).toBeNull();
    for (let i = 0; i < MAX_STORED_SKYLINES; i++) expect(store.get(keyOf(i))).not.toBeNull();
  });

  it('keeps the stored skyline of a site when a new computation has more rays without data, and gives it back', () => {
    let day = '20261211';
    const store = createSkylineStore(memory(), () => day);
    store.put(keyOf(1), sample(1));
    day = '20261212';
    for (const s of [worse(1), allMissing()]) {
      const kept = store.put(keyOf(1), s);
      expect(kept?.computedOn).toBe('20261211');
      expect(kept?.skyline.noData).toEqual(sample(1).noData);
      expect(store.get(keyOf(1))!.skyline.noData).toEqual(sample(1).noData);
    }
  });

  it('replaces the stored skyline of a site with one that has fewer rays without data', () => {
    let day = '20261211';
    const store = createSkylineStore(memory(), () => day);
    store.put(keyOf(1), worse(1));
    day = '20261212';
    expect(store.put(keyOf(1), sample(1))).toBeNull();
    expect(store.get(keyOf(1))!.computedOn).toBe('20261212');
  });

  describe('drops what does not read back as a skyline', () => {
    const goodEntry = () => {
      const mem = memory();
      createSkylineStore(mem, () => '20261211').put(keyOf(1), sample(1));
      return JSON.parse(mem.data.get(SKYLINE_STORAGE_KEY)!).entries[0];
    };
    const zeros = new Array(N).fill(0);
    const withOne = (v: number) => {
      const a = [...zeros];
      a[1234] = v;
      return a;
    };
    const cases: [string, () => string][] = [
      ['text that is not JSON', () => '{"v":1,"entries":['],
      ['another version', () => JSON.stringify({ v: 2, entries: [goodEntry()] })],
      ['entries that are not a list', () => JSON.stringify({ v: 1, entries: goodEntry() })],
      ['a date that is not YYYYMMDD', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), on: '2026-12-11' }] })],
      ['an array of the wrong length', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), angle: f32(zeros.slice(1)) }] })],
      ['an angle that is not a number', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), angle: f32(withOne(NaN)) }] })],
      ['an angle above 90°', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), angle: f32(withOne(90.5)) }] })],
      ['a negative distance', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), dist: f32(withOne(-1)) }] })],
      ['an infinite distance', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), dist: f32(withOne(Infinity)) }] })],
      ['a flag of 2', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), noData: b64(Uint8Array.from(withOne(2))) }] })],
      ['text that is not base64', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), angle: '***' }] })],
      ['a missing array', () => JSON.stringify({ v: 1, entries: [{ ...goodEntry(), dist: undefined }] })],
      ['more than 1.5 MB', () => JSON.stringify({ v: 1, entries: [goodEntry()], pad: 'x'.repeat(750_000) })],
    ];
    it.each(cases)('for %s', (_, text) => {
      const mem = memory();
      mem.data.set(SKYLINE_STORAGE_KEY, text());
      const store = createSkylineStore(mem, () => '20261211');
      expect(store.get(keyOf(1))).toBeNull();
      // Computing the site again stores a good entry in its place.
      store.put(keyOf(1), sample(1));
      expect(store.get(keyOf(1))!.skyline.angleDeg).toEqual(sample(1).angleDeg);
    });
  });

  it('carries on silently when the storage fails or is missing', () => {
    const failing: SkylineStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    };
    for (const storage of [failing, null]) {
      const store = createSkylineStore(storage, () => '20261211');
      expect(() => store.put(keyOf(1), sample(1))).not.toThrow();
      expect(store.get(keyOf(1))).toBeNull();
    }
  });
});

describe('restoreSkyline', () => {
  const angle = new Float32Array(N).fill(1);
  const dist = new Float32Array(N).fill(5_000);
  const flags = new Uint8Array(N);
  angle[1000] = 12.5; // azimuth 100.0°
  dist[1000] = 8_000;
  angle[2000] = 3; // azimuth 200.0°, a ray with missing terrain
  flags[2000] = 1;
  const s = restoreSkyline(angle, dist, flags);

  it('answers exactly from the stored highest point when asked as far as it or farther', () => {
    expect(s.rayMaxAngle(100, 8_000)).toEqual({ angleDeg: 12.5, noData: false });
    expect(s.rayMaxAngle(100.04, 150_000)).toEqual({ angleDeg: 12.5, noData: false });
  });

  it('has no answer nearer than the stored highest point', () => {
    expect(s.rayMaxAngle(100, 7_999).noData).toBe(true);
    // Never "hidden": the lower bound is the lowest possible angle.
    expect(s.rayMaxAngle(100, 7_999).angleDeg).toBe(-90);
  });

  it('keeps a ray with missing terrain as no data, its stored angle a lower bound', () => {
    expect(s.rayMaxAngle(200, 150_000)).toEqual({ angleDeg: 3, noData: true });
    expect(s.rayMaxAngle(200, 1_000)).toEqual({ angleDeg: -90, noData: true });
  });

  it('uses the nearest 0.1° ray, across north', () => {
    angle[0] = 7;
    dist[0] = 100;
    expect(s.rayMaxAngle(359.97, 1_000)).toEqual({ angleDeg: 7, noData: false });
    expect(s.rayMaxAngle(-0.02, 1_000)).toEqual({ angleDeg: 7, noData: false });
  });
});

describe('skylineStorageKey', () => {
  it('rounds the position to 5 decimals as plan links do, and keeps the elevation exact', () => {
    const key = '24.12153,121.27371,2913.5465126167983';
    expect(skylineStorageKey(24.121534567891, 121.273712345678, 2913.5465126167983)).toBe(key);
    expect(skylineStorageKey(24.12153, 121.27371, 2913.5465126167983)).toBe(key);
    expect(skylineStorageKey(24.12153, 121.27371, 2913.55)).not.toBe(key);
  });
});

describe('shouldRecomputeInBackground', () => {
  it('recomputes only a skyline taken from storage, when the browser reports a network, once per site and page load', () => {
    for (const fromStorage of [true, false])
      for (const online of [true, false])
        for (const tried of [true, false])
          expect(shouldRecomputeInBackground({ fromStorage, online, tried })).toBe(fromStorage && online && !tried);
  });
});
