// Event search: pick an event type and a date range, list results, click to jump.
import { useMemo, useRef, useState } from 'react';
import { GALACTIC_CENTER, horizontalAt } from '../core/astro/body';
import { lunarEclipsesVisible, solarEclipsesVisible, type EclipsePhase } from '../core/astro/eclipses';
import { METEOR_SHOWERS, meteorPeak, radiantTarget } from '../core/astro/meteors';
import { milkyWayNight } from '../core/astro/milkyWay';
import { moonlightText, nightSummary } from '../core/astro/night';
import { moonPhase, riseSet, twilight } from '../core/astro/riseSet';
import type { Satellite } from '../core/satellite/orbit';
import { findVisiblePasses, passWindow, PASS_HORIZON_DAYS, type VisiblePass } from '../core/satellite/passes';
import { clampDateRange, formatTw, formatTwTime } from '../core/time';
import type { Site, Target } from '../core/types';
import type { CalendarItem, CalendarPlace } from './calendar';
import { CalendarButton, ExportAllButton } from './CalendarButtons';
import { addDays, dateList, fmtAz, fmtDeg, fmtPct, fmtTwSec, twMidnight, yieldToBrowser } from './fmt';
import { Premises, type PremiseKey } from './Premises';
import { SatelliteStatus } from './SatelliteStatus';
import { terrainEventText, terrainForSite, TerrainLine, TerrainResult, useTerrainEvents, type TerrainJob, type TerrainSource } from './TerrainRiseSet';
import { satLabel, sortedSats, useEnsureCatalog, type SatelliteCatalog } from './useSatellites';

type EventKind = 'sunrise' | 'sunset' | 'moonrise' | 'moonset' | 'stars' | 'milkyway' | 'meteor' | 'solarEclipse' | 'lunarEclipse' | 'satellite';

const KIND_TEXT: Record<EventKind, string> = {
  sunrise: '日出',
  sunset: '日落',
  moonrise: '月出',
  moonset: '月落',
  stars: '星空（無月暗空）',
  milkyway: '銀河',
  meteor: '流星雨',
  solarEclipse: '日食',
  lunarEclipse: '月食',
  satellite: '衛星過境',
};

const PREMISES: Record<EventKind, PremiseKey[]> = {
  sunrise: ['observer', 'riseSet', 'terrainRiseSet', 'refraction'],
  sunset: ['observer', 'riseSet', 'terrainRiseSet', 'refraction'],
  moonrise: ['observer', 'riseSet', 'terrainRiseSet', 'refraction'],
  moonset: ['observer', 'riseSet', 'terrainRiseSet', 'refraction'],
  stars: ['observer', 'twilight', 'riseSet'],
  milkyway: ['observer', 'milkyWay', 'twilight', 'refraction'],
  meteor: ['observer', 'meteor', 'twilight'],
  solarEclipse: ['observer', 'eclipse', 'refraction'],
  lunarEclipse: ['observer', 'eclipse', 'refraction'],
  satellite: ['observer', 'satellite'],
};

interface EventRow {
  key: string;
  title: string;
  detail: string;
  time: Date;
  target?: Target;
  dim?: boolean;
  /** Sun or Moon rise/set at the horizon time `time`: show the terrain time under it. */
  terrain?: { body: { kind: 'sun' } | { kind: 'moon' }; dir: 'rise' | 'set' };
  /** The calendar event; details default to the title, the detail and the terrain line. */
  cal: Omit<CalendarItem, 'details' | 'pickTime'> & { details?: string[] };
}

/** Calendar event names, and the label of a 全部匯出 file. */
const CAL_TEXT: Record<Exclude<EventKind, 'satellite'>, string> = {
  sunrise: '日出',
  sunset: '日落',
  moonrise: '月出',
  moonset: '月落',
  stars: '無月暗空',
  milkyway: '銀河中心可拍',
  meteor: '流星雨',
  solarEclipse: '日食',
  lunarEclipse: '月食',
};

const SUN = { kind: 'sun' } as const;
const MOON = { kind: 'moon' } as const;
const ECLIPSE_YEARS = 10;
const DAY_MS = 86_400_000;
const YIELD_EVERY_DAYS = 7;

function eclipseRows(prefix: string, kindText: string, name: string, kind: EventKind, phases: EclipsePhase[], target: Target): EventRow[] {
  const detail = (p: EclipsePhase) => `方位 ${fmtAz(p.pos.azimuthDeg)}・仰角 ${fmtDeg(p.pos.altitudeDeg)}${p.visible ? '' : '（在地平線下，看不到）'}`;
  // Every phase row exports the whole eclipse: 初虧 to 復圓, or the penumbral contacts when there is no umbral phase.
  const at = (...labels: string[]) => labels.map((l) => phases.find((p) => p.label === l)).find((p) => p !== undefined) ?? phases[0];
  const cal = {
    kind,
    summary: name,
    start: at('初虧', '半影食始').time,
    end: at('復圓', '半影食終').time,
    details: [kindText, ...phases.map((p) => `${p.label} ${formatTw(p.time)}・${detail(p)}`)],
  };
  return phases.map((p, i) => ({
    key: `${prefix}-${i}`,
    title: `${formatTw(p.time)}　${kindText}・${p.label}`,
    detail: detail(p),
    time: p.time,
    target,
    dim: !p.visible,
    cal,
  }));
}

async function compute(kind: EventKind, from: string, to: string, site: Site, progress: (f: number) => void, cancelled: () => boolean): Promise<EventRow[]> {
  const rows: EventRow[] = [];
  const days = dateList(from, to);
  const perDay = async (f: (d: string) => void) => {
    for (let i = 0; i < days.length; i++) {
      if (cancelled()) return;
      f(days[i]);
      if (i % YIELD_EVERY_DAYS === 0) {
        progress(i / days.length);
        await yieldToBrowser();
      }
    }
  };
  switch (kind) {
    case 'sunrise':
    case 'sunset':
    case 'moonrise':
    case 'moonset': {
      const target = kind.startsWith('sun') ? SUN : MOON;
      const dir = kind.endsWith('rise') ? 'rise' : 'set';
      await perDay((d) => {
        const t = riseSet(target, site, dir, twMidnight(d), 1);
        if (!t || t >= new Date(twMidnight(d).getTime() + DAY_MS)) return;
        const pos = horizontalAt(target, site, t);
        const moon = target.kind === 'moon' ? `・${moonPhase(t).name} 照明 ${fmtPct(moonPhase(t).illumination)}` : '';
        rows.push({
          key: d,
          title: formatTw(t),
          detail: `方位 ${fmtAz(pos.azimuthDeg)}${moon}${target.kind === 'sun' ? twilightText(site, dir, d, t) : ''}`,
          time: t,
          target,
          terrain: { body: target, dir },
          cal: { kind, summary: CAL_TEXT[kind], start: t, end: t },
        });
      });
      break;
    }
    case 'stars':
      await perDay((d) => {
        const n = nightSummary(site, d);
        n.darkWindows.forEach((w, i) => {
          const h = (w.end.getTime() - w.start.getTime()) / 3_600_000;
          rows.push({
            key: `${d}-${i}`,
            title: `${formatTw(w.start)} – ${formatTwTime(w.end)}`,
            detail: `無月暗空 ${h.toFixed(1)} 小時・月相 ${n.moonPhaseName}（照明 ${fmtPct(n.moonIllumination)}）`,
            time: w.start,
            cal: { kind, summary: CAL_TEXT[kind], start: w.start, end: w.end },
          });
        });
      });
      break;
    case 'milkyway':
      await perDay((d) => {
        const mw = milkyWayNight(site, d);
        mw.visibleDark.forEach((w, i) => {
          const h = (w.end.getTime() - w.start.getTime()) / 3_600_000;
          rows.push({
            key: `${d}-${i}`,
            title: `${formatTw(w.start)} – ${formatTwTime(w.end)}`,
            detail: `銀河中心可見 ${h.toFixed(1)} 小時・中天 ${formatTwTime(mw.culmination.time)} 仰角 ${fmtDeg(mw.culmination.pos.altitudeDeg)}・${mw.moonlight ? moonlightText(mw.moonlight) : ''}`,
            time: w.start,
            target: GALACTIC_CENTER,
            cal: { kind, summary: CAL_TEXT[kind], start: w.start, end: w.end },
          });
        });
      });
      break;
    case 'meteor': {
      const a = twMidnight(from).getTime();
      const b = twMidnight(to).getTime() + DAY_MS;
      for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
        for (const s of METEOR_SHOWERS) {
          if (cancelled()) return rows;
          const p = meteorPeak(s, y, site);
          if (p.peak.getTime() < a || p.peak.getTime() >= b) continue;
          const moonAtBest = p.moonAtBest?.kind === 'moonlit' ? `，此時月亮在天上（照明 ${fmtPct(p.moonAtBest.illumination)}）` : '，此時無月光';
          const best = p.bestDark
            ? `暗空中輻射點最高 ${formatTw(p.bestDark.time)}（方位 ${fmtAz(p.bestDark.pos.azimuthDeg)}、仰角 ${fmtDeg(p.bestDark.pos.altitudeDeg)}${moonAtBest}）`
            : '附近幾夜的天文暗空中輻射點都在地平線下';
          rows.push({
            key: `${s.id}-${y}`,
            title: `${s.name}　極大 ${formatTw(p.peak)}`,
            detail: `ZHR ${s.zhr}・極大時輻射點方位 ${fmtAz(p.radiantAtPeak.azimuthDeg)}、仰角 ${fmtDeg(p.radiantAtPeak.altitudeDeg)}・${best}・當夜月光：${moonlightText(p.moonlight)}`,
            time: p.bestDark?.time ?? p.peak,
            target: radiantTarget(s),
            // The peak in the title, not the click time; the best dark time is in the detail.
            cal: { kind, summary: `${s.name} 極大`, start: p.peak, end: p.peak },
          });
          await yieldToBrowser();
        }
      }
      rows.sort((x, y) => x.time.getTime() - y.time.getTime());
      break;
    }
    case 'solarEclipse':
      solarEclipsesVisible(site, twMidnight(from), ECLIPSE_YEARS).forEach((e, i) => {
        const kindText = { partial: '日偏食', annular: '日環食', total: '日全食' }[e.kind];
        rows.push(...eclipseRows(`s${i}`, `${kindText}（太陽面積被遮 ${fmtPct(e.obscuration)}）`, kindText, kind, e.phases, SUN));
      });
      break;
    case 'lunarEclipse':
      lunarEclipsesVisible(site, twMidnight(from), ECLIPSE_YEARS).forEach((e, i) => {
        const kindText = { penumbral: '半影月食', partial: '月偏食', total: '月全食' }[e.kind];
        rows.push(...eclipseRows(`l${i}`, kindText, kindText, kind, e.phases, MOON));
      });
      break;
  }
  progress(1);
  return rows;
}

const START_TEXT: Record<VisiblePass['startReason'], (minAlt: number) => string> = {
  rise: (a) => `升過 ${a}°`,
  exitShadow: () => '離開地影，從這裡開始看得到',
  twilight: () => '天色暗到看得見',
};
const END_TEXT: Record<VisiblePass['endReason'], (minAlt: number) => string> = {
  set: (a) => `降到 ${a}° 以下`,
  enterShadow: () => '進入地影，在這裡消失',
  twilight: () => '天色太亮',
};

function passRow(p: VisiblePass, label: string, minAlt: number): EventRow {
  const at = (x: VisiblePass['start']) => `${fmtTwSec(x.time)} 方位 ${fmtAz(x.azimuthDeg)} 仰角 ${fmtDeg(x.altitudeDeg)}`;
  return {
    key: `${p.noradId}-${p.start.time.getTime()}`,
    title: `${formatTw(p.start.time).slice(0, -5)} ${fmtTwSec(p.start.time)} 起　${label}（${p.sky === 'dark' ? '暗空' : '暮光'}）`,
    detail: `開始 ${at(p.start)}（${START_TEXT[p.startReason](minAlt)}）・最高 ${at(p.max)}・結束 ${at(p.end)}（${END_TEXT[p.endReason](minAlt)}）`,
    time: p.max.time,
    cal: { kind: 'satellite', summary: `${label}過境`, start: p.start.time, end: p.end.time },
  };
}

/** Dawn twilight before sunrise (astronomical → civil) or dusk twilight after sunset (civil → astronomical). */
function twilightText(site: Site, dir: 'rise' | 'set', day: string, sunEvent: Date): string {
  const kinds = ['civil', 'nautical', 'astronomical'] as const;
  const names = { civil: '民用', nautical: '航海', astronomical: '天文' };
  const parts = (dir === 'rise' ? [...kinds].reverse() : kinds).map((k) => {
    const t = dir === 'rise' ? twilight(site, k, 'dawn', twMidnight(day), 1) : twilight(site, k, 'dusk', sunEvent, 1);
    return `${names[k]} ${t ? formatTwTime(t) : '—'}`;
  });
  return `・${dir === 'rise' ? '曙光開始' : '暮光結束'}：${parts.join('、')}`;
}

export function EventPanel(props: {
  site: Site;
  observerLabel: string;
  date: string;
  onPick: (t: Date, target?: Target) => void;
  catalog: SatelliteCatalog;
  satId: number;
  setSatId: (id: number) => void;
  terrain: TerrainSource;
  calendarPlace: CalendarPlace | null;
  planLinkAt: (t: Date) => string | null;
}) {
  const [kind, setKind] = useState<EventKind>('milkyway');
  const [from, setFrom] = useState(props.date);
  const [to, setTo] = useState(addDays(props.date, 30));
  // Rows remember the observer and event kind they were computed for, so a later change marks them stale.
  const [rows, setRows] = useState<{ list: EventRow[]; key: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const runId = useRef(0);
  const [minAlt, setMinAlt] = useState(10);
  const isEclipse = kind === 'solarEclipse' || kind === 'lunarEclipse';
  const isSat = kind === 'satellite';
  useEnsureCatalog(props.catalog, isSat);
  const sat: Satellite | null = props.catalog.state?.sats.find((s) => s.noradId === props.satId) ?? null;
  const inputKey = JSON.stringify(isSat ? [props.site, kind, props.satId, minAlt] : [props.site, kind]);
  const stale = rows !== null && rows.key !== inputKey;
  const isRiseSet = kind === 'sunrise' || kind === 'sunset' || kind === 'moonrise' || kind === 'moonset';
  // Terrain times only for the site the skyline belongs to (the camera).
  const terrain = terrainForSite(props.terrain, props.site);
  const terrainReady = terrain.kind === 'ready';
  // Computed in slices after the list shows: a year of rows takes up to a few seconds.
  const terrainJobs = useMemo(
    () =>
      rows && terrainReady && !stale
        ? rows.list.flatMap((r): TerrainJob[] => (r.terrain ? [{ key: r.key, target: r.terrain.body, dir: r.terrain.dir, horizonTime: r.time }] : []))
        : null,
    [rows, terrainReady, stale],
  );
  const terrainEvents = useTerrainEvents(terrainJobs, terrain);
  const calTo = props.calendarPlace && !stale ? { place: props.calendarPlace, linkAt: props.planLinkAt } : null;
  const calItem = (r: EventRow): CalendarItem => {
    const ev = r.terrain && terrainReady ? terrainEvents.get(r.key) : undefined;
    const terrainLine = ev && r.terrain ? [`地形遮蔽後：${terrainEventText(ev, r.terrain.dir)}`] : [];
    return { ...r.cal, details: r.cal.details ?? [r.title, r.detail, ...terrainLine], pickTime: r.time };
  };

  const run = async () => {
    const id = ++runId.current;
    const key = inputKey;
    // Eclipses ignore 到, so an empty 到 must not block them.
    const r = clampDateRange(from, isEclipse ? from : to);
    if (!r) {
      setNote('請輸入完整的起訖日期。');
      setRows(null);
      return;
    }
    if (!isEclipse) {
      setFrom(r.from);
      setTo(r.to);
    }
    setNote(r.clamped ? '期間最長 366 天，已自動縮短。' : '');
    setRows(null);
    if (isSat) {
      if (!sat) return;
      const w = passWindow(new Date(), twMidnight(r.from), twMidnight(addDays(r.to, 1)));
      if (!w) {
        setNote(`衛星過境只提供現在起 ${PASS_HORIZON_DAYS} 天內：軌道根數發布後幾天內才準，更遠的預測誤差大到沒有意義。這段期間不在範圍內。`);
        setRows({ list: [], key });
        return;
      }
      if (w.clipped) setNote(`衛星過境只算到 ${formatTw(w.to)}（現在起 ${PASS_HORIZON_DAYS} 天）：軌道根數發布後幾天內才準，更遠的預測誤差大到沒有意義。`);
      try {
        const passes = findVisiblePasses(sat, props.site, w.from, w.to, { minAltDeg: minAlt });
        setRows({ list: passes.map((p) => passRow(p, satLabel(sat), minAlt)), key });
      } catch {
        setNote('計算失敗，請確認日期與位置後再試一次。');
      }
      return;
    }
    setProgress(0);
    try {
      const out = await compute(kind, r.from, r.to, props.site, setProgress, () => id !== runId.current);
      if (id !== runId.current) return;
      setRows({ list: out, key });
    } catch {
      if (id === runId.current) setNote('計算失敗，請確認日期與位置後再試一次。');
    } finally {
      if (id === runId.current) setProgress(null);
    }
  };

  return (
    <section>
      <div className="form">
        <label>
          事件{' '}
          <select value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
            {(Object.keys(KIND_TEXT) as EventKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_TEXT[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          從 <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        {!isEclipse && (
          <label>
            到 <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        )}
        {isSat && (
          <>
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
            <label>
              最低仰角 <input type="number" min={0} max={80} value={minAlt} onChange={(e) => setMinAlt(Math.min(80, Math.max(0, Number(e.target.value) || 0)))} />°
            </label>
          </>
        )}
        <button onClick={run} disabled={progress !== null || (isSat && !sat)}>
          查詢
        </button>
        {progress !== null && (
          <button onClick={() => (runId.current++, setProgress(null))}>停止</button>
        )}
      </div>
      {isSat && <SatelliteStatus catalog={props.catalog} sat={sat} />}
      {isSat && <p className="muted">列出現在起 {PASS_HORIZON_DAYS} 天內、看得到的過境（衛星被陽光照到、太陽低於 −6°、仰角在最低仰角以上）。時刻為台灣時間，點一筆把時間軸移到最高點那一分鐘。</p>}
      {isEclipse && <p className="muted">日食與月食列出起日後 {ECLIPSE_YEARS} 年內、觀測位置看得到至少一個階段的場次。</p>}
      {note && <p className="warn">{note}</p>}
      {progress !== null && <progress value={progress} max={1} />}
      {stale && <p className="warn">觀測位置或事件種類已變更，下列是舊條件的結果，請重新查詢。</p>}
      {rows && rows.list.length === 0 && <p className="muted">此期間沒有符合的事件。</p>}
      {isRiseSet && terrain.kind !== 'ready' && (
        <p>
          <TerrainLine source={terrain} target={SUN} dir="rise" horizonTime={null} />
        </p>
      )}
      {rows && rows.list.length > 0 && calTo && (
        <ExportAllButton items={rows.list.map(calItem)} to={calTo} label={kind === 'satellite' ? (sat ? `${satLabel(sat)}過境` : '衛星過境') : CAL_TEXT[kind]} />
      )}
      {rows && rows.list.length > 0 && (
        <ul className={stale ? 'rows dim' : 'rows'}>
          {rows.list.map((r) => (
            <li key={r.key} className={r.dim ? 'dim' : ''}>
              <button className="link" onClick={() => props.onPick(r.time, r.target)}>
                {r.title}
              </button>
              {calTo && (
                <>
                  {' '}
                  <CalendarButton item={calItem(r)} to={calTo} />
                </>
              )}
              <div className="muted small-text">{r.detail}</div>
              {r.terrain && terrainReady && !stale && (
                <div className="small-text">
                  地形遮蔽後：
                  <TerrainResult event={terrainEvents.get(r.key)} dir={r.terrain.dir} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Premises items={PREMISES[kind]} observerLabel={props.observerLabel} />
    </section>
  );
}
