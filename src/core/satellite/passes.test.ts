import { describe, expect, it } from 'vitest';
import fixture from './fixtures/celestrak-20261210.json';
import { parseOmmList } from './orbit';
import { findVisiblePasses, passWindow, PASS_HORIZON_DAYS, type VisiblePass } from './passes';

const WULING = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };
const [ISS, CSS] = parseOmmList(fixture).sats;
const FROM = new Date('2026-12-10T00:00:00Z');
const TO = new Date('2026-12-20T00:00:00Z');

const SECTORS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** Degrees between an azimuth and the centre of a 16-point compass sector. */
function sectorErrorDeg(azDeg: number, sector: string): number {
  const centre = SECTORS.indexOf(sector) * 22.5;
  return Math.abs(((azDeg - centre + 540) % 360) - 180);
}

type Ref = [string, number, string]; // time (UTC), altitude (deg), sector
interface PassRef {
  start: Ref;
  max: Ref;
  end: Ref;
  startReason: VisiblePass['startReason'];
  endReason: VisiblePass['endReason'];
}

// Heavens-Above visible passes for lat 24.1371, lng 121.2761, alt 3275 m, times in UTC, retrieved 20261210:
// https://www.heavens-above.com/PassSummary.aspx?satid=25544&lat=24.1371&lng=121.2761&loc=Wuling&alt=3275&tz=UCT
// (orbit epoch 9 December, the same element set as the fixture).
const ISS_REF: PassRef[] = [
  { start: ['2026-12-10T21:00:45Z', 10, 'S'], max: ['2026-12-10T21:03:33Z', 25, 'SE'], end: ['2026-12-10T21:06:22Z', 10, 'ENE'], startReason: 'rise', endReason: 'set' },
  { start: ['2026-12-11T20:14:35Z', 11, 'SE'], max: ['2026-12-11T20:15:28Z', 12, 'SE'], end: ['2026-12-11T20:16:57Z', 10, 'E'], startReason: 'exitShadow', endReason: 'set' },
  { start: ['2026-12-11T21:49:00Z', 10, 'WSW'], max: ['2026-12-11T21:51:58Z', 30, 'NW'], end: ['2026-12-11T21:54:56Z', 10, 'NNE'], startReason: 'rise', endReason: 'set' },
  { start: ['2026-12-12T21:03:51Z', 64, 'NNW'], max: ['2026-12-12T21:03:51Z', 64, 'NNW'], end: ['2026-12-12T21:07:01Z', 10, 'NE'], startReason: 'exitShadow', endReason: 'set' },
];

// Same source with satid=48274 (Tiangong, orbit epoch 9 December; the fixture is the next element set,
// epoch 2026-12-10T00:59:57Z).
const CSS_REF: PassRef[] = [
  { start: ['2026-12-10T10:18:41Z', 10, 'SW'], max: ['2026-12-10T10:21:42Z', 48, 'SE'], end: ['2026-12-10T10:22:12Z', 43, 'ESE'], startReason: 'rise', endReason: 'enterShadow' },
  { start: ['2026-12-11T10:56:53Z', 10, 'W'], max: ['2026-12-11T10:58:39Z', 23, 'WNW'], end: ['2026-12-11T10:58:39Z', 23, 'WNW'], startReason: 'rise', endReason: 'enterShadow' },
  { start: ['2026-12-12T09:57:32Z', 10, 'WSW'], max: ['2026-12-12T10:00:37Z', 61, 'NW'], end: ['2026-12-12T10:02:43Z', 18, 'NE'], startReason: 'rise', endReason: 'enterShadow' },
  { start: ['2026-12-13T10:36:47Z', 10, 'WNW'], max: ['2026-12-13T10:38:40Z', 15, 'NNW'], end: ['2026-12-13T10:38:58Z', 15, 'NNW'], startReason: 'rise', endReason: 'enterShadow' },
  { start: ['2026-12-14T09:36:47Z', 10, 'W'], max: ['2026-12-14T09:39:29Z', 26, 'NNW'], end: ['2026-12-14T09:42:11Z', 10, 'NNE'], startReason: 'rise', endReason: 'set' },
];

function expectMatches(passes: VisiblePass[], refs: PassRef[]) {
  expect(passes).toHaveLength(refs.length);
  for (const ref of refs) {
    const p = passes.find((x) => Math.abs(x.start.time.getTime() - Date.parse(ref.start[0])) <= 30_000);
    expect(p, `pass starting ${ref.start[0]}`).toBeDefined();
    for (const k of ['start', 'max', 'end'] as const) {
      const [time, alt, sector] = ref[k];
      expect(Math.abs(p![k].time.getTime() - Date.parse(time)), `${k} time of ${ref.start[0]}`).toBeLessThanOrEqual(30_000);
      expect(Math.abs(p![k].altitudeDeg - alt), `${k} altitude of ${ref.start[0]}`).toBeLessThanOrEqual(2);
      expect(sectorErrorDeg(p![k].azimuthDeg, sector), `${k} azimuth of ${ref.start[0]}`).toBeLessThanOrEqual(11.25 + 2);
    }
    expect(p!.startReason).toBe(ref.startReason);
    expect(p!.endReason).toBe(ref.endReason);
  }
}

describe('findVisiblePasses against Heavens-Above (Wuling, 20261210–20261220)', () => {
  it('ISS', () => expectMatches(findVisiblePasses(ISS, WULING, FROM, TO), ISS_REF));
  it('Tiangong', () => expectMatches(findVisiblePasses(CSS, WULING, FROM, TO), CSS_REF));

  // Sun altitude (astronomy-engine) at each highest point:
  // ISS −18.7°, −29.4°, −8.4°, −18.9°; Tiangong −16.5°, −24.5°, −11.8°, −20.0°, −7.2°. Dark means below −18°.
  it('labels each pass by the Sun at its highest point', () => {
    expect(findVisiblePasses(ISS, WULING, FROM, TO).map((p) => p.sky)).toEqual(['dark', 'dark', 'twilight', 'dark']);
    expect(findVisiblePasses(CSS, WULING, FROM, TO).map((p) => p.sky)).toEqual(['twilight', 'dark', 'twilight', 'dark', 'twilight']);
  });
});

describe('findVisiblePasses window edges', () => {
  const max = Date.parse('2026-12-10T21:03:33Z');
  const end = Date.parse('2026-12-10T21:06:22Z');
  const count = (from: number, to: number) =>
    findVisiblePasses(ISS, WULING, new Date(from), new Date(to)).filter((p) => Math.abs(p.max.time.getTime() - max) < 60_000).length;

  it('keeps a pass whose highest point is just after the window start, once', () => {
    expect(count(max - 60_000, max + 3_600_000)).toBe(1);
  });
  it('keeps a pass that is still visible at the window start (an ongoing pass)', () => {
    expect(count(max + 60_000, max + 3_600_000)).toBe(1);
  });
  it('drops a pass that ended before the window start', () => {
    expect(count(end + 60_000, end + 3_600_000)).toBe(0);
  });
  it('keeps a pass that starts before the window end', () => {
    expect(count(max - 3_600_000, max - 60_000)).toBe(1);
  });
});

describe('passWindow', () => {
  const now = new Date('2026-12-10T08:00:00Z');
  const day = 86_400_000;

  it('starts no earlier than now', () => {
    const w = passWindow(now, new Date(now.getTime() - day), new Date(now.getTime() + day))!;
    expect(w.from).toEqual(now);
    expect(w.clipped).toBe(false);
  });
  it(`ends no later than now + ${PASS_HORIZON_DAYS} days and says so`, () => {
    const w = passWindow(now, now, new Date(now.getTime() + 30 * day))!;
    expect(w.to).toEqual(new Date(now.getTime() + PASS_HORIZON_DAYS * day));
    expect(w.clipped).toBe(true);
  });
  it('returns null when nothing of the range is in the next 10 days', () => {
    expect(passWindow(now, new Date(now.getTime() + 11 * day), new Date(now.getTime() + 12 * day))).toBeNull();
    expect(passWindow(now, new Date(now.getTime() - 3 * day), new Date(now.getTime() - day))).toBeNull();
  });
});
