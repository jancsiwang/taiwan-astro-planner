import { describe, expect, it } from 'vitest';
import { geometricAltitudeDeg } from '../astro/body';
import { fieldOfViewDeg, projectDir, type Lens, type ViewDir } from '../view/lens';
import { occlusion } from '../view/sky';
import type { Skyline } from '../view/skyline';
import fixture from './fixtures/celestrak-20261210.json';
import { mergeCrossings, satelliteCrossings, splitWindow, type FrameCrossing } from './frameCrossings';
import { observeSatellite, parseOmmList, type Satellite } from './orbit';
import { findVisiblePasses, type VisiblePass } from './passes';

const WULING = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };
const [ISS, CSS] = parseOmmList(fixture).sats;
const FROM = new Date('2026-12-10T00:00:00Z');
const TO = new Date('2026-12-20T00:00:00Z');
const R2D = 180 / Math.PI;
const SUN = { kind: 'sun' } as const;

const NORMAL: Lens = { focalMm: 50, crop: 1, orientation: 'landscape' };
/** About 2.0° × 1.3°. */
const NARROW: Lens = { focalMm: 687, crop: 1.5, orientation: 'landscape' };
/** About 0.43° × 0.29°. */
const TINY: Lens = { focalMm: 800, crop: 6, orientation: 'landscape' };
const WIDE: Lens = { focalMm: 14, crop: 1, orientation: 'landscape' };

const issPasses = findVisiblePasses(ISS, WULING, FROM, TO);
const passAt = (passes: VisiblePass[], maxIso: string) =>
  passes.find((p) => Math.abs(p.max.time.getTime() - Date.parse(maxIso)) <= 30_000)!;
/** Rise-to-set ISS pass, 2026-12-10 21:00:45–21:06:22 UTC, max 25° (Heavens-Above, see passes.test.ts). */
const RISE_SET = passAt(issPasses, '2026-12-10T21:03:33Z');
/** ISS pass that starts high when the ISS leaves Earth's shadow, 2026-12-12 21:03:51 UTC at 64°. */
const HIGH = passAt(issPasses, '2026-12-12T21:03:51Z');
/** ISS pass that starts when the ISS leaves Earth's shadow, 2026-12-11 20:14:35 UTC. */
const FROM_SHADOW = passAt(issPasses, '2026-12-11T20:15:28Z');

const sec = (ms: number) => Math.floor(ms / 1000) * 1000;
const around = (p: VisiblePass, marginMs: number) => ({ from: new Date(sec(p.start.time.getTime() - marginMs)), to: new Date(sec(p.end.time.getTime() + marginMs)) });
const dirAt = (sat: Satellite, t: Date): ViewDir => {
  const v = observeSatellite(sat, WULING, t)!;
  return { azimuthDeg: v.azimuthDeg, altitudeDeg: v.altitudeDeg };
};

function skyline(angle: number, noData: 0 | 1): Skyline {
  const n = 3600;
  return {
    azStepDeg: 0.1,
    angleDeg: new Float32Array(n).fill(angle),
    distanceM: new Float32Array(n).fill(1000),
    noData: new Uint8Array(n).fill(noData),
    rayMaxAngle: () => ({ angleDeg: angle, noData: noData === 1 }),
  };
}

/** In the frame geometrically, ignoring sunlight, the Sun and terrain. */
function inFrame(sat: Satellite, view: ViewDir, lens: Lens, t: Date): boolean {
  const v = observeSatellite(sat, WULING, t);
  if (!v) return false;
  const p = projectDir(view, { azimuthDeg: v.azimuthDeg, altitudeDeg: v.altitudeDeg });
  const f = fieldOfViewDeg(lens);
  return !!p && Math.abs(p.x) <= Math.tan(f.horizontalDeg / 2 / R2D) && Math.abs(p.y) <= Math.tan(f.verticalDeg / 2 / R2D);
}

/** Every whole second from `from`: the conditions for a crossing, written out independently of the search. */
function bruteForce(sat: Satellite, from: Date, to: Date, view: ViewDir, lens: Lens, sky: Skyline | null): { enter: number; exit: number }[] {
  const runs: { enter: number; exit: number }[] = [];
  let run: { enter: number; exit: number } | null = null;
  for (let ms = from.getTime(); ms <= to.getTime(); ms += 1000) {
    const t = new Date(ms);
    const v = observeSatellite(sat, WULING, t);
    const pos = v && { azimuthDeg: v.azimuthDeg, altitudeDeg: v.altitudeDeg };
    // Below the sea-level horizon of the camera's elevation the Earth itself is in the way.
    const dipDeg = Math.acos(6_371_000 / (6_371_000 + WULING.elevationM)) * R2D;
    const ok =
      !!v &&
      !!pos &&
      v.altitudeDeg > -dipDeg &&
      inFrame(sat, view, lens, t) &&
      v.sunlit &&
      geometricAltitudeDeg(SUN, WULING, t) < -6 &&
      (sky === null || occlusion(pos, sky) !== 'hidden');
    if (ok) {
      if (!run) run = { enter: ms, exit: ms };
      run.exit = ms;
    } else if (run) {
      runs.push(run);
      run = null;
    }
  }
  if (run) runs.push(run);
  return runs;
}

/** Degrees from the frame's nearest edge, measured in the camera's horizontal and vertical angles. */
function edgeDistanceDeg(sat: Satellite, view: ViewDir, lens: Lens, t: Date): number {
  const v = observeSatellite(sat, WULING, t)!;
  const p = projectDir(view, { azimuthDeg: v.azimuthDeg, altitudeDeg: v.altitudeDeg })!;
  const f = fieldOfViewDeg(lens);
  const dx = Math.abs(Math.atan(Math.abs(p.x)) * R2D - f.horizontalDeg / 2);
  const dy = Math.abs(Math.atan(Math.abs(p.y)) * R2D - f.verticalDeg / 2);
  return Math.min(dx, dy);
}

const expectSameAsBruteForce = (got: FrameCrossing[], want: { enter: number; exit: number }[]) => {
  expect(got).toHaveLength(want.length);
  got.forEach((c, i) => {
    expect(Math.abs(c.enter.getTime() - want[i].enter)).toBeLessThanOrEqual(1000);
    expect(Math.abs(c.exit.getTime() - want[i].exit)).toBeLessThanOrEqual(1000);
  });
};

describe('satelliteCrossings', () => {
  it('lists the ISS when the frame is aimed at a known pass maximum, inside the visible interval of that pass', () => {
    const { from, to } = around(RISE_SET, 600_000);
    const view = { azimuthDeg: RISE_SET.max.azimuthDeg, altitudeDeg: RISE_SET.max.altitudeDeg };
    const got = satelliteCrossings(ISS, WULING, from, to, view, NORMAL, null);
    expect(got).toHaveLength(1);
    const c = got[0];
    expect(c.noradId).toBe(25544);
    expect(c.enter.getTime()).toBeGreaterThanOrEqual(RISE_SET.start.time.getTime() - 1000);
    expect(c.exit.getTime()).toBeLessThanOrEqual(RISE_SET.end.time.getTime() + 1000);
    expect(c.enter.getTime()).toBeLessThan(RISE_SET.max.time.getTime());
    expect(c.exit.getTime()).toBeGreaterThan(RISE_SET.max.time.getTime());
    expect(c.maxAltDeg).toBeCloseTo(RISE_SET.max.altitudeDeg, 0);
    expect(c.sky).toBe(RISE_SET.sky);
    // No skyline given: terrain is unknown.
    expect(c.terrainUnknown).toBe(true);
    expect(c.track.length).toBeGreaterThan(2);
  });

  it('enters and leaves at the frame edge, within 0.1°', () => {
    const { from, to } = around(RISE_SET, 600_000);
    for (const lens of [NORMAL, NARROW]) {
      const view = { azimuthDeg: RISE_SET.max.azimuthDeg, altitudeDeg: RISE_SET.max.altitudeDeg };
      const [c] = satelliteCrossings(ISS, WULING, from, to, view, lens, null);
      expect(edgeDistanceDeg(ISS, view, lens, c.enter)).toBeLessThanOrEqual(0.1);
      expect(edgeDistanceDeg(ISS, view, lens, c.exit)).toBeLessThanOrEqual(0.1);
    }
  });

  it('lists nothing when the frame is turned away', () => {
    const { from, to } = around(RISE_SET, 600_000);
    const view = { azimuthDeg: (RISE_SET.max.azimuthDeg + 180) % 360, altitudeDeg: RISE_SET.max.altitudeDeg };
    expect(satelliteCrossings(ISS, WULING, from, to, view, NORMAL, null)).toEqual([]);
  });

  it('lists nothing while the satellite is in Earth’s shadow', () => {
    const t = new Date(FROM_SHADOW.start.time.getTime() - 40_000);
    const view = dirAt(ISS, t);
    const from = new Date(sec(t.getTime() - 120_000));
    const to = new Date(sec(t.getTime() + 30_000));
    expect(inFrame(ISS, view, NARROW, t)).toBe(true);
    expect(observeSatellite(ISS, WULING, t)!.sunlit).toBe(false);
    expect(satelliteCrossings(ISS, WULING, from, to, view, NARROW, null)).toEqual([]);
  });

  it('lists nothing while the Sun is above −6°', () => {
    const day = findVisiblePasses(ISS, WULING, FROM, TO, { sunMaxAltDeg: 90 }).find((p) => geometricAltitudeDeg(SUN, WULING, p.max.time) > 10)!;
    const view = { azimuthDeg: day.max.azimuthDeg, altitudeDeg: day.max.altitudeDeg };
    const { from, to } = around(day, 60_000);
    expect(inFrame(ISS, view, NORMAL, day.max.time)).toBe(true);
    expect(observeSatellite(ISS, WULING, day.max.time)!.sunlit).toBe(true);
    expect(satelliteCrossings(ISS, WULING, from, to, view, NORMAL, null)).toEqual([]);
  });

  it('lists nothing behind the terrain, and marks terrain unknown where the skyline has no data', () => {
    const { from, to } = around(RISE_SET, 600_000);
    const view = { azimuthDeg: RISE_SET.max.azimuthDeg, altitudeDeg: RISE_SET.max.altitudeDeg };
    expect(satelliteCrossings(ISS, WULING, from, to, view, NORMAL, skyline(60, 0))).toEqual([]);
    const clear = satelliteCrossings(ISS, WULING, from, to, view, NORMAL, skyline(0, 0));
    expect(clear).toHaveLength(1);
    expect(clear[0].terrainUnknown).toBe(false);
    const unknown = satelliteCrossings(ISS, WULING, from, to, view, NORMAL, skyline(-90, 1));
    expect(unknown).toHaveLength(1);
    expect(unknown[0].terrainUnknown).toBe(true);
  });

  it('lists nothing below the sea-level horizon, even without a skyline', () => {
    // A frame 30° below the horizon: the ISS passes through it, sunlit, at night, behind the Earth.
    const from = new Date('2026-12-12T12:00:00Z');
    const to = new Date('2026-12-12T16:00:00Z');
    const view = { azimuthDeg: 180, altitudeDeg: -30 };
    const t = Array.from({ length: 4 * 3600 }, (_, i) => new Date(from.getTime() + i * 1000)).find((x) => inFrame(ISS, view, WIDE, x) && observeSatellite(ISS, WULING, x)!.sunlit);
    expect(t).toBeDefined();
    expect(satelliteCrossings(ISS, WULING, from, to, view, WIDE, null)).toEqual([]);
  });

  it('gives the same crossings when the window is checked in pieces and merged', () => {
    const from = new Date('2026-12-12T18:00:00Z');
    const to = new Date('2026-12-13T00:00:00Z');
    const view = { azimuthDeg: 0, altitudeDeg: 80 };
    const whole = satelliteCrossings(ISS, WULING, from, to, view, WIDE, null);
    const pieces = splitWindow(from, to, 15 * 60_000);
    expect(pieces).toHaveLength(24);
    expect(pieces[0][0]).toEqual(from);
    expect(pieces[23][1]).toEqual(to);
    pieces.slice(1).forEach(([a], i) => expect(a).toEqual(pieces[i][1]));
    // A piece boundary inside a crossing: pieces of 50 s cut every crossing several times.
    for (const ms of [15 * 60_000, 50_000]) {
      const merged = mergeCrossings(splitWindow(from, to, ms).flatMap(([a, b]) => satelliteCrossings(ISS, WULING, a, b, view, WIDE, null)));
      expect(merged.map((c) => [c.enter.getTime(), c.exit.getTime(), c.maxAltDeg, c.sky, c.terrainUnknown])).toEqual(
        whole.map((c) => [c.enter.getTime(), c.exit.getTime(), c.maxAltDeg, c.sky, c.terrainUnknown]),
      );
      merged.forEach((c, i) => expect(c.track).toHaveLength(whole[i].track.length));
    }
    expect(whole.length).toBeGreaterThan(0);
  });

  it('gives the same crossings as checking every second, for normal, 2° and wide frames', () => {
    const cases: [Satellite, Date, Date, ViewDir, Lens][] = [
      [ISS, ...Object.values(around(RISE_SET, 600_000)) as [Date, Date], { azimuthDeg: RISE_SET.max.azimuthDeg, altitudeDeg: RISE_SET.max.altitudeDeg }, NORMAL],
      [ISS, ...Object.values(around(RISE_SET, 600_000)) as [Date, Date], dirAt(ISS, new Date(RISE_SET.max.time.getTime() + 20_000)), NARROW],
      [ISS, ...Object.values(around(HIGH, 600_000)) as [Date, Date], dirAt(ISS, new Date(HIGH.start.time.getTime() + 30_000)), NARROW],
      // Six hours of dawn sky around the zenith with a 14 mm lens: several passes of both stations.
      [ISS, new Date('2026-12-12T18:00:00Z'), new Date('2026-12-13T00:00:00Z'), { azimuthDeg: 0, altitudeDeg: 80 }, WIDE],
      [CSS, new Date('2026-12-12T08:00:00Z'), new Date('2026-12-12T14:00:00Z'), { azimuthDeg: 300, altitudeDeg: 40 }, WIDE],
    ];
    let total = 0;
    for (const [sat, from, to, view, lens] of cases) {
      const want = bruteForce(sat, from, to, view, lens, null);
      total += want.length;
      expectSameAsBruteForce(satelliteCrossings(sat, WULING, from, to, view, lens, null), want);
    }
    // The cases are not empty: every one of them has at least one crossing.
    expect(total).toBeGreaterThanOrEqual(cases.length);
  });

  it('finds a crossing shorter than one second that falls between two whole seconds', () => {
    // The ISS crosses a 0.43° frame centred on its position half a second after a whole second.
    const t0 = sec(HIGH.start.time.getTime()) + 30_000;
    const view = dirAt(ISS, new Date(t0 + 500));
    const from = new Date(t0 - 60_000);
    const to = new Date(t0 + 60_000);
    expect(bruteForce(ISS, from, to, view, TINY, null)).toEqual([]);
    const got = satelliteCrossings(ISS, WULING, from, to, view, TINY, null);
    expect(got).toHaveLength(1);
    expect(got[0].enter.getTime()).toBeGreaterThan(t0);
    expect(got[0].exit.getTime()).toBeLessThan(t0 + 1000);
  });

  it('cuts a crossing at the ends of the exposure', () => {
    const view = { azimuthDeg: RISE_SET.max.azimuthDeg, altitudeDeg: RISE_SET.max.altitudeDeg };
    const from = new Date(sec(RISE_SET.max.time.getTime()));
    const to = new Date(from.getTime() + 5_000);
    const [c] = satelliteCrossings(ISS, WULING, from, to, view, NORMAL, null);
    expect(c.enter.getTime()).toBe(from.getTime());
    expect(c.exit.getTime()).toBe(to.getTime());
  });
});
