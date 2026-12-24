// Rise/set with horizon dip, twilight, culmination and Moon phase.
import * as A from 'astronomy-engine';
import type { HorizontalPos, Site, Target } from '../types';
import { astroBody, horizontalAt, observerOf } from './body';

/**
 * Sea-level horizon plus the dip caused by the observer's elevation. astronomy-engine
 * models this as ground at sea level (observer.height − metersAboveGround = 0) with the observer
 * `metersAboveGround` above it; refraction uses sea-level air density. Terrain blocking is ignored.
 */
export function riseSet(target: Target, site: Site, dir: 'rise' | 'set', start: Date, limitDays: number): Date | null {
  const h = Math.max(0, site.elevationM);
  const obs = new A.Observer(site.lat, site.lon, h);
  const t = A.SearchRiseSet(astroBody(target), obs, dir === 'rise' ? +1 : -1, start, limitDays, h);
  return t ? t.date : null;
}

const TWILIGHT_ALT_DEG = { civil: -6, nautical: -12, astronomical: -18 } as const;

/** Sun centre crossing −6/−12/−18 deg (no refraction, by convention). */
export function twilight(
  site: Site,
  kind: keyof typeof TWILIGHT_ALT_DEG,
  which: 'dawn' | 'dusk',
  start: Date,
  limitDays: number,
): Date | null {
  const t = A.SearchAltitude(A.Body.Sun, observerOf(site), which === 'dawn' ? +1 : -1, start, limitDays, TWILIGHT_ALT_DEG[kind]);
  return t ? t.date : null;
}

/** Next upper culmination (hour angle 0) after start. */
export function culmination(target: Target, site: Site, start: Date): { time: Date; pos: HorizontalPos } {
  const ev = A.SearchHourAngle(astroBody(target), observerOf(site), 0, start, +1);
  return { time: ev.time.date, pos: horizontalAt(target, site, ev.time.date) };
}

const PHASE_NAMES = ['新月', '眉月', '上弦月', '盈凸月', '滿月', '虧凸月', '下弦月', '殘月'];

/** Eight 45-degree sectors of the Moon–Sun ecliptic elongation, centred on 0, 45, ... 315 deg. */
export function phaseName(angleDeg: number): string {
  const a = ((angleDeg % 360) + 360) % 360;
  return PHASE_NAMES[Math.floor(((a + 22.5) % 360) / 45)];
}

export function moonPhase(t: Date): { phaseAngleDeg: number; illumination: number; name: string } {
  const angle = A.MoonPhase(t);
  return { phaseAngleDeg: angle, illumination: A.Illumination(A.Body.Moon, t).phase_fraction, name: phaseName(angle) };
}
