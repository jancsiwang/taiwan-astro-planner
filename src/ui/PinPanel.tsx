// Camera / landmark pins: elevation sources, their relation, line of sight, Google links, KML.
import { useState, type ReactNode } from 'react';
import { googleEarthUrl, googleMapsUrl, streetViewUrl } from '../core/export/googleLinks';
import { relation } from '../core/geo/sightline';
import type { LatLon, Site, StandStatus } from '../core/types';
import type { Landmark } from '../data/landmarkTypes';
import type { PinId } from '../map/types';
import { fmtAz, fmtDeg, fmtDist, fmtElev } from './fmt';
import { Premises } from './Premises';
import type { LosResult } from './useStandLine';

export interface PinState {
  pos: LatLon;
  name: string;
  /** Terrain elevation at pos; undefined while loading, null without terrain data. */
  groundM: number | null | undefined;
  /** User-typed base elevation, m. */
  overrideM: number | null;
  /** Set when picked from the landmark database; cleared when the pin is dragged. */
  db: Landmark | null;
  /** Height added on top of the base (structures, lighthouse towers), m. */
  structureM: number;
}

export type ElevationSource = '手動輸入' | '地標資料庫' | '燈高減構造高度' | '地形資料' | '地形讀取中' | '無資料';

export function baseElevation(p: PinState): { m: number | null; source: ElevationSource } {
  if (p.overrideM !== null) return { m: p.overrideM, source: '手動輸入' };
  if (p.db?.elevationM != null) return { m: p.db.elevationM, source: '地標資料庫' };
  if (p.db?.type === 'lighthouse' && p.db.lightHeightM !== null && p.db.towerHeightM !== null) {
    return { m: p.db.lightHeightM - p.db.towerHeightM, source: '燈高減構造高度' };
  }
  if (p.groundM === undefined) return { m: null, source: '地形讀取中' };
  if (p.groundM === null) return { m: null, source: '無資料' };
  return { m: p.groundM, source: '地形資料' };
}

/**
 * A new pin at pos. A lighthouse keeps its tower height whichever pin it becomes: the camera never adds it
 * (pinSite with withStructure false), and after a swap the landmark top is the full light height.
 */
export function newPin(pos: LatLon, name: string, db: PinState['db']): PinState {
  return { pos, name, groundM: undefined, overrideM: null, db, structureM: db?.type === 'lighthouse' ? (db.towerHeightM ?? 0) : 0 };
}

/** Camera eye or landmark top as a Site; null until an elevation is known. */
export function pinSite(p: PinState, withStructure: boolean): Site | null {
  const b = baseElevation(p);
  if (b.m === null) return null;
  return { ...p.pos, elevationM: b.m + (withStructure ? p.structureM : 0) };
}

/** Accepted manual base elevation, m (lowest dry land about -430 m, highest summit about 8,850 m). Also the limit for stored pins. */
export const MANUAL_ELEVATION_MIN_M = -500;
export const MANUAL_ELEVATION_MAX_M = 9_000;
/** Accepted structure height, m (the tallest buildings are about 830 m). Also the limit for stored pins. */
export const STRUCTURE_MAX_M = 1_000;

/** A typed manual elevation: null for an empty field; undefined (keystroke ignored) for anything outside the limits. */
export function typedOverride(text: string): number | null | undefined {
  if (text === '') return null;
  const v = Number(text);
  return Number.isFinite(v) && v >= MANUAL_ELEVATION_MIN_M && v <= MANUAL_ELEVATION_MAX_M ? v : undefined;
}

/** A typed structure height: empty is 0; undefined (not used) for anything outside 0 to the limit. */
export function typedStructure(text: string): number | undefined {
  if (text === '') return 0;
  const v = Number(text);
  return Number.isFinite(v) && v >= 0 && v <= STRUCTURE_MAX_M ? v : undefined;
}

/** Text typed into a number field and not applied yet, with the applied value and the pin it was typed against. */
export interface FieldDraft {
  text: string;
  value: number | null;
  /** The pin's identity (its position): text typed for one pin never reaches another. */
  pin: string;
}
export type FieldEvent = { type: 'type'; text: string } | { type: 'commit' };

const draftFor = (d: FieldDraft | null, value: number | null, pin: string) => (d && d.value === value && d.pin === pin ? d : null);

/** What a number field shows: its draft while the pin and its applied value are the ones it was typed against, else the value. */
export function fieldText(draft: FieldDraft | null, value: number | null, pin: string): string {
  return draftFor(draft, value, pin)?.text ?? (value === null ? '' : String(value));
}

/**
 * One step of a number field that applies on commit (Enter, or leaving the field): typing applies nothing; a
 * commit applies a value in range, or keeps the typed text and the earlier value. A draft typed against another
 * pin or value (swap, undo, removal, a new spot) is dropped, never applied.
 */
export function fieldStep(
  draft: FieldDraft | null,
  ev: FieldEvent,
  applied: { value: number | null; pin: string },
  parse: (text: string) => number | null | undefined,
): { draft: FieldDraft | null; apply?: number | null } {
  if (ev.type === 'type') return { draft: { text: ev.text, value: applied.value, pin: applied.pin } };
  const d = draftFor(draft, applied.value, applied.pin);
  if (!d) return { draft: null };
  const v = parse(d.text);
  return v === undefined ? { draft: d } : { draft: null, apply: v };
}

const limitText = (m: number) => m.toLocaleString('en-US').replace('-', '−');

/**
 * A number input applied on Enter or on leaving it (see fieldStep). A value outside min..max is shown with the
 * accepted range and is not passed on, so the computations keep the value from before typing.
 */
function NumberField(props: {
  value: number | null;
  /** The pin's identity; see FieldDraft. */
  pin: string;
  parse: (text: string) => number | null | undefined;
  min: number;
  max: number;
  step: string;
  placeholder?: string;
  unit: ReactNode;
  onValue: (v: number | null) => void;
}) {
  const [draft, setDraft] = useState<FieldDraft | null>(null);
  // Text kept for another pin or value is discarded, not just hidden, so an undo cannot bring it back.
  if (draft && !draftFor(draft, props.value, props.pin)) setDraft(null);
  const step = (ev: FieldEvent) => {
    const r = fieldStep(draft, ev, { value: props.value, pin: props.pin }, props.parse);
    setDraft(r.draft);
    if (r.apply !== undefined) props.onValue(r.apply);
  };
  const text = fieldText(draft, props.value, props.pin);
  const pending = text !== fieldText(null, props.value, props.pin);
  return (
    <>
      <input
        type="number"
        step={props.step}
        min={props.min}
        max={props.max}
        value={text}
        placeholder={props.placeholder}
        onChange={(e) => step({ type: 'type', text: e.target.value })}
        onBlur={() => step({ type: 'commit' })}
        onKeyDown={(e) => e.key === 'Enter' && step({ type: 'commit' })}
      />{' '}
      {props.unit}
      {props.parse(text) === undefined ? (
        <span className="warn">
          {' '}
          超出範圍：可接受 {limitText(props.min)} 到 {limitText(props.max)} m，這個值未採用
        </span>
      ) : (
        pending && <span className="muted"> 按 Enter 或離開欄位後採用</span>
      )}
    </>
  );
}

/** How to place a pin, shown wherever a pin is missing. */
export const PIN_HINT = '點地圖任一處或地圖上的內建地標，或用上方搜尋，再選「設為拍攝點」或「設為地標」；圖釘可拖曳。';

const STAND_TEXT: Record<StandStatus, string> = { match: '對位', visible: '看得到地標', blocked: '被地形擋住', noData: '無地形資料' };

function losText(l: LosResult): string {
  switch (l.kind) {
    case 'none':
      return '';
    case 'loading':
      return '視線檢查中…';
    case 'tooClose':
      return '距離過近（60 m 內），不判斷遮蔽';
    case 'clear':
      return '視線通暢，看得到地標頂端';
    case 'blocked':
      return `被地形擋住（距拍攝點 ${fmtDist(l.atM)} 處）`;
    case 'noData':
      return '部分地形無資料，無法判斷（不代表看得到）';
  }
}

export function PinPanel(props: {
  camera: PinState | null;
  landmark: PinState | null;
  /** `at`: the pin's position when the value was typed; a pin that has moved since is left alone. */
  onChange: (id: PinId, patch: Partial<PinState>, at: LatLon) => void;
  onRemove: (id: PinId) => void;
  los: LosResult;
  bodyAzimuthDeg: number;
  bodyAltitudeDeg: number;
  standLengthKm: number;
  setStandLengthKm: (km: number) => void;
  standCounts: Partial<Record<StandStatus, number>>;
  standLoading: boolean;
  onExportKml: () => void;
  observerLabel: string;
}) {
  const cam = props.camera ? pinSite(props.camera, false) : null;
  const top = props.landmark ? pinSite(props.landmark, true) : null;
  const rel = cam && top ? relation(cam, top) : null;
  // Within NEAR_SKIP_M the azimuth and elevation angle are meaningless.
  const aim = rel && !rel.tooClose ? rel : null;

  const pinBlock = (id: PinId, p: PinState | null) => {
    const title = id === 'camera' ? '拍攝點' : '地標';
    if (!p) return <p className="muted">尚未放置{title}：{PIN_HINT}</p>;
    const b = baseElevation(p);
    const site = pinSite(p, id === 'landmark');
    // Street View / Earth look from the camera toward the landmark (or the body), and from the landmark the other way.
    const heading = id === 'camera' ? (aim ? aim.azimuthDeg : props.bodyAzimuthDeg) : aim ? (aim.azimuthDeg + 180) % 360 : props.bodyAzimuthDeg;
    const pitch = id === 'camera' && rel ? rel.elevationAngleDeg : Math.max(0, Math.min(30, props.bodyAltitudeDeg));
    return (
      <div className="pin">
        <h4>
          {title}：{p.name}
          {p.db?.confidence === 'medium' && <span className="tag">資料可信度中</span>}
          <button className="small" onClick={() => props.onRemove(id)}>
            移除
          </button>
        </h4>
        <div className="kv">
          <span>座標</span>
          <span>
            {p.pos.lat.toFixed(5)}, {p.pos.lon.toFixed(5)}
          </span>
          <span>{id === 'camera' ? '海拔' : '基準高程'}</span>
          <span>
            {b.m !== null ? fmtElev(b.m) : '—'}（{b.source}）
          </span>
          {p.groundM !== undefined && b.source !== '地形資料' && (
            <>
              <span>地形資料</span>
              <span>{p.groundM === null ? '無資料' : fmtElev(p.groundM)}</span>
            </>
          )}
          <span>手動高程</span>
          <span>
            <NumberField
              pin={`${p.pos.lat},${p.pos.lon}`}
              value={p.overrideM}
              parse={typedOverride}
              min={MANUAL_ELEVATION_MIN_M}
              max={MANUAL_ELEVATION_MAX_M}
              step="1"
              placeholder="留空＝自動"
              unit="m"
              onValue={(v) => props.onChange(id, { overrideM: v }, p.pos)}
            />
          </span>
          {id === 'landmark' && (
            <>
              <span>結構高度</span>
              <span>
                <NumberField
                  pin={`${p.pos.lat},${p.pos.lon}`}
                  value={p.structureM}
                  parse={typedStructure}
                  min={0}
                  max={STRUCTURE_MAX_M}
                  step="0.1"
                  unit="m（燈塔預填構造高度）"
                  onValue={(v) => props.onChange(id, { structureM: v ?? 0 }, p.pos)}
                />
              </span>
              <span>頂端高程</span>
              <span>{site ? fmtElev(site.elevationM) : '—'}</span>
            </>
          )}
          {p.db && (
            <>
              <span>資料庫備註</span>
              <span className="small-text">
                {p.db.note}
                {p.db.lightHeightM !== null && `；燈高 ${p.db.lightHeightM} m、構造高度 ${p.db.towerHeightM} m（航港局）`}
              </span>
            </>
          )}
        </div>
        <div className="links">
          <a href={googleMapsUrl(p.pos)} target="_blank" rel="noreferrer">
            Google 地圖
          </a>
          <a href={streetViewUrl(p.pos, heading, pitch)} target="_blank" rel="noreferrer">
            街景
          </a>
          <a href={googleEarthUrl(p.pos, (site?.elevationM ?? 0) + 2, heading, pitch)} target="_blank" rel="noreferrer">
            Google Earth（非正式網址）
          </a>
        </div>
      </div>
    );
  };

  return (
    <section>
      {pinBlock('camera', props.camera)}
      {pinBlock('landmark', props.landmark)}

      {rel && (
        <div className="result">
          <h4>拍攝點 → 地標</h4>
          {rel.tooClose ? (
            <p className="warn">兩個圖釘相距 {fmtDist(rel.distanceM)}，距離過近（60 m 內），不計算方位、視仰角與遮蔽。</p>
          ) : (
            <div className="kv">
              <span>方位角</span>
              <span>{fmtAz(rel.azimuthDeg)}</span>
              <span>距離</span>
              <span>{fmtDist(rel.distanceM)}</span>
              <span>頂端視仰角</span>
              <span>{fmtDeg(rel.elevationAngleDeg, 2)}</span>
              <span>視線</span>
              <span className={props.los.kind === 'blocked' ? 'warn' : props.los.kind === 'noData' ? 'warn' : ''}>{losText(props.los)}</span>
            </div>
          )}
        </div>
      )}

      {props.landmark && (
        <div className="result">
          <h4>站位線（沿目前天體方位、從地標往外）</h4>
          <label>
            長度{' '}
            <input
              type="number"
              min={1}
              max={80}
              value={props.standLengthKm}
              onChange={(e) => props.setStandLengthKm(Math.min(80, Math.max(1, Number(e.target.value) || 1)))}
            />{' '}
            km（1 到 80）
          </label>
          <p>
            {props.standLoading
              ? '計算中…'
              : (Object.keys(STAND_TEXT) as StandStatus[])
                  .filter((s) => props.standCounts[s])
                  .map((s) => `${STAND_TEXT[s]} ${((props.standCounts[s]! * 50) / 1000).toFixed(1)} km`)
                  .join('、') || '—'}
          </p>
          <p className="legend">
            <span className="sw match" />對位 <span className="sw visible" />看得到 <span className="sw blocked" />被擋 <span className="sw nodata" />無地形資料
          </p>
        </div>
      )}

      <button onClick={props.onExportKml} disabled={!props.camera && !props.landmark}>
        匯出 KML
      </button>
      <Premises items={['observer', 'terrain', 'nearSkip', 'refraction', 'standLine', 'landmarkElevation', 'earth', 'pinStorage']} observerLabel={props.observerLabel} />
    </section>
  );
}
