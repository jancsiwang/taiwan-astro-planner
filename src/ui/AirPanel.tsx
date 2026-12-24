// "衛星與飛機" tab: live satellite layer and live aircraft layer; "衛星" in the public build, without aircraft.
import { useEffect, useState } from 'react';
import type { Aircraft } from '../core/aircraft/adsb';
import { SOURCE_NAME, type AircraftSource } from '../core/aircraft/feed';
import type { AircraftView, Frame, FrameStatus } from '../core/aircraft/geometry';
import type { Satellite, SatView } from '../core/satellite/orbit';
import { fmtAz, fmtDeg, fmtDist, fmtElev, fmtTwSec } from './fmt';
import { Premises } from './Premises';
import { SatelliteStatus } from './SatelliteStatus';
import type { AircraftFeedState } from './useAircraft';
import { satLabel, sortedSats, useEnsureCatalog, type SatelliteCatalog } from './useSatellites';

export interface AircraftRow {
  ac: Aircraft;
  view: AircraftView | null;
  status: FrameStatus;
}

const SOURCE_LINK: Record<AircraftSource, { href: string; licence: string }> = {
  'adsb-lol': { href: 'https://adsb.lol/', licence: '（ODbL 1.0）' },
  'adsb-fi': { href: 'https://adsb.fi/', licence: '' },
};

export function AircraftAttribution({ source }: { source: AircraftSource }) {
  return (
    <>
      飛機資料：
      <a href={SOURCE_LINK[source].href} target="_blank" rel="noreferrer">
        {SOURCE_NAME[source]}
      </a>
      {SOURCE_LINK[source].licence}
    </>
  );
}

function altText(a: Aircraft): string {
  if (a.altitudeKind === 'ground') return '地面';
  if (a.altitudeM === null) return '—';
  return `${fmtElev(a.altitudeM)}（${a.altitudeKind === 'geometric' ? 'GNSS' : '氣壓'}）`;
}

function statusText(s: FrameStatus): string {
  return s.kind === 'inFrame' ? '在取景方向' : s.kind === 'entering' ? `約 ${s.inS} 秒後進入` : '';
}

export function AirPanel(props: {
  catalog: SatelliteCatalog;
  sat: Satellite | null;
  satId: number;
  setSatId: (id: number) => void;
  satLive: boolean;
  setSatLive: (on: boolean) => void;
  satView: SatView | null;
  satAt: Date;
  observerLabel: string;
  airOn: boolean;
  setAirOn: (on: boolean) => void;
  airRadiusKm: number;
  setAirRadiusKm: (km: number) => void;
  frame: Frame;
  frameLabel: string;
  setFrame: (f: Frame) => void;
  air: AircraftFeedState;
  rows: AircraftRow[];
}) {
  const num = (v: string, lo: number, hi: number, fallback: number) => (v === '' || Number.isNaN(Number(v)) ? fallback : Math.min(hi, Math.max(lo, Number(v))));
  const { data, error } = props.air;
  // Typed text is kept as is and applied once it is within 10–250 km, so "50" can be typed digit by digit.
  const [radiusText, setRadiusText] = useState(String(props.airRadiusKm));
  useEffect(() => setRadiusText(String(props.airRadiusKm)), [props.airRadiusKm]);
  const typeRadius = (v: string) => {
    setRadiusText(v);
    const km = Number(v);
    if (v !== '' && km >= 10 && km <= 250) props.setAirRadiusKm(km);
  };
  const settleRadius = () => setRadiusText(String(props.airRadiusKm));
  useEnsureCatalog(props.catalog, true);
  const v = props.satView;
  return (
    <section>
      <h3>衛星即時位置</h3>
      <div className="form">
        <label>
          <input type="checkbox" checked={props.satLive} onChange={(e) => props.setSatLive(e.target.checked)} /> 在地圖上顯示
        </label>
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
      </div>
      <SatelliteStatus catalog={props.catalog} sat={props.sat} />
      {props.satLive && v && (
        <p>
          現在 {fmtTwSec(props.satAt)}：方位 {fmtAz(v.azimuthDeg)}、仰角 {fmtDeg(v.altitudeDeg)}
          {v.altitudeDeg < 0 ? '（在地平線下）' : ''}、距離 {Math.round(v.rangeKm).toLocaleString('zh-TW')} km、高度 {Math.round(v.heightKm)} km、
          {v.sunlit ? '被陽光照到' : '在地球陰影中'}。
        </p>
      )}
      {props.satLive && (
        <p className="muted">
          地圖上的圖示是衛星正下方的地面位置（星下點），青色線是前後各一圈的星下點軌跡；每秒更新，分頁不在前景時暫停。過境時刻請用「事件查詢」的「衛星過境」。
        </p>
      )}
      {!__PUBLIC_BUILD__ && (
        <>
          <h3>飛機即時位置</h3>
          <div className="form">
            <label>
              <input type="checkbox" checked={props.airOn} onChange={(e) => props.setAirOn(e.target.checked)} /> 在地圖上顯示
            </label>
            <label>
              觀測位置周圍 <input type="number" min={10} max={250} value={radiusText} onChange={(e) => typeRadius(e.target.value)} onBlur={settleRadius} /> km
            </label>
          </div>
          <div className="form">
            <span>取景方向：{props.frameLabel}</span>
            <label>
              左右各 <input type="number" min={1} max={180} value={props.frame.halfWidthDeg} onChange={(e) => props.setFrame({ ...props.frame, halfWidthDeg: num(e.target.value, 1, 180, 30) })} />°
            </label>
            <label>
              仰角上限 <input type="number" min={1} max={90} value={props.frame.maxElevationDeg} onChange={(e) => props.setFrame({ ...props.frame, maxElevationDeg: num(e.target.value, 1, 90, 45) })} />°
            </label>
          </div>
          {props.airOn && error?.reason === 'proxyUnavailable' && (
            <p className="warn">
              {error.message}。飛機資料要經過本機開發伺服器轉送（npm run dev 或 npm run preview）；直接開啟建置後的靜態網頁時沒有轉送，這個圖層無法使用。
            </p>
          )}
          {props.airOn && error?.reason === 'upstream' && (
            <p className="warn">
              無法更新飛機資料：{error.message}。{data ? `下列是 ${fmtTwSec(new Date(data.fetchedAt))} 的資料。` : ''}
            </p>
          )}
          {props.airOn && !data && !error && <p className="muted">正在取得飛機資料…</p>}
          {props.airOn && data && (
            <>
              <p className="muted">
                <AircraftAttribution source={data.source} />・更新於 {fmtTwSec(new Date(data.fetchedAt))}・{data.aircraft.length} 架
                {data.rejected > 0 ? `（另有 ${data.rejected} 筆資料不完整，未列出）` : ''}
              </p>
              {props.rows.length > 0 && (
                <table className="hourly">
                  <thead>
                    <tr>
                      <th>呼號</th>
                      <th>方位</th>
                      <th>仰角</th>
                      <th>距離</th>
                      <th>高度</th>
                      <th>取景</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.rows.map((r) => (
                      <tr key={r.ac.hex} className={r.status.kind === 'out' ? '' : `air-${r.status.kind}`}>
                        <td>{r.ac.callsign || r.ac.hex}</td>
                        <td>{r.view ? fmtAz(r.view.azimuthDeg) : '—'}</td>
                        <td>{r.view ? fmtDeg(r.view.elevationDeg) : '—'}</td>
                        <td>{r.view ? fmtDist(r.view.distanceM) : '—'}</td>
                        <td>{altText(r.ac)}</td>
                        <td>{statusText(r.status)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
          <p className="muted">
            只顯示現在的位置，不能預測之後的航班；軍機與沒有開應答機的航空器不會出現。每 10 秒更新一次，只在圖層開啟且這個分頁在前景時向資料來源請求，請求只帶觀測位置（到 0.01°）與半徑。紅色是現在就在取景方向、橘色是預計 5 分鐘內進入。
          </p>
        </>
      )}
      <Premises items={__PUBLIC_BUILD__ ? ['observer', 'satellite'] : ['observer', 'satellite', 'aircraft']} observerLabel={props.observerLabel} />
    </section>
  );
}
