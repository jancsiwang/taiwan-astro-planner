// Tonight: twilight bands, Moon up, dark windows, Milky Way core, hourly table, season bars.
import { useEffect, useMemo, useState } from 'react';
import { MILKY_WAY_MIN_ALT_DEG, milkyWayNight, milkyWaySeason } from '../core/astro/milkyWay';
import { moonlightText, nightSummary } from '../core/astro/night';
import { formatTw, formatTwTime, twNoonUtc } from '../core/time';
import type { Interval, Site } from '../core/types';
import { CloudForecast } from './CloudForecast';
import { fmtAz, fmtDeg, fmtPct, yieldToBrowser } from './fmt';
import { Premises } from './Premises';
import { terrainForSite, TerrainLine, type TerrainSource } from './TerrainRiseSet';

const DAY_MS = 86_400_000;
const SUN = { kind: 'sun' } as const;
const MOON = { kind: 'moon' } as const;

function Bar({ label, spans, noon, className }: { label: string; spans: Interval[]; noon: Date; className: string }) {
  const pct = (d: Date) => ((d.getTime() - noon.getTime()) / DAY_MS) * 100;
  return (
    <div className="bar-row">
      <span className="bar-label">{label}</span>
      <div className="bar">
        {spans.map((s, i) => (
          <div
            key={i}
            className={`span ${className}`}
            style={{ left: `${pct(s.start)}%`, width: `${pct(s.end) - pct(s.start)}%` }}
            title={`${formatTwTime(s.start)} – ${formatTwTime(s.end)}`}
          />
        ))}
      </div>
    </div>
  );
}

export function NightPanel(props: { site: Site; observerLabel: string; date: string; time: Date; onPick: (t: Date) => void; terrain: TerrainSource }) {
  const { site, date } = props;
  // Terrain times only for the site the skyline belongs to (the camera), as in 事件查詢.
  const terrain = terrainForSite(props.terrain, site);
  const n = useMemo(() => nightSummary(site, date), [site, date]);
  const mw = useMemo(() => milkyWayNight(site, date), [site, date]);
  const noon = twNoonUtc(date);
  const end = new Date(noon.getTime() + DAY_MS);
  const iv = (a: Date | null, b: Date | null): Interval[] => (a && b && a < b ? [{ start: a, end: b }] : []);

  const year = Number(date.slice(0, 4));
  const [season, setSeason] = useState<{ twDate: string; darkVisibleHours: number }[] | null>(null);
  const [seasonBusy, setSeasonBusy] = useState(false);
  useEffect(() => setSeason(null), [site, year]);
  const runSeason = async () => {
    setSeasonBusy(true);
    await yieldToBrowser();
    setSeason(milkyWaySeason(site, year));
    setSeasonBusy(false);
  };
  const maxH = season ? Math.max(1, ...season.map((s) => s.darkVisibleHours)) : 1;
  const nowPct = ((props.time.getTime() - noon.getTime()) / DAY_MS) * 100;

  return (
    <section>
      <h4>{date} 夜（12:00 到隔日 12:00）</h4>
      <div className="bars">
        <div className="now-line" style={{ left: `calc(var(--bar-label) + (100% - var(--bar-label)) * ${nowPct / 100})` }} />
        <Bar label="白天" spans={[...iv(noon, n.sunset), ...iv(n.sunrise, end)]} noon={noon} className="day" />
        <Bar label="民用曙暮光" spans={[...iv(n.sunset, n.civilDusk), ...iv(n.civilDawn, n.sunrise)]} noon={noon} className="civil" />
        <Bar label="航海曙暮光" spans={[...iv(n.civilDusk, n.nauticalDusk), ...iv(n.nauticalDawn, n.civilDawn)]} noon={noon} className="nautical" />
        <Bar label="天文曙暮光" spans={[...iv(n.nauticalDusk, n.astroDusk), ...iv(n.astroDawn, n.nauticalDawn)]} noon={noon} className="astro" />
        <Bar label="天文暗空" spans={iv(n.astroDusk, n.astroDawn)} noon={noon} className="dark" />
        <Bar label="月亮在天上" spans={n.moonUp} noon={noon} className="moon" />
        <Bar label="無月暗空" spans={n.darkWindows} noon={noon} className="moonless" />
        <Bar label="銀河中心可見" spans={mw.visibleDark} noon={noon} className="mw" />
        <div className="bar-row ticks-row">
          <span className="bar-label" />
          <div className="bar ticks">
            {['12', '15', '18', '21', '00', '03', '06', '09', '12'].map((t, i) => (
              <span key={i}>{t}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="kv">
        <span>日落／日出</span>
        <span>
          {n.sunset ? formatTwTime(n.sunset) : '—'} ／ {n.sunrise ? formatTwTime(n.sunrise) : '—'}
        </span>
        <span>天文暗空</span>
        <span>{n.astroDusk && n.astroDawn ? `${formatTwTime(n.astroDusk)} – ${formatTwTime(n.astroDawn)}` : '—'}</span>
        <span>月出／月落</span>
        <span>
          {n.moonRise ? formatTwTime(n.moonRise) : '—'} ／ {n.moonSet ? formatTwTime(n.moonSet) : '—'}（{n.moonPhaseName}，照明 {fmtPct(n.moonIllumination)}）
        </span>
        {terrain.kind === 'ready' ? (
          <>
            <span>日落（地形遮蔽後）</span>
            <TerrainLine source={terrain} target={SUN} dir="set" horizonTime={n.sunset} />
            <span>日出（地形遮蔽後）</span>
            <TerrainLine source={terrain} target={SUN} dir="rise" horizonTime={n.sunrise} />
            <span>月出（地形遮蔽後）</span>
            <TerrainLine source={terrain} target={MOON} dir="rise" horizonTime={n.moonRise} />
            <span>月落（地形遮蔽後）</span>
            <TerrainLine source={terrain} target={MOON} dir="set" horizonTime={n.moonSet} />
          </>
        ) : (
          <>
            <span>日月升落（地形遮蔽後）</span>
            <TerrainLine source={terrain} target={SUN} dir="rise" horizonTime={null} />
          </>
        )}
        <span>銀河中心升起／落下（地平線）</span>
        <span>
          {mw.rise ? formatTwTime(mw.rise) : '—'} ／ {mw.set ? formatTwTime(mw.set) : '—'}
        </span>
        <span>銀河中心可拍（暗空且仰角 {MILKY_WAY_MIN_ALT_DEG}° 以上）</span>
        <span>{mw.visibleDark.length ? mw.visibleDark.map((w) => `${formatTwTime(w.start)} – ${formatTwTime(w.end)}`).join('、') : '當晚沒有'}</span>
        <span>銀河中心中天</span>
        <span>
          <button className="link" onClick={() => props.onPick(mw.culmination.time)}>
            {formatTw(mw.culmination.time)}
          </button>{' '}
          仰角 {fmtDeg(mw.culmination.pos.altitudeDeg)}
        </span>
        <span>銀河月光</span>
        <span>{mw.moonlight ? moonlightText(mw.moonlight) : '當晚天文暗空中銀河中心不在 10° 以上'}</span>
      </div>

      <CloudForecast site={site} date={date} time={props.time} sunset={n.sunset} sunrise={n.sunrise} />

      <h4>銀河中心逐時方位與仰角</h4>
      <table className="hourly">
        <thead>
          <tr>
            <th>時刻</th>
            <th>方位</th>
            <th>仰角</th>
          </tr>
        </thead>
        <tbody>
          {mw.hourly.map((h) => (
            <tr key={h.time.getTime()} className={h.pos.altitudeDeg < MILKY_WAY_MIN_ALT_DEG ? 'dim' : ''}>
              <td>
                <button className="link" onClick={() => props.onPick(h.time)}>
                  {formatTwTime(h.time)}
                </button>
              </td>
              <td>{fmtAz(h.pos.azimuthDeg)}</td>
              <td>{fmtDeg(h.pos.altitudeDeg)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4>{year} 年銀河季節（每週一夜，天文暗空中銀河中心在 10° 以上的時數）</h4>
      {!season && (
        <button onClick={runSeason} disabled={seasonBusy}>
          {seasonBusy ? '計算中…' : '計算全年'}
        </button>
      )}
      {season && (
        <div className="season">
          {season.map((s) => (
            <div
              key={s.twDate}
              className="season-bar"
              style={{ height: `${(s.darkVisibleHours / maxH) * 100}%` }}
              title={`${s.twDate}：${s.darkVisibleHours.toFixed(1)} 小時`}
            />
          ))}
        </div>
      )}
      {season && <div className="ticks season-ticks"><span>1 月</span><span>4 月</span><span>7 月</span><span>10 月</span><span>12 月</span></div>}
      <Premises items={['observer', 'riseSet', 'terrainRiseSet', 'twilight', 'milkyWay', 'refraction']} observerLabel={props.observerLabel} />
    </section>
  );
}
