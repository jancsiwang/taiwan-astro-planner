import { describe, expect, it } from 'vitest';
import { currentShare, nextLinkNote, type LinkNote, type ShareResult } from './PinSummary';
import { encodePlan, type Plan } from './planLink';
import { newPin } from './PinPanel';

const base = 'http://localhost:5173/#';
const plan: Plan = {
  camera: { ...newPin({ lat: 24.1215, lon: 121.2737 }, '昆陽停車場', null), overrideM: 3100 },
  landmark: null,
  date: '2026-12-11',
  minute: 600,
  tab: 'pins',
  lens: { focalMm: 24, crop: 1, orientation: 'landscape' },
  view: null,
};
const link = (p: Plan) => {
  const r = encodePlan(p);
  return r.ok ? { ok: true as const, url: base + r.fragment } : r;
};
const shared = (p: Plan, kind: 'copied' | 'manual' = 'copied'): ShareResult => {
  const r = link(p);
  if (!r.ok) throw new Error(r.reason);
  return { kind, text: r.url, localOnly: true };
};

describe('currentShare', () => {
  it('shows a copied or manual link while the current plan still encodes to it', () => {
    for (const kind of ['copied', 'manual'] as const) {
      const s = shared(plan, kind);
      expect(currentShare(s, link(plan))).toBe(s);
    }
  });

  it('hides it once the pins, date, time, tab, lens or view change', () => {
    const s = shared(plan);
    const changed: Plan[] = [
      { ...plan, camera: null },
      { ...plan, date: '2026-12-12' },
      { ...plan, minute: 601 },
      { ...plan, tab: 'view' },
      { ...plan, lens: { ...plan.lens, focalMm: 50 } },
      { ...plan, view: { azimuthDeg: 100, altitudeDeg: 3 } },
    ];
    for (const p of changed) expect(currentShare(s, link(p))).toBeNull();
  });

  it('shows why there is no link only while the plan still cannot be encoded for that reason', () => {
    const s: ShareResult = { kind: 'error', text: '計畫太長', localOnly: false };
    expect(currentShare(s, { ok: false, reason: '計畫太長' })).toBe(s);
    expect(currentShare(s, link(plan))).toBeNull();
    expect(currentShare(null, link(plan))).toBeNull();
  });
});

describe('nextLinkNote', () => {
  const loaded: LinkNote = { kind: 'loaded', text: '已載入連結中的計畫；按「復原」可回到原本的圖釘。' };
  const afterLink: object[] = [];

  it('binds the loaded-link note to the pin history right after the link', () => {
    const bound = nextLinkNote(loaded, afterLink);
    expect(bound).toEqual({ ...loaded, past: afterLink });
    expect(nextLinkNote(bound, afterLink)).toBe(bound);
  });

  it('drops it at the next change of the pins, undo included (a new history array)', () => {
    const bound = nextLinkNote(loaded, afterLink);
    expect(nextLinkNote(bound, [...afterLink])).toBeNull();
  });

  it('leaves a rejected-link note and no note as they are', () => {
    const rejected: LinkNote = { kind: 'rejected', text: '連結中的計畫未載入：版本不符（v=2）。目前的設定不變。' };
    expect(nextLinkNote(rejected, afterLink)).toBe(rejected);
    expect(nextLinkNote(null, afterLink)).toBeNull();
  });
});
