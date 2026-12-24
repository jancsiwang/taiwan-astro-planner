// Rise and set behind the terrain skyline, shown under the horizon times in 當晚 and 事件查詢.
import { useEffect, useMemo, useState } from 'react';
import { terrainRiseSet, type RiseSetBody, type TerrainEvent } from '../core/astro/terrainRiseSet';
import type { Site } from '../core/types';
import type { Skyline } from '../core/view/skyline';
import { fmtAz, fmtDeg, fmtTwSec, yieldToBrowser } from './fmt';
import type { SkylineRun } from './useSkyline';

/** What the terrain times can be computed from: the camera's skyline, or why there is none yet. */
export type TerrainSource =
  | { kind: 'noCamera' }
  | { kind: 'waiting'; text: string; run: SkylineRun | null }
  | { kind: 'ready'; site: Site; skyline: Skyline; noDataRays: number };

export const siteKey = (s: Site) => `${s.lat},${s.lon},${s.elevationM}`;

/**
 * Builds the terrain source for the camera site, given the skyline run for that site. `camera` is the pin's state:
 * 'loading'/'noElevation' while its ground elevation is unknown (the latter until a value is typed).
 */
export function terrainSource(cameraSite: Site | null, camera: 'none' | 'loading' | 'noElevation' | 'ready', run: SkylineRun): TerrainSource {
  if (camera === 'none') return { kind: 'noCamera' };
  if (!cameraSite) return { kind: 'waiting', text: camera === 'noElevation' ? '拍攝點沒有高程資料，請在「圖釘」分頁輸入高程' : '讀取拍攝點高程中…', run: null };
  if (run.skyline) return { kind: 'ready', site: cameraSite, skyline: run.skyline, noDataRays: run.noDataRays };
  if (run.status === 'error') return { kind: 'waiting', text: `無法計算地形天際線（${run.error}）`, run };
  if (run.status === 'cancelled') return { kind: 'waiting', text: '地形天際線已取消', run };
  const p = run.progress;
  const text = !p ? '列出需要的地形圖磚…' : p.phase === 'tiles' ? `讀取地形圖磚 ${p.done} / ${p.total}` : `計算天際線 ${p.done} / ${p.total} 個方位`;
  return { kind: 'waiting', text: `地形天際線計算中：${text}`, run };
}

/** The source for times seen from `site`: a skyline computed for another site is never used (the camera's is the only one). */
export function terrainForSite(source: TerrainSource, site: Site): TerrainSource {
  if (source.kind !== 'ready' || siteKey(source.site) === siteKey(site)) return source;
  return { kind: 'waiting', text: '地形天際線不屬於目前的觀測位置，不顯示地形遮蔽後的時刻', run: null };
}

function durationText(min: number): string {
  const m = Math.round(Math.abs(min));
  return m >= 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分` : `${m} 分`;
}

export function terrainEventText(e: TerrainEvent, dir: 'rise' | 'set'): string {
  switch (e.kind) {
    case 'never':
      return dir === 'rise' ? '當天被地形擋住，沒有出現' : '當天被地形擋住，沒有露出';
    case 'noData':
      return `無地形資料，無法判斷（${fmtTwSec(e.time)} 前後，方位 ${fmtAz(e.azimuthDeg)}）`;
    case 'found': {
      const verb = dir === 'rise' ? '出現' : '沒入';
      const m = Math.round(e.differenceMin);
      const diff = m === 0 ? '地形的影響不到 1 分' : `比沒有地形遮擋時${(dir === 'rise') === m > 0 ? '晚' : '早'} ${durationText(m)}`;
      return `${fmtTwSec(e.time)} ${verb}（方位 ${fmtAz(e.azimuthDeg)}、仰角 ${fmtDeg(e.altitudeDeg)}），${diff}`;
    }
  }
}

/** A computed terrain time, or a note that it is still being computed. */
export function TerrainResult(props: { event: TerrainEvent | undefined; dir: 'rise' | 'set' }) {
  if (!props.event) return <span className="muted">計算中…</span>;
  return <span className={props.event.kind === 'found' ? '' : 'warn'}>{terrainEventText(props.event, props.dir)}</span>;
}

/** Terrain work runs about this long, ms, before it lets the browser respond again. */
export const SLICE_MS = 10;

/**
 * Runs `work` on each item in order, in slices of about sliceMs (at least one item each), and lets other tasks
 * run between slices so the page keeps responding. Each slice's results go to onSlice. Stops once cancelled().
 */
export async function runInSlices<T, R>(
  items: readonly T[],
  work: (item: T) => R,
  onSlice: (done: [T, R][]) => void,
  cancelled: () => boolean,
  sliceMs = SLICE_MS,
  now = () => performance.now(),
): Promise<void> {
  let i = 0;
  while (i < items.length && !cancelled()) {
    const start = now();
    const done: [T, R][] = [];
    do {
      done.push([items[i], work(items[i])]);
      i++;
    } while (i < items.length && now() - start < sliceMs);
    onSlice(done);
    if (i < items.length) await yieldToBrowser();
  }
}

/** One terrain time to compute for a list row: the horizon rise or set of the Sun or Moon at horizonTime. */
export interface TerrainJob {
  key: string;
  target: RiseSetBody;
  dir: 'rise' | 'set';
  horizonTime: Date;
}

const NO_EVENTS: ReadonlyMap<string, TerrainEvent> = new Map();

/**
 * Terrain times for many rows (事件查詢), computed in slices so the page keeps responding. The map fills in
 * slice by slice; a row missing from it is still being computed.
 */
export function useTerrainEvents(jobs: readonly TerrainJob[] | null, source: TerrainSource): ReadonlyMap<string, TerrainEvent> {
  const ready = source.kind === 'ready' ? source : null;
  const skyline = ready?.skyline ?? null;
  const site = ready ? siteKey(ready.site) : null;
  const [state, setState] = useState<{ jobs: readonly TerrainJob[] | null; skyline: Skyline | null; site: string | null; events: ReadonlyMap<string, TerrainEvent> }>({
    jobs: null,
    skyline: null,
    site: null,
    events: NO_EVENTS,
  });
  useEffect(() => {
    if (!jobs || !ready) return;
    let stop = false;
    const events = new Map<string, TerrainEvent>();
    setState({ jobs, skyline, site, events: NO_EVENTS });
    runInSlices(
      jobs,
      (j) => terrainRiseSet(j.target, ready.site, ready.skyline, j.dir, j.horizonTime),
      (done) => {
        for (const [j, e] of done) events.set(j.key, e);
        setState({ jobs, skyline, site, events: new Map(events) });
      },
      () => stop,
    );
    return () => {
      stop = true;
    };
    // ready is rebuilt every render; skyline and site carry its value.
  }, [jobs, skyline, site]);
  return state.jobs === jobs && state.skyline === skyline && state.site === site ? state.events : NO_EVENTS;
}

/** One line: the terrain time for a horizon rise or set seen from the camera. */
export function TerrainLine(props: { source: TerrainSource; target: RiseSetBody; dir: 'rise' | 'set'; horizonTime: Date | null }) {
  const { source, target, dir, horizonTime } = props;
  const ready = source.kind === 'ready' ? source : null;
  const event = useMemo(
    () => (ready && horizonTime ? terrainRiseSet(target, ready.site, ready.skyline, dir, horizonTime) : null),
    [ready?.skyline, ready && siteKey(ready.site), target.kind, dir, horizonTime?.getTime()],
  );
  if (source.kind === 'noCamera') return <span className="muted">地形遮蔽後的時刻需要拍攝點</span>;
  if (source.kind === 'waiting')
    return (
      <span className="muted">
        {source.text}
        {source.run?.status === 'running' && (
          <>
            {' '}
            <button className="small" onClick={source.run.cancel}>
              取消
            </button>
          </>
        )}
        {(source.run?.status === 'error' || source.run?.status === 'cancelled') && (
          <>
            {' '}
            <button className="small" onClick={source.run.retry}>
              重新計算
            </button>
          </>
        )}
      </span>
    );
  if (!horizonTime || !event) return <span className="muted">—</span>;
  return <TerrainResult event={event} dir={dir} />;
}
