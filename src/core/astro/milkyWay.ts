// Galactic centre as the Milky Way's representative point.
import * as A from 'astronomy-engine';
import type { HorizontalPos, Interval, Site } from '../types';
import { addMinutes, twDateString, twNoonUtc } from '../time';
import { astroBody, GALACTIC_CENTER, horizontalAt, observerOf } from './body';
import { intervalsBetweenCrossings, moonlightForWindow, skyStateAt, type MoonlightLabel } from './night';
import { culmination, riseSet, twilight } from './riseSet';

/** Minimum galactic-centre altitude counted as "visible" (geometric, refraction ~0.1 deg ignored). */
export const MILKY_WAY_MIN_ALT_DEG = 10;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function gcAbove(site: Site, a: Date, b: Date): Interval[] {
  const obs = observerOf(site);
  const search = (dir: 1 | -1) => (from: Date) => {
    const t = A.SearchAltitude(astroBody(GALACTIC_CENTER), obs, dir, from, 2, MILKY_WAY_MIN_ALT_DEG);
    return t ? t.date : null;
  };
  return intervalsBetweenCrossings(a, b, search(+1), search(-1));
}

function intersect(xs: Interval[], w: Interval): Interval[] {
  const out: Interval[] = [];
  for (const x of xs) {
    const start = x.start > w.start ? x.start : w.start;
    const end = x.end < w.end ? x.end : w.end;
    if (start < end) out.push({ start, end });
  }
  return out;
}

/** Galactic centre >= 10 deg while the Sun is below -18 deg, for the night starting on twDate. */
function darkVisible(site: Site, twDate: string): Interval[] {
  const a = twNoonUtc(twDate);
  const b = new Date(a.getTime() + DAY_MS);
  const dusk = twilight(site, 'astronomical', 'dusk', a, 1);
  const dawn = twilight(site, 'astronomical', 'dawn', a, 1);
  if (!dusk || !dawn || dusk >= b || dawn >= b) return [];
  return intersect(gcAbove(site, a, b), { start: dusk, end: dawn });
}

export interface MilkyWayNight {
  rise: Date | null;
  set: Date | null;
  culmination: { time: Date; pos: HorizontalPos };
  /** Each whole hour (UTC+8) of the night while the Sun is below the horizon. */
  hourly: { time: Date; pos: HorizontalPos }[];
  visibleDark: Interval[];
  /** Moonlight over the span of visibleDark; null when there is no such window. */
  moonlight: MoonlightLabel | null;
}

export function milkyWayNight(site: Site, twDate: string): MilkyWayNight {
  const a = twNoonUtc(twDate);
  const b = new Date(a.getTime() + DAY_MS);
  const within = (t: Date | null) => (t && t < b ? t : null);
  const hourly: { time: Date; pos: HorizontalPos }[] = [];
  for (let t = a; t < b; t = new Date(t.getTime() + HOUR_MS)) {
    if (skyStateAt(site, t) !== 'day') hourly.push({ time: t, pos: horizontalAt(GALACTIC_CENTER, site, t) });
  }
  const visibleDark = darkVisible(site, twDate);
  const moonlight = visibleDark.length
    ? moonlightForWindow(site, { start: visibleDark[0].start, end: visibleDark[visibleDark.length - 1].end })
    : null;
  return {
    rise: within(riseSet(GALACTIC_CENTER, site, 'rise', a, 1)),
    set: within(riseSet(GALACTIC_CENTER, site, 'set', a, 1)),
    culmination: culmination(GALACTIC_CENTER, site, a),
    hourly,
    visibleDark,
    moonlight,
  };
}

/** Weekly samples through the year: hours of dark sky with the galactic centre >= 10 deg (Moon ignored). */
export function milkyWaySeason(site: Site, year: number): { twDate: string; darkVisibleHours: number }[] {
  const out: { twDate: string; darkVisibleHours: number }[] = [];
  for (let t = twNoonUtc(`${year}-01-01`); twDateString(t).startsWith(String(year)); t = addMinutes(t, 7 * 24 * 60)) {
    const twDate = twDateString(t);
    const ms = darkVisible(site, twDate).reduce((s, w) => s + w.end.getTime() - w.start.getTime(), 0);
    out.push({ twDate, darkVisibleHours: ms / HOUR_MS });
  }
  return out;
}
