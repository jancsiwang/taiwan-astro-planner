// Solar and lunar eclipses visible from a site within the next N years.
import * as A from 'astronomy-engine';
import type { HorizontalPos, Site } from '../types';
import { horizontalAt, observerOf } from './body';

export interface EclipsePhase {
  label: string;
  time: Date;
  pos: HorizontalPos;
  /** The Sun (solar) or Moon (lunar) is above the horizon at this phase. */
  visible: boolean;
}

const YEAR_MS = 365.25 * 86_400_000;
const MIN_MS = 60_000;

export interface SolarEclipseResult {
  kind: 'partial' | 'annular' | 'total';
  obscuration: number;
  phases: EclipsePhase[];
}

export function solarEclipsesVisible(site: Site, from: Date, years = 10): SolarEclipseResult[] {
  const obs = observerOf(site);
  const until = from.getTime() + years * YEAR_MS;
  const out: SolarEclipseResult[] = [];
  const phase = (label: string, ev: A.EclipseEvent): EclipsePhase => {
    const pos = horizontalAt({ kind: 'sun' }, site, ev.time.date);
    return { label, time: ev.time.date, pos, visible: pos.altitudeDeg > 0 };
  };
  for (let e = A.SearchLocalSolarEclipse(from, obs); e.peak.time.date.getTime() < until; e = A.NextLocalSolarEclipse(e.peak.time, obs)) {
    const phases = [phase('初虧', e.partial_begin)];
    if (e.total_begin) phases.push(phase('食既', e.total_begin));
    phases.push(phase('食甚', e.peak));
    if (e.total_end) phases.push(phase('生光', e.total_end));
    phases.push(phase('復圓', e.partial_end));
    if (phases.some((p) => p.visible)) {
      out.push({ kind: e.kind as SolarEclipseResult['kind'], obscuration: e.obscuration, phases });
    }
  }
  return out;
}

export interface LunarEclipseResult {
  kind: 'penumbral' | 'partial' | 'total';
  obscuration: number;
  phases: EclipsePhase[];
}

export function lunarEclipsesVisible(site: Site, from: Date, years = 10): LunarEclipseResult[] {
  const until = from.getTime() + years * YEAR_MS;
  const out: LunarEclipseResult[] = [];
  const phase = (label: string, t: Date): EclipsePhase => {
    const pos = horizontalAt({ kind: 'moon' }, site, t);
    return { label, time: t, pos, visible: pos.altitudeDeg > 0 };
  };
  for (let e = A.SearchLunarEclipse(from); e.peak.date.getTime() < until; e = A.NextLunarEclipse(e.peak)) {
    const peak = e.peak.date.getTime();
    // Contacts are peak ± semi-duration (minutes) of each phase.
    const at = (offsetMin: number) => new Date(peak + offsetMin * MIN_MS);
    const phases: EclipsePhase[] = [phase('半影食始', at(-e.sd_penum))];
    if (e.sd_partial > 0) phases.push(phase('初虧', at(-e.sd_partial)));
    if (e.sd_total > 0) phases.push(phase('食既', at(-e.sd_total)));
    phases.push(phase('食甚', at(0)));
    if (e.sd_total > 0) phases.push(phase('生光', at(e.sd_total)));
    if (e.sd_partial > 0) phases.push(phase('復圓', at(e.sd_partial)));
    phases.push(phase('半影食終', at(e.sd_penum)));
    if (phases.some((p) => p.visible)) {
      out.push({ kind: e.kind as LunarEclipseResult['kind'], obscuration: e.obscuration, phases });
    }
  }
  return out;
}
