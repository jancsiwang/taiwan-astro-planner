// Hourly cloud cover for tonight from Open-Meteo, shown in 當晚.
import { useEffect, useState } from 'react';
import { cloudWindowAt, createCloudClient, nightHours, roundCoord, type CloudResult } from '../core/weather/openMeteo';
import { formatTwTime, twNoonUtc } from '../core/time';
import type { LatLon } from '../core/types';

const HOUR_MS = 3_600_000;
// One client for the page: its 1 h cache lives in memory only.
const client = createCloudClient({ fetchFn: (input, init) => fetch(input, init), now: () => Date.now() });

/** Cell shade grows with the cover, so a clear hour stands out without reading the numbers. */
const shade = (v: number | null) => (v === null ? undefined : { background: `rgba(144, 164, 174, ${(0.08 + 0.5 * (v / 100)).toFixed(2)})` });
const pct = (v: number | null) => (v === null ? '無資料' : `${v}%`);

export function CloudForecast(props: { site: LatLon; date: string; time: Date; sunset: Date | null; sunrise: Date | null }) {
  const lat = roundCoord(props.site.lat);
  const lon = roundCoord(props.site.lon);
  const key = `${lat},${lon}`;
  const win = cloudWindowAt(new Date());
  const inRange = props.date >= win.first && props.date <= win.last;
  // The result remembers its rounded position: one that arrives after the observer moved is not shown.
  const [state, setState] = useState<{ key: string; result: CloudResult } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!inRange) return;
    let live = true;
    client.get({ lat, lon }).then((result) => live && setState({ key, result }));
    return () => {
      live = false;
    };
  }, [key, inRange, attempt]);

  const result = state?.key === key ? state.result : null;
  return (
    <>
      <h4>雲量預報（每小時）</h4>
      {!inRange ? (
        <p className="muted">
          雲量預報只涵蓋 16 個夜晚（{win.first} 到 {win.last}）；所選日期{props.date < win.first ? '已過去' : '超出這個範圍'}，不查詢。
        </p>
      ) : !result ? (
        <p className="muted">讀取中…</p>
      ) : !result.ok ? (
        <p className="warn">
          無法取得雲量預報：{result.error}{' '}
          <button className="small" onClick={() => setAttempt((a) => a + 1)}>
            重試
          </button>
        </p>
      ) : (
        <>
          <p className="muted small-text">預報取得於 {formatTwTime(new Date(result.fetchedAt))}，日落到日出之間的整點，雲量為該小時的百分比。</p>
          <table className="hourly cloud">
            <thead>
              <tr>
                <th>時刻</th>
                <th>總雲量</th>
                <th>低雲</th>
                <th>中雲</th>
                <th>高雲</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {nightHours(result.data, props.sunset, props.sunrise, twNoonUtc(props.date)).map((h) => {
                const now = props.time.getTime() >= h.time.getTime() && props.time.getTime() < h.time.getTime() + HOUR_MS;
                return (
                  <tr key={h.time.getTime()} className={now ? 'cloud-now' : undefined}>
                    <td>{formatTwTime(h.time)}</td>
                    {[h.total, h.low, h.mid, h.high].map((v, i) => (
                      <td key={i} style={shade(v)}>
                        {pct(v)}
                      </td>
                    ))}
                    <td>{now ? '◀ 時間軸' : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      <ul className="muted small-text">
        <li>預報來自全球模式，網格約 9 到 25 km，分不出山谷與稜線。</li>
        <li>低雲（3 km 以下，含霧）在高山站位可能是腳下的雲海，也可能就是站位所在的雲霧，預報分不出來。</li>
        <li>日期越後面越不可靠。</li>
      </ul>
      <p className="small-text">
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Weather data by Open-Meteo.com
        </a>
      </p>
    </>
  );
}
