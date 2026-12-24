// Alignment search: when does the target line up with the landmark seen from the camera?
import { useRef, useState } from 'react';
import { moonlightText } from '../core/astro/night';
import { mergeWindows, scanAlignment, type AlignmentWindow } from '../core/geo/alignment';
import type { AlignTolerance } from '../core/geo/standLine';
import { findVisiblePasses, passWindow, PASS_HORIZON_DAYS } from '../core/satellite/passes';
import { SATELLITE_TOLERANCE, satelliteAlignments, type SatAlignment } from '../core/satellite/satAlignment';
import { formatTw, formatTwTime, twNoonUtc } from '../core/time';
import type { Site, Target } from '../core/types';
import type { CalendarItem, CalendarPlace } from './calendar';
import { CalendarButton, ExportAllButton, type CalendarTarget } from './CalendarButtons';
import { fmtAz, fmtDeg, fmtTwSec, SKY_TEXT, yieldToBrowser } from './fmt';
import { Premises } from './Premises';
import { SatelliteStatus } from './SatelliteStatus';
import { satLabel, sortedSats, useEnsureCatalog, type SatelliteCatalog } from './useSatellites';

const CHUNK_DAYS = 30;
const DAY_MS = 86_400_000;
const MAX_DAYS = 366;

export function AlignmentPanel(props: {
  camera: Site | null;
  landmarkTop: Site | null;
  target: Target;
  targetName: string;
  tolerance: AlignTolerance;
  setTolerance: (t: AlignTolerance) => void;
  darkOnly: boolean;
  setDarkOnly: (v: boolean) => void;
  date: string;
  losText: string;
  losKind: 'none' | 'loading' | 'tooClose' | 'clear' | 'blocked' | 'noData';
  observerLabel: string;
  onPick: (t: Date) => void;
  catalog: SatelliteCatalog;
  satId: number;
  setSatId: (id: number) => void;
  landmarkName: string;
  calendarPlace: CalendarPlace | null;
  planLinkAt: (t: Date) => string | null;
}) {
  const [subject, setSubject] = useState<'target' | 'satellite'>('target');
  const isSat = subject === 'satellite';
  const [satTol, setSatTol] = useState<AlignTolerance>(SATELLITE_TOLERANCE);
  const [satResult, setSatResult] = useState<{ list: SatAlignment[]; key: string; note: string } | null>(null);
  useEnsureCatalog(props.catalog, isSat);
  const sat = props.catalog.state?.sats.find((s) => s.noradId === props.satId) ?? null;
  const [days, setDays] = useState(365);
  // Results remember the inputs they were computed from, so a later change marks them stale.
  const [windows, setWindows] = useState<{ list: AlignmentWindow[]; key: string; from: string; days: number } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const runId = useRef(0);
  const ready = props.camera && props.landmarkTop;
  const tooClose = props.losKind === 'tooClose';
  const inputKey = JSON.stringify([props.camera, props.landmarkTop, props.target, props.tolerance, props.darkOnly]);
  const stale = windows !== null && windows.key !== inputKey;
  const satKey = JSON.stringify([props.camera, props.landmarkTop, props.satId, satTol, props.date, days]);
  const satStale = satResult !== null && satResult.key !== satKey;

  const runSat = () => {
    if (!props.camera || !props.landmarkTop || !sat) return;
    const start = twNoonUtc(props.date).getTime();
    const w = passWindow(new Date(), new Date(start), new Date(start + Math.max(1, days) * DAY_MS));
    if (!w) {
      setSatResult({ list: [], key: satKey, note: `衛星只能搜尋現在起 ${PASS_HORIZON_DAYS} 天內，這段期間不在範圍內。` });
      return;
    }
    const passes = findVisiblePasses(sat, props.camera, w.from, w.to);
    const note = `搜尋範圍：${formatTw(w.from)} 到 ${formatTw(w.to)}${w.clipped ? `（衛星只能搜尋現在起 ${PASS_HORIZON_DAYS} 天內）` : ''}，看得到的過境 ${passes.length} 次。`;
    setSatResult({ list: satelliteAlignments(sat, props.camera, props.landmarkTop, passes, satTol), key: satKey, note });
  };

  const run = async () => {
    if (!props.camera || !props.landmarkTop) return;
    const id = ++runId.current;
    const key = inputKey;
    const from = props.date;
    const args = { camera: props.camera, landmarkTop: props.landmarkTop, target: props.target, tolerance: props.tolerance, darkOnly: props.darkOnly };
    const start = twNoonUtc(props.date).getTime();
    const total = Math.min(MAX_DAYS, Math.max(1, days));
    const found: AlignmentWindow[] = [];
    setWindows(null);
    setProgress(0);
    for (let d = 0; d < total; d += CHUNK_DAYS) {
      if (id !== runId.current) return;
      const a = new Date(start + d * DAY_MS);
      const b = new Date(start + Math.min(total, d + CHUNK_DAYS) * DAY_MS);
      found.push(...scanAlignment(args, a, b));
      setProgress(Math.min(1, (d + CHUNK_DAYS) / total));
      await yieldToBrowser();
    }
    if (id !== runId.current) return;
    setWindows({ list: mergeWindows(found), key, from, days: total });
    setProgress(null);
  };

  const calTo = (isStale: boolean): CalendarTarget | null => (props.calendarPlace && !isStale ? { place: props.calendarPlace, linkAt: props.planLinkAt } : null);
  // Shown with the results, so it goes into the calendar description too.
  const losNote = props.losKind === 'blocked' ? ['視線被地形擋住：拍攝點實際看不到地標頂端與目標對齊。'] : props.losKind === 'noData' ? ['缺地形資料，無法確認拍攝點看得到地標頂端；僅依幾何計算。'] : [];
  const targetSummary = `${props.targetName}對齊${props.landmarkName}`;
  const targetItem = (w: AlignmentWindow): CalendarItem => ({
    kind: 'alignment',
    summary: targetSummary,
    start: w.start,
    end: w.end,
    details: [
      `時段 ${formatTw(w.start)} – ${formatTwTime(w.end)}`,
      `最佳時刻 ${formatTw(w.best.time)}`,
      `方位 ${fmtAz(w.best.pos.azimuthDeg)}（差 ${w.best.azErrorDeg >= 0 ? '+' : ''}${fmtDeg(w.best.azErrorDeg, 2)}）`,
      `仰角 ${fmtDeg(w.best.pos.altitudeDeg, 2)}（高出頂端 ${fmtDeg(w.best.altAboveTopDeg, 2)}）`,
      `天空：${SKY_TEXT[w.sky]}`,
      `月光：${moonlightText(w.moonlight)}`,
      ...losNote,
    ],
    pickTime: w.best.time,
  });
  const satSummary = sat ? `${satLabel(sat)}對齊${props.landmarkName}` : '';
  const satItem = (w: SatAlignment): CalendarItem => ({
    kind: 'satAlignment',
    summary: satSummary,
    start: w.start,
    end: w.end,
    details: [
      `時段 ${formatTw(w.start).slice(0, -5)} ${fmtTwSec(w.start)} – ${fmtTwSec(w.end)}`,
      `最佳時刻 ${fmtTwSec(w.best.time)}`,
      `方位 ${fmtAz(w.best.azimuthDeg)}（差 ${w.best.azErrorDeg >= 0 ? '+' : ''}${fmtDeg(w.best.azErrorDeg, 2)}）`,
      `仰角 ${fmtDeg(w.best.altitudeDeg, 2)}（高出頂端 ${fmtDeg(w.best.altAboveTopDeg, 2)}）`,
      `天空：${w.pass.sky === 'dark' ? '暗空' : '暮光'}`,
    ],
    pickTime: w.best.time,
  });

  const tol = isSat ? satTol : props.tolerance;
  const setTol = isSat ? setSatTol : props.setTolerance;
  const num = (v: string, fallback: number) => (v === '' || Number.isNaN(Number(v)) ? fallback : Number(v));

  return (
    <section>
      {!ready && <p className="warn">對位搜尋需要拍攝點與地標兩個圖釘（在「圖釘」分頁設定）。</p>}
      <div className="form">
        <label>
          對象{' '}
          <select value={subject} onChange={(e) => setSubject(e.target.value as 'target' | 'satellite')}>
            <option value="target">時間軸目標：{props.targetName}</option>
            <option value="satellite">衛星</option>
          </select>
        </label>
        {isSat && (
          <label>
            衛星{' '}
            <select value={props.satId} onChange={(e) => props.setSatId(Number(e.target.value))} disabled={!props.catalog.state?.sats.length}>
              {sortedSats(props.catalog.state?.sats ?? []).map((s) => (
                <option key={s.noradId} value={s.noradId}>
                  {satLabel(s)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          期間：從 {props.date} 起{' '}
          <input type="number" min={1} max={MAX_DAYS} value={days} onChange={(e) => setDays(Math.min(MAX_DAYS, Math.max(1, num(e.target.value, 365))))} /> 天
        </label>
        <label>
          方位容許 ±<input type="number" step="0.1" min="0.1" value={tol.azimuthDeg} onChange={(e) => setTol({ ...tol, azimuthDeg: Math.max(0.1, num(e.target.value, tol.azimuthDeg)) })} />°
        </label>
        <label>
          仰角在頂端上方 <input type="number" step="0.1" value={tol.altAboveMinDeg} onChange={(e) => setTol({ ...tol, altAboveMinDeg: num(e.target.value, tol.altAboveMinDeg) })} />° 到{' '}
          <input type="number" step="0.1" value={tol.altAboveMaxDeg} onChange={(e) => setTol({ ...tol, altAboveMaxDeg: num(e.target.value, tol.altAboveMaxDeg) })} />°
        </label>
        {!isSat && (
          <label>
            <input type="checkbox" checked={props.darkOnly} onChange={(e) => props.setDarkOnly(e.target.checked)} /> 只列天文暗空（太陽低於 −18°）
          </label>
        )}
        <button onClick={isSat ? runSat : run} disabled={!ready || tooClose || progress !== null || tol.altAboveMaxDeg < tol.altAboveMinDeg || (isSat && !sat)}>
          搜尋
        </button>
        {progress !== null && <button onClick={() => (runId.current++, setProgress(null))}>停止</button>}
      </div>
      {ready && <p className={props.losKind === 'clear' ? '' : 'warn'}>拍攝點到地標頂端的視線：{props.losText || '—'}</p>}
      {tooClose && <p className="warn">兩個圖釘距離過近（60 m 內），無法搜尋對位。</p>}
      {isSat && <SatelliteStatus catalog={props.catalog} sat={sat} />}
      {isSat && <SatResults result={satResult} stale={satStale} label={sat ? satLabel(sat) : ''} onPick={props.onPick} cal={calTo(satStale)} item={satItem} summary={satSummary} />}
      {!isSat && targetResults()}
      <Premises items={isSat ? ['observer', 'satAlignment', 'satellite', 'terrain', 'nearSkip', 'landmarkElevation'] : ['observer', 'alignment', 'refraction', 'terrain', 'nearSkip', 'landmarkElevation']} observerLabel={props.observerLabel} />
    </section>
  );

  function targetResults() {
    return (
      <>
      {progress !== null && <progress value={progress} max={1} />}
      {stale && <p className="warn">圖釘、目標或容許範圍已變更，下表是舊條件的結果，請重新搜尋。</p>}
      {windows && !stale && (props.losKind === 'blocked' || props.losKind === 'noData') && windows.list.length > 0 && (
        <p className="warn">
          {props.losKind === 'blocked' ? '視線被地形擋住：下列時段在拍攝點實際看不到地標頂端與目標對齊。' : '缺地形資料，無法確認拍攝點看得到地標頂端；下列時段僅依幾何計算。'}
        </p>
      )}
      {windows && (
        <p className="muted">
          搜尋範圍：{windows.from} 起 {windows.days} 天
        </p>
      )}
      {windows && windows.list.length === 0 && <p className="muted">期間內沒有符合的時段。可放寬容許範圍或取消「只列天文暗空」。</p>}
      {windows && windows.list.length > 0 && calTo(stale) && <ExportAllButton items={windows.list.map(targetItem)} to={calTo(stale)!} label={targetSummary} />}
      {windows && windows.list.length > 0 && (
        <table className={stale ? 'hourly dim' : 'hourly'}>
          <thead>
            <tr>
              <th>時段</th>
              <th>最佳時刻</th>
              <th>方位（差）</th>
              <th>仰角（高出頂端）</th>
              <th>天空</th>
              <th>月光</th>
              {calTo(stale) && <th>匯出</th>}
            </tr>
          </thead>
          <tbody>
            {windows.list.map((w) => (
              <tr key={w.start.getTime()}>
                <td>
                  {formatTw(w.start)} – {formatTwTime(w.end)}
                </td>
                <td>
                  <button className="link" onClick={() => props.onPick(w.best.time)}>
                    {formatTwTime(w.best.time)}
                  </button>
                </td>
                <td>
                  {fmtAz(w.best.pos.azimuthDeg)}（{w.best.azErrorDeg >= 0 ? '+' : ''}
                  {fmtDeg(w.best.azErrorDeg, 2)}）
                </td>
                <td>
                  {fmtDeg(w.best.pos.altitudeDeg, 2)}（{fmtDeg(w.best.altAboveTopDeg, 2)}）
                </td>
                <td>{SKY_TEXT[w.sky]}</td>
                <td>{moonlightText(w.moonlight)}</td>
                {calTo(stale) && (
                  <td>
                    <CalendarButton item={targetItem(w)} to={calTo(stale)!} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      </>
    );
  }
}

function SatResults(props: {
  result: { list: SatAlignment[]; note: string } | null;
  stale: boolean;
  label: string;
  onPick: (t: Date) => void;
  /** Null while stale or without an observer: no export. */
  cal: CalendarTarget | null;
  item: (w: SatAlignment) => CalendarItem;
  summary: string;
}) {
  const cal = props.cal;
  const r = props.result;
  if (!r) return <p className="muted">衛星對位只搜尋現在起 {PASS_HORIZON_DAYS} 天內看得到的過境，逐秒比對；時間為台灣時間。</p>;
  return (
    <>
      {props.stale && <p className="warn">圖釘、衛星、期間或容許範圍已變更，下表是舊條件的結果，請重新搜尋。</p>}
      <p className="muted">{r.note}</p>
      {r.list.length === 0 && <p className="muted">期間內 {props.label} 沒有經過地標上方的容許範圍。可放寬方位容許或仰角範圍。</p>}
      {r.list.length > 0 && cal && <ExportAllButton items={r.list.map(props.item)} to={cal} label={props.summary} />}
      {r.list.length > 0 && (
        <table className={props.stale ? 'hourly dim' : 'hourly'}>
          <thead>
            <tr>
              <th>時段</th>
              <th>最佳時刻</th>
              <th>方位（差）</th>
              <th>仰角（高出頂端）</th>
              <th>天空</th>
              {cal && <th>匯出</th>}
            </tr>
          </thead>
          <tbody>
            {r.list.map((w) => (
              <tr key={w.start.getTime()}>
                <td>
                  {formatTw(w.start).slice(0, -5)} {fmtTwSec(w.start)} – {fmtTwSec(w.end)}
                </td>
                <td>
                  <button className="link" onClick={() => props.onPick(w.best.time)}>
                    {fmtTwSec(w.best.time)}
                  </button>
                </td>
                <td>
                  {fmtAz(w.best.azimuthDeg)}（{w.best.azErrorDeg >= 0 ? '+' : ''}
                  {fmtDeg(w.best.azErrorDeg, 2)}）
                </td>
                <td>
                  {fmtDeg(w.best.altitudeDeg, 2)}（{fmtDeg(w.best.altAboveTopDeg, 2)}）
                </td>
                <td>{w.pass.sky === 'dark' ? '暗空' : '暮光'}</td>
                {cal && (
                  <td>
                    <CalendarButton item={props.item(w)} to={cal} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
