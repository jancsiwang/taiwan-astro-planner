// Planner shell: state, map wiring and the panels.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GALACTIC_CENTER, horizontalAt } from './core/astro/body';
import { galacticPlane } from './core/astro/galactic';
import { skyStateAt } from './core/astro/night';
import { moonPhase } from './core/astro/riseSet';
import { buildKml } from './core/export/kml';
import { aircraftView, frameStatus, type Frame } from './core/aircraft/geometry';
import { direct } from './core/geo/geodesy';
import { relation } from './core/geo/sightline';
import { defaultTolerance, segmentsByStatus, STAND_LINE_DEFAULT_LENGTH_M, type AlignTolerance } from './core/geo/standLine';
import { createElevationSampler } from './core/terrain/terrarium';
import { TW_OFFSET_MS, twDateString, twNoonUtc } from './core/time';
import type { LatLon, Site, StandStatus, Target } from './core/types';
import { fieldOfViewDeg, frameEdgeAzimuths, type Lens, type ViewDir } from './core/view/lens';
import { landmarksInView, nightTrack, siteInView } from './core/view/sky';
import { skylineAt } from './core/view/skyline';
import { LANDMARKS } from './data/landmarks';
import type { Landmark } from './data/landmarkTypes';
import { createPlannerMap } from './map/maplibrePlannerMap';
import type { BasemapId, MapLandmark, MapLine, MapObject, PinId, PlannerMap } from './map/types';
import { AircraftAttribution, AirPanel, type AircraftRow } from './ui/AirPanel';
import { AlignmentPanel } from './ui/AlignmentPanel';
import { browserTileLoader } from './ui/browserTileLoader';
import { EventPanel } from './ui/EventPanel';
import { FramingPanel } from './ui/FramingPanel';
import { useLongExposureCheck } from './ui/LongExposureCheck';
import { FramingView, VIEW_ALT_MAX_DEG, VIEW_ALT_MIN_DEG, type SkyMarker, type TrackPoint } from './ui/FramingView';
import { fmtAz, fmtDist, fmtTwSec, nightOf } from './ui/fmt';
import { locate } from './ui/geolocation';
import { MapPopup, type PopupState } from './ui/MapPopup';
import { NightPanel } from './ui/NightPanel';
import { newPin, pinSite, PinPanel, type PinState } from './ui/PinPanel';
import type { CalendarPlace } from './ui/calendar';
import { decodePlan, encodePlan, type Plan } from './ui/planLink';
import { pinsReducer } from './ui/pins';
import { browserPinStore, loadPins, pinSaver } from './ui/pinStorage';
import { currentShare, nextLinkNote, PinSummary, type LinkNote, type ShareResult } from './ui/PinSummary';
import { SourcesButton } from './ui/SourcesDialog';
import { SearchBar, type SearchPick } from './ui/SearchBar';
import { Timeline } from './ui/Timeline';
import { useAircraftFeed, type AircraftFeedState } from './ui/useAircraft';
import { ISS_ID, satLabel, useLiveSatellite, useSatelliteCatalog } from './ui/useSatellites';
import { useSkyline } from './ui/useSkyline';
import { terrainSource } from './ui/TerrainRiseSet';
import { useLineOfSight, useStandLine } from './ui/useStandLine';

type Tab = 'pins' | 'events' | 'night' | 'align' | 'air' | 'view';
const TAB_TEXT: Record<Tab, string> = { pins: '圖釘', events: '事件查詢', night: '當晚', align: '對位搜尋', air: __PUBLIC_BUILD__ ? '衛星' : '衛星與飛機', view: '模擬取景' };

const AZIMUTH_LINE_M = 60_000;
const AZIMUTH_LINE_STEP_M = 1_000;
/** Share of the vertical field of view between the frame centre and the skyline by default (skyline 1/5 up the frame). */
const VIEW_DEFAULT_SKYLINE_OFFSET = 0.3;
/** Default timeline position: 22:00 UTC+8, i.e. 600 min after noon. */
const DEFAULT_MINUTE = 600;
const BASE_TARGETS: Target[] = [GALACTIC_CENTER, { kind: 'moon' }, { kind: 'sun' }];

/** Built-in landmarks on the map, in label priority order: peaks by elevation, then lighthouses, then spots. */
const KIND_RANK: Record<Landmark['type'], number> = { peak: 0, lighthouse: 1, spot: 2 };
const MAP_LANDMARKS: MapLandmark[] = [...LANDMARKS]
  .sort((a, b) => KIND_RANK[a.type] - KIND_RANK[b.type] || (b.elevationM ?? 0) - (a.elevationM ?? 0))
  .map((l) => ({ id: l.id, pos: { lat: l.lat, lon: l.lon }, name: l.name, kind: l.type }));

const targetName = (t: Target) => (t.kind === 'star' ? t.name : t.kind === 'sun' ? '太陽' : '月亮');
const sampler = createElevationSampler(browserTileLoader);
const pinStore = browserPinStore();

export default function App() {
  const [tab, setTab] = useState<Tab>('pins');
  // Tonight: the night that starts on today's date (UTC+8).
  const [date, setDate] = useState(() => twDateString(new Date()));
  const [minute, setMinute] = useState(DEFAULT_MINUTE);
  const [target, setTarget] = useState<Target>(GALACTIC_CENTER);
  const [extraTarget, setExtraTarget] = useState<Target | null>(null);
  const [tolerance, setTolerance] = useState<AlignTolerance>(defaultTolerance(GALACTIC_CENTER));
  const [darkOnly, setDarkOnly] = useState(true);
  // Pins from the last visit; malformed stored data gives no pin.
  const [pins, dispatchPins] = useReducer(pinsReducer<PinState>, null, () => ({ ...loadPins(pinStore, LANDMARKS), past: [] }));
  const { camera, landmark } = pins;
  const [showLandmarks, setShowLandmarks] = useState(true);
  const [popup, setPopup] = useState<PopupState | null>(null);
  const popupEl = useMemo(() => document.createElement('div'), []);
  const [locating, setLocating] = useState(false);
  const [locateMessage, setLocateMessage] = useState<string | null>(null);
  const [center, setCenter] = useState<{ pos: LatLon; groundM: number | null } | null>(null);
  const [basemap, setBasemap] = useState<BasemapId>('emap');
  const [hillshade, setHillshade] = useState(false);
  const [terrain3d, setTerrain3d] = useState(false);
  const [nightLights, setNightLights] = useState(false);
  const [nightOpacity, setNightOpacity] = useState(0.7);
  const [standLengthKm, setStandLengthKm] = useState(STAND_LINE_DEFAULT_LENGTH_M / 1000);
  const catalog = useSatelliteCatalog();
  const [satId, setSatId] = useState(ISS_ID);
  const [satLive, setSatLive] = useState(false);
  const [airOn, setAirOn] = useState(false);
  const [airRadiusKm, setAirRadiusKm] = useState(100);
  const [frameShape, setFrameShape] = useState({ halfWidthDeg: 30, maxElevationDeg: 45 });
  const [lens, setLens] = useState<Lens>({ focalMm: 24, crop: 1, orientation: 'landscape' });
  /** Direction typed or dragged in 模擬取景; null follows the default. */
  const [viewOverride, setViewOverride] = useState<ViewDir | null>(null);
  const [share, setShare] = useState<ShareResult | null>(null);
  const [linkNote, setLinkNote] = useState<LinkNote | null>(null);
  /** A plan link's direction, kept until the pin-change effect below has seen the link's pins. */
  const pendingView = useRef<{ view: ViewDir | null; camera: LatLon | null; landmark: LatLon | null } | null>(null);

  const time = useMemo(() => new Date(twNoonUtc(date).getTime() + minute * 60_000), [date, minute]);
  const targets = extraTarget ? [...BASE_TARGETS, extraTarget] : BASE_TARGETS;

  // Camera if set, else landmark (provisional), else map centre (provisional).
  const cameraSite = camera ? pinSite(camera, false) : null;
  const landmarkTop = landmark ? pinSite(landmark, true) : null;
  const observer: { site: Site; label: string } | null = useMemo(() => {
    if (camera) return { site: cameraSite ?? { ...camera.pos, elevationM: 0 }, label: cameraSite ? '拍攝點' : '拍攝點（高程未知，暫以 0 m 計）' };
    if (landmark) return { site: landmarkTop ?? { ...landmark.pos, elevationM: 0 }, label: '地標（暫定，請放拍攝點）' };
    if (center) return { site: { ...center.pos, elevationM: center.groundM ?? 0 }, label: `地圖中心（暫定，請放拍攝點）` };
    return null;
    // cameraSite/landmarkTop are rebuilt every render; their elevations are the parts that matter.
  }, [camera, landmark, center, cameraSite?.elevationM, landmarkTop?.elevationM]);

  const sat = catalog.state?.sats.find((s) => s.noradId === satId) ?? null;
  const live = useLiveSatellite(sat, observer?.site ?? null, satLive);

  // ---- Map ----
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<PlannerMap | null>(null);
  const handlers = useRef<{ click: (p: LatLon) => void; drag: (id: PinId, p: LatLon) => void; landmark: (id: string) => void }>({
    click: () => {},
    drag: () => {},
    landmark: () => {},
  });

  // Terrain elevation for any pin that does not have it yet (new, moved, or restored by undo while loading).
  // A result for a position the pin has since left is dropped by the reducer.
  useEffect(() => {
    for (const id of ['camera', 'landmark'] as const) {
      const p = pins[id];
      if (!p || p.groundM !== undefined) continue;
      const at = p.pos;
      sampler.sample([at]).then(([h]) => dispatchPins({ type: 'patch', id, patch: { groundM: h }, at }));
    }
  }, [camera?.pos, camera?.groundM, landmark?.pos, landmark?.groundM]);

  // Every change is kept, undo and remove included; with no pins the stored entry is cleared.
  // Opening the app writes nothing, so an entry this version cannot read is kept until the pins change.
  const [savePins] = useState(() => pinSaver(pinStore, { camera, landmark }));
  useEffect(() => savePins({ camera, landmark }), [camera, landmark]);

  const placePin = useCallback((id: PinId, pos: LatLon, name: string, db: PinState['db'] = null) => {
    dispatchPins({ type: 'set', id, pin: newPin(pos, name, db) });
  }, []);

  /** Shows the other pin too when both exist, otherwise flies to pos. */
  const showPinAt = (id: PinId, pos: LatLon) => {
    const other = id === 'camera' ? landmark : camera;
    if (other) mapRef.current?.fitPoints([pos, other.pos]);
    else mapRef.current?.flyTo(pos, 13);
  };

  const openPopupAt = (pos: LatLon, lm: Landmark | null) => {
    setPopup({ pos, landmark: lm, groundM: undefined });
    // Opening closes any earlier popup; its onClose sees a different pos and leaves the new state alone.
    mapRef.current?.openPopup(pos, popupEl, () => setPopup((cur) => (cur && cur.pos === pos ? null : cur)));
    sampler.sample([pos]).then(([h]) => setPopup((cur) => (cur && cur.pos === pos ? { ...cur, groundM: h } : cur)));
  };
  const setPinFromPopup = (id: PinId) => {
    if (!popup) return;
    placePin(id, popup.pos, popup.landmark?.name ?? '地圖點選', popup.landmark);
    mapRef.current?.closePopup();
  };

  handlers.current.click = (p) => openPopupAt(p, null);
  handlers.current.landmark = (lmId) => {
    const lm = LANDMARKS.find((l) => l.id === lmId);
    if (lm) openPopupAt({ lat: lm.lat, lon: lm.lon }, lm);
  };
  handlers.current.drag = (id, p) => {
    const old = pins[id];
    if (!old) return;
    // A manual elevation belongs to the old spot, so it is dropped along with the database values.
    dispatchPins({
      type: 'set',
      id,
      pin: { ...old, pos: p, groundM: undefined, overrideM: null, db: null, name: old.db ? `${old.name}（已移動）` : old.name, structureM: old.db ? 0 : old.structureM },
    });
  };

  const useMyLocation = async () => {
    setLocating(true);
    setLocateMessage(null);
    const r = await locate();
    setLocating(false);
    if (!r.ok) {
      setLocateMessage(r.message);
      return;
    }
    placePin('camera', r.pos, `我的位置（誤差約 ${Math.round(r.accuracyM)} m）`);
    showPinAt('camera', r.pos);
  };

  useEffect(() => {
    const m = createPlannerMap(mapEl.current!);
    mapRef.current = m;
    const offs = [
      m.onClick((p) => handlers.current.click(p)),
      m.onLandmarkClick((id) => handlers.current.landmark(id)),
      m.onPinDragEnd((id, p) => handlers.current.drag(id, p)),
      m.onMoveEnd((c) => {
        setCenter({ pos: c, groundM: null });
        sampler.sample([c]).then(([h]) => setCenter((old) => (old && old.pos === c ? { ...old, groundM: h } : old)));
      }),
    ];
    setCenter({ pos: m.getCenter(), groundM: null });
    // Show the pins restored from the last visit (this effect runs once, with the first state).
    m.fitPoints([pins.camera, pins.landmark].filter((p): p is PinState => p !== null).map((p) => p.pos));
    return () => {
      offs.forEach((off) => off());
      m.destroy();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => mapRef.current?.setBasemap(basemap), [basemap]);
  useEffect(() => mapRef.current?.setHillshade(hillshade), [hillshade]);
  useEffect(() => mapRef.current?.setTerrain3d(terrain3d), [terrain3d]);
  useEffect(() => mapRef.current?.setNightLights({ visible: nightLights, opacity: nightOpacity }), [nightLights, nightOpacity]);
  useEffect(() => mapRef.current?.setPin('camera', camera?.pos ?? null), [camera?.pos]);
  useEffect(() => mapRef.current?.setPin('landmark', landmark?.pos ?? null), [landmark?.pos]);
  useEffect(() => mapRef.current?.setLandmarks(showLandmarks ? MAP_LANDMARKS : []), [showLandmarks]);

  // ---- Target, tolerance ----
  const chooseTarget = (t: Target) => {
    setTarget(t);
    setTolerance(defaultTolerance(t));
    // The galactic centre defaults to astronomical darkness only.
    const isGc = t.kind === 'star' && t.id === 'gc';
    setDarkOnly(isGc);
    if (t.kind === 'star' && !isGc) setExtraTarget(t);
  };

  const pick = (t: Date, tg?: Target) => {
    const n = nightOf(t);
    setDate(n.date);
    setMinute(Math.min(1439, Math.max(0, n.minute)));
    if (tg) chooseTarget(tg);
  };

  // ---- Lines ----
  const body = observer ? horizontalAt(target, observer.site, time) : { azimuthDeg: 0, altitudeDeg: 0 };
  const sky = observer ? skyStateAt(observer.site, time) : 'day';
  // The framing direction is camera → landmark when both exist, else the timeline target's azimuth.
  const toLandmark = cameraSite && landmarkTop ? relation(cameraSite, landmarkTop) : null;
  const frameAz = toLandmark && !toLandmark.tooClose ? toLandmark.azimuthDeg : body.azimuthDeg;
  const stand = useStandLine({ landmarkTop, target, time, lengthM: standLengthKm * 1000, tolerance, sampler });
  const los = useLineOfSight(cameraSite, landmarkTop, sampler);
  const standSegments = useMemo(() => segmentsByStatus(stand.samples), [stand.samples]);
  const standCounts = useMemo(() => {
    const c: Partial<Record<StandStatus, number>> = {};
    for (const s of stand.samples) c[s.status] = (c[s.status] ?? 0) + 1;
    return c;
  }, [stand.samples]);

  const azimuthLine: LatLon[] = useMemo(() => {
    if (!observer) return [];
    const pts: LatLon[] = [];
    for (let d = 0; d <= AZIMUTH_LINE_M; d += AZIMUTH_LINE_STEP_M) pts.push(direct(observer.site, body.azimuthDeg, d));
    return pts;
  }, [observer, body.azimuthDeg]);

  // ---- 模擬取景 ----
  const viewOn = tab === 'view';
  const cameraKey = cameraSite ? `${cameraSite.lat},${cameraSite.lon},${cameraSite.elevationM}` : null;
  // 當晚 and 事件查詢 use the same skyline for the terrain rise and set times; keeping it on across these
  // tabs avoids aborting a run when switching between them.
  const skyRun = useSkyline(cameraSite, viewOn || tab === 'night' || tab === 'events');
  const skyline = skyRun.skyline;
  const cameraState = !camera ? 'none' : cameraSite ? 'ready' : camera.groundM === undefined ? 'loading' : 'noElevation';
  const terrain = terrainSource(cameraSite, cameraState, skyRun);
  const fov = fieldOfViewDeg(lens);
  const defaultView: ViewDir = useMemo(() => {
    const s = skyline ? skylineAt(skyline, frameAz) : null;
    const base = s && !s.noData ? s.angleDeg : 0;
    const alt = base + VIEW_DEFAULT_SKYLINE_OFFSET * fov.verticalDeg;
    return { azimuthDeg: frameAz, altitudeDeg: Math.min(VIEW_ALT_MAX_DEG, Math.max(VIEW_ALT_MIN_DEG, alt)) };
  }, [skyline, frameAz, fov.verticalDeg]);
  const view = viewOverride ?? defaultView;
  const exposure = useLongExposureCheck({ site: cameraState === 'ready' ? cameraSite : null, start: time, view, lens, skyline, catalog });
  // A moved pin changes what the default points at, so a typed or dragged direction is dropped; except the
  // direction of a plan link, whose pins arrive in the same change.
  const seenPins = useRef<{ camera?: LatLon; landmark?: LatLon } | null>(null);
  useEffect(() => {
    // StrictMode runs this again without a change; that run must not use up a link's direction.
    const prev = seenPins.current;
    seenPins.current = { camera: camera?.pos, landmark: landmark?.pos };
    if (prev && prev.camera === camera?.pos && prev.landmark === landmark?.pos) return;
    const p = pendingView.current;
    pendingView.current = null;
    const same = (a: LatLon | undefined, b: LatLon | null) => (a && b ? a.lat === b.lat && a.lon === b.lon : !a && !b);
    const fromLink = p !== null && same(camera?.pos, p.camera) && same(landmark?.pos, p.landmark);
    setViewOverride(fromLink ? p.view : null);
    // The map moves to a link's pins here, on the live map: under StrictMode the map the link effect saw is
    // destroyed and replaced by one that fits the pins of the first render.
    if (fromLink) {
      const pts = [camera?.pos, landmark?.pos].filter((x): x is LatLon => x !== undefined);
      if (pts.length) mapRef.current?.fitPoints(pts);
    }
  }, [camera?.pos, landmark?.pos]);
  const viewSky = useMemo(() => {
    if (!viewOn || !cameraSite) return null;
    const markers: SkyMarker[] = [
      { label: '太陽', pos: horizontalAt({ kind: 'sun' }, cameraSite, time), color: '#ffd600' },
      { label: `月亮 ${Math.round(moonPhase(time).illumination * 100)}%`, pos: horizontalAt({ kind: 'moon' }, cameraSite, time), color: '#cfd8dc' },
      { label: '銀河中心', pos: horizontalAt(GALACTIC_CENTER, cameraSite, time), color: '#ff8a65' },
    ];
    if (target.kind === 'star' && target.id !== 'gc') markers.push({ label: target.name, pos: horizontalAt(target, cameraSite, time), color: '#ffd166' });
    return { markers, plane: galacticPlane(cameraSite, time) };
    // cameraSite is rebuilt every render; cameraKey carries its value.
  }, [viewOn, cameraKey, time, target]);
  const track: TrackPoint[] = useMemo(() => {
    if (!viewOn || !cameraSite) return [];
    return nightTrack(target, cameraSite, date).map((p) => ({
      pos: p.pos,
      hourLabel: p.hour ? String(new Date(p.time.getTime() + TW_OFFSET_MS).getUTCHours()) : null,
    }));
  }, [viewOn, cameraKey, target, date]);
  const viewLandmarks = useMemo(
    () => (skyline && cameraSite ? landmarksInView(cameraSite, LANDMARKS, skyline.rayMaxAngle).filter((l) => l.landmark.id !== landmark?.db?.id) : []),
    [skyline, cameraKey, landmark?.db?.id],
  );
  const selectedInView = useMemo(() => {
    if (!cameraSite || !landmarkTop || !landmark) return null;
    const v = siteInView(cameraSite, landmarkTop, skyline ? skyline.rayMaxAngle : () => ({ angleDeg: -90, noData: true }));
    return v ? { ...v, name: landmark.name } : null;
  }, [cameraKey, landmarkTop?.lat, landmarkTop?.lon, landmarkTop?.elevationM, skyline, landmark?.name]);
  const viewEdges: LatLon[][] = useMemo(() => {
    if (!viewOn || !cameraSite) return [];
    return frameEdgeAzimuths(view, lens).map((az) => {
      const pts: LatLon[] = [];
      for (let d = 0; d <= AZIMUTH_LINE_M; d += AZIMUTH_LINE_STEP_M) pts.push(direct(cameraSite, az, d));
      return pts;
    });
  }, [viewOn, cameraKey, view.azimuthDeg, view.altitudeDeg, lens]);
  const viewDefaultLabel =
    (toLandmark && !toLandmark.tooClose && landmark ? `朝地標「${landmark.name}」${fmtAz(frameAz)}` : `朝${targetName(target)}在時間軸時刻的方位 ${fmtAz(frameAz)}`) +
    '，仰角讓該方位的天際線落在框內下方約五分之一處';

  useEffect(() => {
    const lines: MapLine[] = standSegments.map((s, i) => ({ id: `stand-${i}`, coords: s.coords, style: `stand-${s.status}` as MapLine['style'] }));
    if (azimuthLine.length) lines.push({ id: 'azimuth', coords: azimuthLine, style: body.altitudeDeg >= 0 ? 'azimuth' : 'azimuthBelowHorizon' });
    live.track.forEach((seg, i) => lines.push({ id: `sat-track-${i}`, coords: seg, style: 'satellite-track' }));
    viewEdges.forEach((coords, i) => lines.push({ id: `view-edge-${i}`, coords, style: 'view-edge' }));
    mapRef.current?.setLines(lines);
  }, [standSegments, azimuthLine, body.altitudeDeg, live.track, viewEdges]);

  const satView = live.view;

  // ---- Aircraft ----
  // No aircraft layer in the public build. The flag is fixed at build time, so the hook order never changes.
  const air: AircraftFeedState = __PUBLIC_BUILD__ ? { data: null, error: null } : useAircraftFeed(observer?.site ?? null, airRadiusKm, airOn);
  const frameLabel =
    toLandmark && !toLandmark.tooClose
      ? `拍攝點→地標 ${fmtAz(frameAz)}`
      : `${targetName(target)}在時間軸時刻的方位 ${fmtAz(frameAz)}${body.altitudeDeg < 0 ? '（此時在地平線下）' : ''}`;
  const frame: Frame = useMemo(() => ({ azimuthDeg: frameAz, ...frameShape }), [frameAz, frameShape]);
  const airRows: AircraftRow[] = useMemo(() => {
    if (!air.data || !observer) return [];
    const rows = air.data.aircraft.map((ac) => ({ ac, view: aircraftView(observer.site, ac), status: frameStatus(observer.site, ac, frame) }));
    return rows.sort((a, b) => (a.view?.distanceM ?? Infinity) - (b.view?.distanceM ?? Infinity));
  }, [air.data, observer, frame]);

  useEffect(() => {
    const objects: MapObject[] = [];
    if (sat && satView) objects.push({ id: `sat-${sat.noradId}`, kind: 'satellite', pos: satView.subpoint, label: satLabel(sat) });
    for (const r of airRows) {
      objects.push({
        id: `ac-${r.ac.hex}`,
        kind: 'aircraft',
        pos: r.ac.pos,
        headingDeg: r.ac.trackDeg ?? undefined,
        label: r.ac.callsign || r.ac.hex,
        emphasis: r.status.kind === 'out' ? 'normal' : r.status.kind,
      });
    }
    mapRef.current?.setObjects(objects);
  }, [sat, satView, airRows]);

  // ---- Plan link ----
  const planUrl = (over?: { date: string; minute: number }): { ok: true; url: string } | { ok: false; reason: string } => {
    const plan: Plan = { camera, landmark, date, minute, tab, lens, view: viewOverride, ...over };
    const r = encodePlan(plan);
    return r.ok ? { ok: true, url: `${location.origin}${location.pathname}${location.search}#${r.fragment}` } : r;
  };
  /** The plan link opening at time t (calendar descriptions); null when it would be too long. */
  const planLinkAt = (t: Date): string | null => {
    const n = nightOf(t);
    const r = planUrl({ date: n.date, minute: Math.min(1439, Math.max(0, n.minute)) });
    return r.ok ? r.url : null;
  };
  const calendarPlace: CalendarPlace | null = observer
    ? { name: camera ? camera.name : landmark ? `${landmark.name}（暫定）` : '地圖中心（暫定）', lat: observer.site.lat, lon: observer.site.lon }
    : null;
  const copyLink = async () => {
    const r = planUrl();
    if (!r.ok) {
      setShare({ kind: 'error', text: r.reason, localOnly: false });
      return;
    }
    const localOnly = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(r.url);
      setShare({ kind: 'copied', text: r.url, localOnly });
    } catch {
      setShare({ kind: 'manual', text: r.url, localOnly });
    }
  };
  // A link in the address bar is applied once and then removed from it, so a reload does not apply it again.
  useEffect(() => {
    const apply = () => {
      const fragment = location.hash.slice(1);
      if (!fragment) return;
      history.replaceState(null, '', location.pathname + location.search);
      const r = decodePlan(fragment, LANDMARKS);
      if (!r.ok) {
        setLinkNote({ kind: 'rejected', text: `連結中的計畫未載入：${r.reason}。目前的設定不變。` });
        return;
      }
      const p = r.plan;
      dispatchPins({ type: 'replace', pins: { camera: p.camera, landmark: p.landmark } });
      setDate(p.date);
      setMinute(p.minute);
      setTab(p.tab);
      setLens(p.lens);
      setViewOverride(p.view);
      // The pin-change effect applies the view and moves the map once the link's pins arrive.
      pendingView.current = { view: p.view, camera: p.camera?.pos ?? null, landmark: p.landmark?.pos ?? null };
      setLinkNote({ kind: 'loaded', text: '已載入連結中的計畫；按「復原」可回到原本的圖釘。' });
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);
  // The loaded-link note holds until the pins change again. Uses this render's note and history, not a pending
  // update: StrictMode's second mount would otherwise bind it to the history from before the link.
  useEffect(() => {
    const next = nextLinkNote(linkNote, pins.past);
    if (next !== linkNote) setLinkNote(next);
  }, [linkNote, pins.past]);

  // ---- Search, KML ----
  const goTo = (p: SearchPick) => mapRef.current?.flyTo(p.pos, 13);
  const setPinFromSearch = (id: PinId, p: SearchPick) => {
    placePin(id, p.pos, p.name, p.landmark);
    showPinAt(id, p.pos);
  };

  const exportKml = () => {
    const kml = buildKml({
      title: `天文攝影規劃 ${date}`,
      camera: camera && cameraSite ? { ...cameraSite, name: `拍攝點：${camera.name}` } : undefined,
      landmark: landmark && landmarkTop ? { ...landmarkTop, name: `地標：${landmark.name}` } : undefined,
      azimuthLine: azimuthLine.length ? azimuthLine : undefined,
      standSegments: standSegments.length ? standSegments : undefined,
    });
    const url = URL.createObjectURL(new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `astro-plan-${date.replaceAll('-', '')}.kml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const losText =
    los.kind === 'clear'
      ? '通暢'
      : los.kind === 'blocked'
        ? `被地形擋住（距拍攝點 ${fmtDist(los.atM)}）`
        : los.kind === 'noData'
          ? '無地形資料，無法判斷'
          : los.kind === 'tooClose'
            ? '距離過近（60 m 內）'
            : los.kind === 'loading'
              ? '檢查中…'
              : '';
  const observerLabel = observer?.label ?? '未定';

  return (
    <div className="app">
      <header>
        <h1>台灣天文攝影規劃</h1>
        <SearchBar onGo={goTo} onSetPin={setPinFromSearch} />
        <label>
          日期（當晚）{' '}
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <SourcesButton />
      </header>
      <aside>
        <PinSummary
          camera={camera}
          landmark={landmark}
          canUndo={pins.past.length > 0}
          onLocate={(id) => {
            const p = pins[id];
            if (p) mapRef.current?.flyTo(p.pos, 14);
          }}
          onRemove={(id) => dispatchPins({ type: 'remove', id })}
          onSwap={() => dispatchPins({ type: 'swap' })}
          onUndo={() => dispatchPins({ type: 'undo' })}
          onUseMyLocation={useMyLocation}
          locating={locating}
          locateMessage={locateMessage}
          onCopyLink={copyLink}
          share={currentShare(share, planUrl())}
          onCloseShare={() => setShare(null)}
          linkNote={linkNote}
          onCloseLinkNote={() => setLinkNote(null)}
        />
        <nav>
          {(Object.keys(TAB_TEXT) as Tab[]).map((t) => (
            <button key={t} className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>
              {TAB_TEXT[t]}
            </button>
          ))}
        </nav>
        <div className="panel">
          {tab === 'pins' && (
            <PinPanel
              camera={camera}
              landmark={landmark}
              onChange={(id, patch, at) => dispatchPins({ type: 'patch', id, patch, at })}
              onRemove={(id) => dispatchPins({ type: 'remove', id })}
              los={los}
              bodyAzimuthDeg={body.azimuthDeg}
              bodyAltitudeDeg={body.altitudeDeg}
              standLengthKm={standLengthKm}
              setStandLengthKm={setStandLengthKm}
              standCounts={standCounts}
              standLoading={stand.loading}
              onExportKml={exportKml}
              observerLabel={observerLabel}
            />
          )}
          {tab === 'events' && observer && (
            <EventPanel
              site={observer.site}
              observerLabel={observerLabel}
              date={date}
              onPick={pick}
              catalog={catalog}
              satId={satId}
              setSatId={setSatId}
              terrain={terrain}
              calendarPlace={calendarPlace}
              planLinkAt={planLinkAt}
            />
          )}
          {tab === 'night' && observer && <NightPanel site={observer.site} observerLabel={observerLabel} date={date} time={time} onPick={(t) => pick(t)} terrain={terrain} />}
          {tab === 'align' && (
            <AlignmentPanel
              camera={cameraSite}
              landmarkTop={landmarkTop}
              target={target}
              targetName={targetName(target)}
              tolerance={tolerance}
              setTolerance={setTolerance}
              darkOnly={darkOnly}
              setDarkOnly={setDarkOnly}
              date={date}
              losText={losText}
              losKind={los.kind}
              observerLabel={observerLabel}
              onPick={(t) => pick(t)}
              catalog={catalog}
              satId={satId}
              setSatId={setSatId}
              landmarkName={landmark?.name ?? ''}
              calendarPlace={calendarPlace}
              planLinkAt={planLinkAt}
            />
          )}
          {tab === 'air' && (
            <AirPanel
              catalog={catalog}
              sat={sat}
              satId={satId}
              setSatId={setSatId}
              satLive={satLive}
              setSatLive={setSatLive}
              satView={satView}
              satAt={live.at}
              observerLabel={observerLabel}
              airOn={airOn}
              setAirOn={setAirOn}
              airRadiusKm={airRadiusKm}
              setAirRadiusKm={setAirRadiusKm}
              frame={frame}
              frameLabel={frameLabel}
              setFrame={(f) => setFrameShape({ halfWidthDeg: f.halfWidthDeg, maxElevationDeg: f.maxElevationDeg })}
              air={air}
              rows={airRows}
            />
          )}
          {tab === 'view' && (
            <FramingPanel
              camera={cameraState}
              lens={lens}
              setLens={setLens}
              fov={fov}
              view={view}
              setView={setViewOverride}
              isDefault={viewOverride === null}
              defaultLabel={viewDefaultLabel}
              resetView={() => setViewOverride(null)}
              run={skyRun}
              selected={selectedInView}
              exposure={exposure}
            />
          )}
          {!observer && tab !== 'pins' && tab !== 'align' && tab !== 'air' && tab !== 'view' && <p className="muted">地圖載入中…</p>}
        </div>
      </aside>
      <main className={viewOn ? 'split' : undefined}>
        {viewOn && (
          <div className="view-area">
            {cameraState === 'ready' && viewSky ? (
              <FramingView
                view={view}
                lens={lens}
                skyline={skyline}
                markers={viewSky.markers}
                plane={viewSky.plane}
                track={track}
                trackLabel={targetName(target)}
                landmarks={viewLandmarks}
                selected={selectedInView}
                fineGrid={lens.focalMm * lens.crop >= 85}
                satTracks={exposure.tracks}
                onViewChange={setViewOverride}
              />
            ) : (
              <p className="view-message">{cameraState === 'none' ? '請先放拍攝點' : cameraState === 'loading' ? '拍攝點高程讀取中…' : '拍攝點沒有高程資料，請在「圖釘」分頁輸入高程'}</p>
            )}
          </div>
        )}
        <div className="map-area">
          <div ref={mapEl} className="map" />
          <div className="map-top-left">
            <div className="map-controls">
              <select value={basemap} onChange={(e) => setBasemap(e.target.value as BasemapId)} aria-label="底圖">
                <option value="emap">電子地圖（國土測繪中心）</option>
                <option value="photo">正射影像（國土測繪中心）</option>
                <option value="osm">OpenStreetMap</option>
                {!__PUBLIC_BUILD__ && <option value="rudy">魯地圖（登山地形圖）</option>}
              </select>
              <label>
                <input type="checkbox" checked={hillshade} onChange={(e) => setHillshade(e.target.checked)} /> 山體陰影
              </label>
              <label>
                <input type="checkbox" checked={terrain3d} onChange={(e) => setTerrain3d(e.target.checked)} /> 3D 地形
              </label>
              <label>
                <input type="checkbox" checked={nightLights} onChange={(e) => setNightLights(e.target.checked)} /> 光害（夜間燈光）
              </label>
              <label>
                <input type="checkbox" checked={showLandmarks} onChange={(e) => setShowLandmarks(e.target.checked)} /> 內建地標
              </label>
            </div>
            <div className="map-legend" aria-label="圖例">
              <span className="pin-chip pin-chip-camera">拍攝點</span>
              <span className="pin-chip pin-chip-landmark">地標</span>
              <span className="map-legend-builtin">▲ 內建地標（點一下可設定）</span>
              <span className="muted">點地圖任一處開啟設定視窗</span>
            </div>
            {!__PUBLIC_BUILD__ && airOn && (
              // The layer stays on the map in every tab, so its state is shown here too, not only in the tab.
              <div className="map-attribution-note">
                {air.data ? (
                  <>
                    <AircraftAttribution source={air.data.source} />・更新於 {fmtTwSec(new Date(air.data.fetchedAt))}
                    {air.error ? '・最近一次更新失敗' : ''}
                  </>
                ) : air.error?.reason === 'proxyUnavailable' ? (
                  `飛機：${air.error.message}`
                ) : air.error ? (
                  `飛機：無法取得資料（${air.error.message}）`
                ) : (
                  '飛機：正在取得資料…'
                )}
              </div>
            )}
            {nightLights && (
              <div className="night-lights-panel">
                <label>
                  透明度{' '}
                  <input type="range" min={0} max={100} value={Math.round(nightOpacity * 100)} onChange={(e) => setNightOpacity(Number(e.target.value) / 100)} />{' '}
                  {Math.round(nightOpacity * 100)}%
                </label>
                <p>
                  這是衛星看到的地面燈光亮度，用來找光源位置，不是實測的天空暗度。看起來暗的地方仍可能受附近城市光害影響，朝城市的方向尤其明顯。
                </p>
                <p className="muted">資料：NASA Black Marble 2016 年合成（GIBS），之後新增或改變的光源不會出現；解析度約 500 m，放大後會變模糊，看不出更細的位置。</p>
              </div>
            )}
          </div>
        </div>
      </main>
      {popup && createPortal(<MapPopup popup={popup} onSet={setPinFromPopup} />, popupEl)}
      <footer>
        <Timeline
          time={time}
          minute={minute}
          setMinute={setMinute}
          target={target}
          targets={targets}
          setTarget={chooseTarget}
          body={body}
          sky={sky}
          observerLabel={observerLabel}
        />
      </footer>
    </div>
  );
}
