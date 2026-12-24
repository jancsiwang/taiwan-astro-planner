// 長曝衛星檢查 in 模擬取景: which listed satellites cross the frame during a fixed-camera exposure.
import { useEffect, useMemo, useRef, useState } from 'react';
import { mergeCrossings, satelliteCrossings, splitWindow, type FrameCrossing } from '../core/satellite/frameCrossings';
import { passWindow, PASS_HORIZON_DAYS } from '../core/satellite/passes';
import { formatTw } from '../core/time';
import type { Site } from '../core/types';
import type { Lens, ViewDir } from '../core/view/lens';
import type { Skyline } from '../core/view/skyline';
import { fmtTwSec } from './fmt';
import type { SatTrack } from './FramingView';
import { SatelliteStatus } from './SatelliteStatus';
import { runInSlices } from './TerrainRiseSet';
import { satLabel, useEnsureCatalog, type SatelliteCatalog } from './useSatellites';

export const EXPOSURE_DEFAULT_MIN = 30;
export const EXPOSURE_MAX_MIN = 240;
const MIN_MS = 60_000;
/** Each satellite is checked in pieces this long, so no piece of work keeps the page busy for long. */
const PIECE_MS = 15 * MIN_MS;

/** Whole minutes from 1 to 240, or null. */
export function parseExposureMinutes(text: string): number | null {
  if (!/^\d{1,3}$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= EXPOSURE_MAX_MIN ? n : null;
}

/** The part of the exposure within now to 10 days (as for passes), or null when none of it is. */
export function exposureWindow(now: Date, start: Date, minutes: number): { from: Date; to: Date; clipped: boolean } | null {
  const end = new Date(start.getTime() + minutes * MIN_MS);
  const w = passWindow(now, start, end);
  if (!w) return null;
  return { from: w.from, to: w.to, clipped: w.from.getTime() > start.getTime() || w.to.getTime() < end.getTime() };
}

type Window = { from: Date; to: Date; clipped: boolean };
type Run =
  | { key: string; status: 'outside' }
  | { key: string; status: 'running' | 'cancelled'; done: number; total: number; window: Window }
  | { key: string; status: 'done'; window: Window; satCount: number; crossings: FrameCrossing[] };
/** A run whose conditions changed is expired for good, even if the same conditions come back. */
type Held = Run & { expired?: boolean };

export interface ExposureCheck {
  start: Date;
  text: string;
  setText(t: string): void;
  minutes: number | null;
  /** No camera site with an elevation: nothing to check. */
  disabled: boolean;
  run: Run | null;
  state: 'idle' | 'stale' | 'loading' | Run['status'];
  check(): void;
  cancel(): void;
  tracks: SatTrack[];
  catalog: SatelliteCatalog;
}

export function useLongExposureCheck(input: { site: Site | null; start: Date; view: ViewDir; lens: Lens; skyline: Skyline | null; catalog: SatelliteCatalog }): ExposureCheck {
  const { site, start, view, lens, skyline, catalog } = input;
  const [text, setText] = useState(String(EXPOSURE_DEFAULT_MIN));
  const minutes = parseExposureMinutes(text);
  const key = site
    ? [site.lat, site.lon, site.elevationM, start.getTime(), text, view.azimuthDeg, view.altitudeDeg, lens.focalMm, lens.crop, lens.orientation].join('|')
    : null;
  const [requested, setRequested] = useState<string | null>(null);
  const [run, setRun] = useState<Held | null>(null);
  const token = useRef<{ cancelled: boolean } | null>(null);
  useEnsureCatalog(catalog, requested !== null);
  const sats = catalog.state?.sats ?? null;

  const stop = () => {
    if (token.current && !token.current.cancelled) {
      token.current.cancelled = true;
      setRun((r) => (r?.status === 'running' ? { ...r, status: 'cancelled' } : r));
    }
  };
  // Any change of the conditions stops a running check and clears the results.
  useEffect(() => {
    setRun((r) => (r && r.key !== key && !r.expired ? { ...r, expired: true } : r));
    return stop;
  }, [key]);

  useEffect(() => {
    if (key === null || requested !== key || !sats?.length || minutes === null || !site) return;
    setRequested(null);
    const w = exposureWindow(new Date(), start, minutes);
    if (!w) {
      setRun({ key, status: 'outside' });
      return;
    }
    const t = { cancelled: false };
    token.current = t;
    const pieces = splitWindow(w.from, w.to, PIECE_MS);
    const items = sats.flatMap((s) => pieces.map((p) => [s, p] as const));
    const found: FrameCrossing[] = [];
    let done = 0;
    setRun({ key, status: 'running', done: 0, total: items.length, window: w });
    void runInSlices(
      items,
      ([s, [a, b]]) => satelliteCrossings(s, site, a, b, view, lens, skyline),
      (slice) => {
        done += slice.length;
        for (const [, r] of slice) found.push(...r);
        setRun((r) => (r?.key === key && r.status === 'running' ? { ...r, done } : r));
      },
      () => t.cancelled,
    ).then(() => {
      if (!t.cancelled) setRun({ key, status: 'done', window: w, satCount: sats.length, crossings: mergeCrossings(found) });
    });
    // site, start, view, lens and skyline are read when the check starts; key carries the conditions.
  }, [requested, key, sats]);

  const state: ExposureCheck['state'] =
    requested !== null ? (requested === key ? 'loading' : 'stale') : !run ? 'idle' : run.key !== key || run.expired ? 'stale' : run.status;
  const live = run && run.key === key && !run.expired ? run : null;
  const shown = live?.status === 'done' ? live.crossings : null;
  const tracks = useMemo(() => (shown ? shown.map((c) => ({ label: `${satLabel(c)} ${fmtTwSec(c.enter)}`, points: c.track })) : []), [shown]);
  return {
    start,
    text,
    setText,
    minutes,
    disabled: key === null,
    run: live,
    state,
    check: () => {
      if (key === null || minutes === null) return;
      stop();
      setRun(null);
      setRequested(key);
    },
    cancel: () => {
      stop();
      setRequested(null);
    },
    tracks,
    catalog,
  };
}

const inFrameText = (c: FrameCrossing) => {
  const s = (c.exit.getTime() - c.enter.getTime()) / 1000;
  return s < 1 ? '不到 1 秒' : `${Math.round(s)} 秒`;
};

const NOTES = [
  '只涵蓋 CelesTrak 目視衛星群組（約 150 顆亮衛星與太空站），不含星鏈等其他衛星；沒有列出不代表畫面上不會有衛星軌跡。',
  '亮度無法預測。',
  '假設相機固定不動；使用赤道儀追星時不適用。',
  '不含飛機。',
];

export function LongExposureSection({ check }: { check: ExposureCheck }) {
  const { run, state } = check;
  const range = (w: Window) => `${formatTw(w.from)} 到 ${fmtTwSec(w.to)}`;
  return (
    <>
      <h3>長曝衛星檢查</h3>
      <p className="muted">
        從時間軸的時刻（{formatTw(check.start)}）開始曝光，相機固定不動：清單內的亮衛星何時穿過取景框（白框）。只列出受日照、太陽低於 −6°、且高於地平線與地形天際線的時段。
      </p>
      <div className="form">
        <label>
          持續{' '}
          <input type="number" aria-label="持續（分鐘）" min={1} max={EXPOSURE_MAX_MIN} step={1} value={check.text} onChange={(e) => check.setText(e.target.value)} /> 分鐘
        </label>
        <button onClick={check.check} disabled={check.minutes === null || state === 'running' || state === 'loading'}>
          檢查
        </button>
      </div>
      {check.minutes === null && <p className="warn">持續時間請輸入 1 到 {EXPOSURE_MAX_MIN} 的整數（分鐘），否則不計算。</p>}
      {state === 'stale' && <p className="warn">條件已變更，請重新檢查。</p>}
      {state === 'loading' && (check.catalog.loading || !check.catalog.state) && <p className="muted">正在載入衛星清單…</p>}
      {state === 'loading' && !check.catalog.loading && check.catalog.state?.sats.length === 0 && <p className="warn">衛星清單沒有資料，無法檢查。</p>}
      {(state === 'loading' || run) && <SatelliteStatus catalog={check.catalog} sat={null} />}
      {run?.status === 'outside' && <p className="warn">這段曝光不在現在到 {PASS_HORIZON_DAYS} 天內。衛星軌道根數只用在這個範圍（與衛星過境相同），不計算。</p>}
      {run && run.status !== 'outside' && run.window.clipped && (
        <p className="warn">
          只檢查 {range(run.window)}：衛星只算現在到 {PASS_HORIZON_DAYS} 天內（與衛星過境相同）。
        </p>
      )}
      {run?.status === 'running' && (
        <div>
          <p>
            檢查中 {run.done.toLocaleString('zh-TW')} / {run.total.toLocaleString('zh-TW')}（每顆衛星每 15 分鐘一段）{' '}
            <button onClick={check.cancel}>取消</button>
          </p>
          <progress value={run.done} max={run.total} />
        </div>
      )}
      {run?.status === 'cancelled' && <p className="warn">已取消，沒有結果。</p>}
      {run?.status === 'done' &&
        (run.crossings.length === 0 ? (
          <p>這個時段沒有清單內的亮衛星穿過取景框。</p>
        ) : (
          <>
            <p className="muted">
              {run.satCount} 顆衛星，{range(run.window)}，{run.crossings.length} 筆。取景畫面上以青色線畫出軌跡。
            </p>
            <table className="hourly">
              <thead>
                <tr>
                  <th>衛星</th>
                  <th>進入</th>
                  <th>離開</th>
                  <th>框內</th>
                  <th>框內最高仰角</th>
                  <th>天空</th>
                </tr>
              </thead>
              <tbody>
                {run.crossings.map((c) => (
                  <tr key={`${c.noradId}-${c.enter.getTime()}`}>
                    <td>
                      {satLabel(c)}
                      {c.terrainUnknown && <span className="warn">（地形資料不完整）</span>}
                    </td>
                    <td>{fmtTwSec(c.enter)}</td>
                    <td>{fmtTwSec(c.exit)}</td>
                    <td>{inFrameText(c)}</td>
                    <td>{c.maxAltDeg.toFixed(1)}°</td>
                    <td>{c.sky === 'dark' ? '全暗' : '曙暮光'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ))}
      <ul className="muted small-text">
        {NOTES.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </>
  );
}
