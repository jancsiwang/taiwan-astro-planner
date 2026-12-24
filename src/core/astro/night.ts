// One night at a site: sun/twilight times, when the Moon is up, dark-sky windows and moonlight labels.
import type { Interval, Site, Target } from '../types';
import { formatTwTime, twNoonUtc } from '../time';
import { geometricAltitudeDeg, horizontalAt } from './body';
import { moonPhase, riseSet, twilight } from './riseSet';

const DAY_MS = 86_400_000;
const STEP_PAST_EVENT_MS = 1000;
const MAX_EVENTS = 16;
/** Sun centre altitude at geometric sunrise/sunset with standard refraction and semi-diameter. */
const SUN_DAY_ALT_DEG = -0.833;
const SUN_DARK_ALT_DEG = -18;

export type SkyState = 'day' | 'twilight' | 'dark';

export function skyStateAt(site: Site, t: Date): SkyState {
  const alt = geometricAltitudeDeg({ kind: 'sun' }, site, t);
  if (alt > SUN_DAY_ALT_DEG) return 'day';
  if (alt > SUN_DARK_ALT_DEG) return 'twilight';
  return 'dark';
}

/**
 * Intervals within [a, b) between successive "up" and "down" crossings.
 * nextUp/nextDown return the next crossing after `from`, or null if none within their search limit.
 */
export function intervalsBetweenCrossings(
  a: Date,
  b: Date,
  nextUp: (from: Date) => Date | null,
  nextDown: (from: Date) => Date | null,
): Interval[] {
  const firstUp = nextUp(a);
  const firstDown = nextDown(a);
  let up = firstDown !== null && (firstUp === null || firstDown < firstUp);
  let cur = a;
  const out: Interval[] = [];
  for (let i = 0; i < MAX_EVENTS && cur < b; i++) {
    if (up) {
      const down = nextDown(cur);
      const end = down && down < b ? down : b;
      out.push({ start: cur, end });
      if (!down || down >= b) break;
      cur = new Date(down.getTime() + STEP_PAST_EVENT_MS);
      up = false;
    } else {
      const rise = nextUp(cur);
      if (!rise || rise >= b) break;
      cur = rise;
      up = true;
    }
  }
  return out;
}

/** Times within [a, b) when the Moon's upper limb is above the (dip-corrected) horizon. */
export function moonUpIntervals(site: Site, a: Date, b: Date): Interval[] {
  const moon: Target = { kind: 'moon' };
  return intervalsBetweenCrossings(
    a,
    b,
    (from) => riseSet(moon, site, 'rise', from, 2),
    (from) => riseSet(moon, site, 'set', from, 2),
  );
}

/** Removes every `cut` interval from `base`. */
export function subtractIntervals(base: Interval, cuts: Interval[]): Interval[] {
  let parts: Interval[] = [base];
  for (const c of cuts) {
    const next: Interval[] = [];
    for (const p of parts) {
      if (c.end <= p.start || c.start >= p.end) {
        next.push(p);
        continue;
      }
      if (c.start > p.start) next.push({ start: p.start, end: c.start });
      if (c.end < p.end) next.push({ start: c.end, end: p.end });
    }
    parts = next;
  }
  return parts;
}

export interface NightSummary {
  twDate: string;
  sunset: Date | null;
  sunrise: Date | null;
  civilDusk: Date | null;
  civilDawn: Date | null;
  nauticalDusk: Date | null;
  nauticalDawn: Date | null;
  astroDusk: Date | null;
  astroDawn: Date | null;
  moonRise: Date | null;
  moonSet: Date | null;
  /** Moon above the horizon within the noon-to-noon window. */
  moonUp: Interval[];
  /** Astronomical night minus moonUp ("星空"). */
  darkWindows: Interval[];
  moonIllumination: number;
  moonPhaseName: string;
}

/** The night that starts on twDate: 12:00 UTC+8 to 12:00 UTC+8 next day. */
export function nightSummary(site: Site, twDate: string): NightSummary {
  const a = twNoonUtc(twDate);
  const b = new Date(a.getTime() + DAY_MS);
  const within = (t: Date | null) => (t && t >= a && t < b ? t : null);
  const sun: Target = { kind: 'sun' };
  const astroDusk = within(twilight(site, 'astronomical', 'dusk', a, 1));
  const astroDawn = within(twilight(site, 'astronomical', 'dawn', a, 1));
  const moonUp = moonUpIntervals(site, a, b);
  const darkWindows = astroDusk && astroDawn ? subtractIntervals({ start: astroDusk, end: astroDawn }, moonUp) : [];
  const midnight = new Date(a.getTime() + DAY_MS / 2);
  const phase = moonPhase(midnight);
  return {
    twDate,
    sunset: within(riseSet(sun, site, 'set', a, 1)),
    sunrise: within(riseSet(sun, site, 'rise', a, 1)),
    civilDusk: within(twilight(site, 'civil', 'dusk', a, 1)),
    civilDawn: within(twilight(site, 'civil', 'dawn', a, 1)),
    nauticalDusk: within(twilight(site, 'nautical', 'dusk', a, 1)),
    nauticalDawn: within(twilight(site, 'nautical', 'dawn', a, 1)),
    astroDusk,
    astroDawn,
    moonRise: within(riseSet({ kind: 'moon' }, site, 'rise', a, 1)),
    moonSet: within(riseSet({ kind: 'moon' }, site, 'set', a, 1)),
    moonUp,
    darkWindows,
    moonIllumination: phase.illumination,
    moonPhaseName: phase.name,
  };
}

export type MoonlightLabel =
  | { kind: 'none' }
  | { kind: 'afterMoonset'; at: Date }
  | { kind: 'beforeMoonrise'; at: Date }
  | { kind: 'moonlit'; illumination: number };

export function moonlightForWindow(site: Site, w: Interval): MoonlightLabel {
  const up = moonUpIntervals(site, w.start, w.end);
  if (up.length === 0) return { kind: 'none' };
  if (up.length === 1) {
    const [iv] = up;
    const startsAtWindow = iv.start.getTime() === w.start.getTime();
    const endsAtWindow = iv.end.getTime() === w.end.getTime();
    if (startsAtWindow && !endsAtWindow) return { kind: 'afterMoonset', at: iv.end };
    if (!startsAtWindow && endsAtWindow) return { kind: 'beforeMoonrise', at: iv.start };
  }
  const mid = new Date((w.start.getTime() + w.end.getTime()) / 2);
  return { kind: 'moonlit', illumination: moonPhase(mid).illumination };
}

export function moonlightAt(site: Site, t: Date): MoonlightLabel {
  return horizontalAt({ kind: 'moon' }, site, t).altitudeDeg > 0
    ? { kind: 'moonlit', illumination: moonPhase(t).illumination }
    : { kind: 'none' };
}

export function moonlightText(l: MoonlightLabel): string {
  switch (l.kind) {
    case 'none':
      return '無月光';
    case 'afterMoonset':
      return `月落後才可拍（月落 ${formatTwTime(l.at)}）`;
    case 'beforeMoonrise':
      return `月出前可拍（月出 ${formatTwTime(l.at)}）`;
    case 'moonlit':
      return `月光干擾（照明 ${Math.round(l.illumination * 100)}%）`;
  }
}
