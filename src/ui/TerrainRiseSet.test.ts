import { describe, expect, it } from 'vitest';
import { runInSlices, terrainSource } from './TerrainRiseSet';
import type { SkylineRun } from './useSkyline';

const idle: SkylineRun = { status: null, skyline: null, progress: null, error: null, noDataRays: 0, storedOn: null, keptStored: false, background: false, cancel: () => {}, retry: () => {} };

describe('terrainSource', () => {
  it('says the camera has no elevation and how to give one, instead of reading it forever', () => {
    expect(terrainSource(null, 'noElevation', idle)).toEqual({ kind: 'waiting', text: '拍攝點沒有高程資料，請在「圖釘」分頁輸入高程', run: null });
  });

  it('says the elevation is being read while it loads, and asks for a camera without one', () => {
    expect(terrainSource(null, 'loading', idle)).toEqual({ kind: 'waiting', text: '讀取拍攝點高程中…', run: null });
    expect(terrainSource(null, 'none', idle)).toEqual({ kind: 'noCamera' });
  });
});

describe('runInSlices', () => {
  /** A clock that each item of work moves forward by costMs. */
  const fakeClock = (costMs: number) => {
    let t = 0;
    return { now: () => t, work: (x: number) => ((t += costMs), x * 10) };
  };

  it('runs every item in order and reports the results slice by slice, about sliceMs each', async () => {
    const c = fakeClock(4);
    const slices: [number, number][][] = [];
    await runInSlices([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], c.work, (d) => slices.push(d), () => false, 10, c.now);
    expect(slices.map((s) => s.length)).toEqual([3, 3, 3, 1]);
    expect(slices.flat()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((x) => [x, x * 10]));
  });

  it('runs one item per slice when one item takes longer than a slice', async () => {
    const c = fakeClock(25);
    const slices: [number, number][][] = [];
    await runInSlices([1, 2, 3], c.work, (d) => slices.push(d), () => false, 10, c.now);
    expect(slices.map((s) => s.length)).toEqual([1, 1, 1]);
  });

  it('lets other tasks run between slices', async () => {
    const c = fakeClock(25);
    const log: string[] = [];
    setTimeout(() => log.push('other task'), 0);
    await runInSlices([1, 2, 3], c.work, (d) => log.push(`slice ${d[0][0]}`), () => false, 10, c.now);
    expect(log).toEqual(['slice 1', 'other task', 'slice 2', 'slice 3']);
  });

  it('stops when cancelled', async () => {
    const c = fakeClock(25);
    const seen: number[] = [];
    let cancelled = false;
    await runInSlices([1, 2, 3], c.work, (d) => (seen.push(d[0][0]), (cancelled = true)), () => cancelled, 10, c.now);
    expect(seen).toEqual([1]);
  });
});
