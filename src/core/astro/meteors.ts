// Major meteor showers (IMO working list), J2000 solar longitude and the peak night at a site.
import * as A from 'astronomy-engine';
import type { HorizontalPos, Site, Target } from '../types';
import { twDateString } from '../time';
import { horizontalAt } from './body';
import { moonlightAt, moonlightForWindow, nightSummary, skyStateAt, type MoonlightLabel, type SkyState } from './night';

export interface MeteorShower {
  /** IAU three-letter code. */
  id: string;
  name: string;
  /** Solar longitude of the maximum, J2000 equinox. */
  maxSolarLongitudeDeg: number;
  raDeg: number;
  decDeg: number;
  /** As printed by IMO, e.g. "110+". */
  zhr: string;
  velocityKmS: number;
  /** Activity period, month/day. */
  activity: string;
  source: string;
}

const IMO_2027 = 'IMO Meteor Shower Calendar 2027, Table 5 (https://www.imo.net/files/data/calendar/cal2027.pdf)';

/** Values from the IMO 2027 calendar, Table 5; maxima repeat each year at the same solar longitude. */
export const METEOR_SHOWERS: MeteorShower[] = [
  { id: 'QUA', name: '象限儀座流星雨', maxSolarLongitudeDeg: 283.15, raDeg: 230, decDeg: 49, zhr: '80+', velocityKmS: 41, activity: '12/28–1/12', source: IMO_2027 },
  { id: 'LYR', name: '天琴座流星雨', maxSolarLongitudeDeg: 32.32, raDeg: 271, decDeg: 34, zhr: '18', velocityKmS: 49, activity: '4/14–4/30', source: IMO_2027 },
  { id: 'ETA', name: '寶瓶座η流星雨', maxSolarLongitudeDeg: 45.5, raDeg: 338, decDeg: -1, zhr: '50', velocityKmS: 66, activity: '4/19–5/28', source: IMO_2027 },
  { id: 'PER', name: '英仙座流星雨', maxSolarLongitudeDeg: 140.0, raDeg: 48, decDeg: 58, zhr: '110+', velocityKmS: 59, activity: '7/17–8/24', source: IMO_2027 },
  { id: 'ORI', name: '獵戶座流星雨', maxSolarLongitudeDeg: 208, raDeg: 95, decDeg: 16, zhr: '20', velocityKmS: 66, activity: '10/2–11/7', source: IMO_2027 },
  { id: 'LEO', name: '獅子座流星雨', maxSolarLongitudeDeg: 235.27, raDeg: 152, decDeg: 22, zhr: '15+', velocityKmS: 71, activity: '11/6–11/30', source: IMO_2027 },
  { id: 'GEM', name: '雙子座流星雨', maxSolarLongitudeDeg: 262.2, raDeg: 112, decDeg: 33, zhr: '150', velocityKmS: 35, activity: '12/4–12/20', source: IMO_2027 },
  { id: 'URS', name: '小熊座流星雨', maxSolarLongitudeDeg: 270.7, raDeg: 217, decDeg: 76, zhr: '10', velocityKmS: 33, activity: '12/17–12/26', source: IMO_2027 },
];

export function radiantTarget(s: MeteorShower): Target {
  return { kind: 'star', id: `meteor-${s.id}`, name: `${s.name}輻射點`, raHours: s.raDeg / 15, decDeg: s.decDeg };
}

/** Geocentric solar longitude referred to the J2000 ecliptic and equinox (as IMO uses). */
export function solarLongitudeJ2000Deg(t: Date): number {
  const ecl = A.RotateVector(A.Rotation_EQJ_ECL(), A.GeoVector(A.Body.Sun, t, true));
  return A.SphereFromVector(ecl).lon;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const SAMPLE_MS = 5 * 60_000;

/** Signed difference a − b wrapped to (−180, 180]. */
function wrap180(d: number): number {
  const x = ((d % 360) + 360) % 360;
  return x > 180 ? x - 360 : x;
}

/** Instant within the calendar year (UTC+8) when the J2000 solar longitude reaches `lonDeg`. */
function solarLongitudeCrossing(lonDeg: number, year: number): Date {
  const f = (t: A.AstroTime) => wrap180(solarLongitudeJ2000Deg(t.date) - lonDeg);
  const start = new Date(`${year}-01-01T00:00:00+08:00`).getTime();
  for (let d = 0; d < 366; d++) {
    const t1 = new Date(start + d * DAY_MS);
    const t2 = new Date(start + (d + 1) * DAY_MS);
    const f1 = f(A.MakeTime(t1));
    const f2 = f(A.MakeTime(t2));
    if (f1 <= 0 && f2 > 0 && f2 - f1 < 10) {
      const hit = A.Search(f, A.MakeTime(t1), A.MakeTime(t2), { dt_tolerance_seconds: 1 });
      if (hit) return hit.date;
    }
  }
  throw new Error(`solar longitude ${lonDeg} not reached in ${year}`);
}

export interface MeteorPeak {
  peak: Date;
  radiantAtPeak: HorizontalPos;
  skyAtPeak: SkyState;
  /** Highest radiant during astronomical night, in the night (of the peak and its two neighbours) nearest the peak. */
  bestDark: { time: Date; pos: HorizontalPos } | null;
  /** Moonlight over the chosen astronomical night (e.g. "shoot before moonrise"). */
  moonlight: MoonlightLabel;
  /** Moon at the bestDark instant; null without bestDark. */
  moonAtBest: MoonlightLabel | null;
}

/** Highest radiant (5-min samples) in the astronomical night starting at noon UTC+8 of twDate. */
function bestInNight(target: Target, site: Site, twDate: string) {
  const n = nightSummary(site, twDate);
  if (!n.astroDusk || !n.astroDawn) return null;
  let best: { time: Date; pos: HorizontalPos } | null = null;
  for (let t = n.astroDusk.getTime(); t <= n.astroDawn.getTime(); t += SAMPLE_MS) {
    const time = new Date(t);
    const pos = horizontalAt(target, site, time);
    if (pos.altitudeDeg > 0 && (!best || pos.altitudeDeg > best.pos.altitudeDeg)) best = { time, pos };
  }
  // Include astronomical dawn itself so the end of the night is not skipped by the 5-min grid.
  const endPos = horizontalAt(target, site, n.astroDawn);
  if (endPos.altitudeDeg > 0 && (!best || endPos.altitudeDeg > best.pos.altitudeDeg)) best = { time: n.astroDawn, pos: endPos };
  return best ? { best, night: { start: n.astroDusk, end: n.astroDawn } } : null;
}

export function meteorPeak(shower: MeteorShower, year: number, site: Site): MeteorPeak {
  const target = radiantTarget(shower);
  const peak = solarLongitudeCrossing(shower.maxSolarLongitudeDeg, year);
  // The night that contains the peak starts at noon UTC+8 before it.
  const peakNight = new Date(peak.getTime() - 12 * HOUR_MS);
  // The night holding the peak and its neighbours; keep the one whose best dark time is nearest the
  // peak (a daytime peak may be closer to the previous morning than to the following night).
  const gap = (c: { best: { time: Date } }) => Math.abs(c.best.time.getTime() - peak.getTime());
  const chosen =
    [0, -1, 1]
      .map((k) => bestInNight(target, site, twDateString(new Date(peakNight.getTime() + k * DAY_MS))))
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => gap(a) - gap(b))[0] ?? null;
  return {
    peak,
    radiantAtPeak: horizontalAt(target, site, peak),
    skyAtPeak: skyStateAt(site, peak),
    bestDark: chosen ? chosen.best : null,
    moonlight: chosen ? moonlightForWindow(site, chosen.night) : moonlightAt(site, peak),
    moonAtBest: chosen ? moonlightAt(site, chosen.best.time) : null,
  };
}
