// The only module that imports maplibre-gl. Everything else talks to PlannerMap.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { FeatureCollection } from 'geojson'; // types ship with maplibre-gl (@types/geojson)
import type { LatLon } from '../core/types';
import { TERRAIN_MAX_ZOOM, TERRAIN_TILE_URL } from '../core/terrain/terrarium';
import { declutter } from './declutter';
import { pressAction, wrapLon, type PressKind, type PressTarget } from './mapInput';
import type { BasemapId, LineStyle, MapLandmark, MapLine, MapObject, PinId, PlannerMap } from './types';

maplibregl.setWorkerUrl(workerUrl);

const NLSC_ATTRIBUTION = '© 內政部國土測繪中心';
const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
const TERRAIN_ATTRIBUTION = 'SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey';
// NASA GIBS annual night-lights composite. Native tiles stop at zoom 8 (~560 m/px in Taiwan);
// MapLibre over-zooms them above that. Note the {y}/{x} order of the WMTS REST URL.
const NIGHT_LIGHTS_TILES =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png';
const NIGHT_LIGHTS_MAX_ZOOM = 8;
// Acknowledgement text required by the GIBS documentation, verbatim.
const GIBS_ATTRIBUTION =
  "NASA Black Marble 2016 (VIIRS, Suomi NPP). We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).";
const nlscTiles = (layer: string) => `https://wmts.nlsc.gov.tw/wmts/${layer}/default/GoogleMapsCompatible/{z}/{y}/{x}`;

/** Credit required while 魯地圖 is on. */
const RUDY_ATTRIBUTION = '魯地圖 © Rudy Chung 與 <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap 貢獻者</a>';
/**
 * 魯地圖 tiles (third-party server, no published use policy; personal, light use only: no prefetch or batch
 * download, imagery unmodified). Measured 20261210: 256 px PNG, CORS *, cached 7 days; z5 and z6 come back
 * black with stray labels, z7 to z19 have map content; outside Taiwan only land and sea are drawn.
 */
const RUDY_TILES = 'https://tile.happyman.idv.tw/map/moi_osm/{z}/{x}/{y}.png';
const RUDY_MIN_ZOOM = 7;
/**
 * Map zoom below which the 魯地圖 layer is off, so its source is unused and requests nothing. Raster tiles are
 * requested at round(map zoom + 1), so without this z7 tiles would be fetched (and hidden) from map zoom 5.5.
 */
const RUDY_LAYER_MIN_ZOOM = RUDY_MIN_ZOOM - 1;

const BASEMAPS: Partial<Record<BasemapId, maplibregl.RasterSourceSpecification>> = {
  emap: { type: 'raster', tiles: [nlscTiles('EMAP5')], tileSize: 256, maxzoom: 19, attribution: NLSC_ATTRIBUTION },
  photo: { type: 'raster', tiles: [nlscTiles('PHOTO2')], tileSize: 256, maxzoom: 19, attribution: NLSC_ATTRIBUTION },
  osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: OSM_ATTRIBUTION },
  ...(!__PUBLIC_BUILD__ && {
    rudy: { type: 'raster', tiles: [RUDY_TILES], tileSize: 256, minzoom: RUDY_MIN_ZOOM, maxzoom: 19, attribution: RUDY_ATTRIBUTION },
  }),
};

const demSource = (): maplibregl.RasterDEMSourceSpecification => ({
  type: 'raster-dem',
  tiles: [TERRAIN_TILE_URL],
  tileSize: 256,
  maxzoom: TERRAIN_MAX_ZOOM,
  encoding: 'terrarium',
  attribution: TERRAIN_ATTRIBUTION,
});

// High-contrast colours that read on both the green electronic map and the dark orthophoto.
const LINE_PAINT: Record<LineStyle, maplibregl.LineLayerSpecification['paint']> = {
  azimuth: { 'line-color': '#ffd600', 'line-width': 3 },
  azimuthBelowHorizon: { 'line-color': '#ffd600', 'line-width': 3, 'line-opacity': 0.6, 'line-dasharray': [3, 3] },
  'stand-visible': { 'line-color': '#2962ff', 'line-width': 4 },
  'stand-match': { 'line-color': '#ff00e5', 'line-width': 8 },
  'stand-blocked': { 'line-color': '#424242', 'line-width': 3, 'line-dasharray': [2, 2] },
  'stand-noData': { 'line-color': '#d50000', 'line-width': 3, 'line-dasharray': [1, 2] },
  'satellite-track': { 'line-color': '#00e5ff', 'line-width': 2, 'line-opacity': 0.8 },
  'view-edge': { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [4, 2] },
};

// Icons point north; aircraft icons are rotated by heading. Constant markup only.
const OBJECT_ICON: Record<MapObject['kind'], string> = {
  aircraft: '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M10 1 L16 18 L10 14 L4 18 Z"/></svg>',
  satellite: '<svg viewBox="0 0 20 20" width="20" height="20"><circle cx="10" cy="10" r="4"/><circle cx="10" cy="10" r="8" fill="none" stroke-width="1.5"/></svg>',
};

const PIN_TITLE: Record<PinId, string> = { camera: '拍攝點', landmark: '地標' };
// Camera body and mountain glyphs; colours come from CSS (.map-pin-camera / .map-pin-landmark). Constant markup only.
const PIN_ICON: Record<PinId, string> = {
  camera:
    '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M5.5 3 L6.5 1.8 H9.5 L10.5 3 H14 V13 H2 V3 Z" fill="currentColor"/><circle cx="8" cy="8" r="2.6" fill="none" stroke="#fff" stroke-width="1.4"/></svg>',
  landmark: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M1 14 L6 5 L8.5 9 L10.5 6.5 L15 14 Z" fill="currentColor"/></svg>',
};
const LANDMARK_ICON: Record<MapLandmark['kind'], string> = {
  peak: '<svg viewBox="0 0 12 12" width="11" height="11"><path d="M6 1.5 L11 10.5 H1 Z"/></svg>',
  lighthouse: '<svg viewBox="0 0 12 12" width="11" height="11"><path d="M4.5 3 H7.5 L8.5 11 H3.5 Z M5 1 H7 V2.5 H5 Z"/></svg>',
  spot: '<svg viewBox="0 0 12 12" width="11" height="11"><circle cx="6" cy="6" r="4"/></svg>',
};
const LANDMARK_KIND_TEXT: Record<MapLandmark['kind'], string> = { peak: '山峰', lighthouse: '燈塔', spot: '地點' };
/** Fit-to-points padding, px, and the closest zoom it may choose. */
const FIT_PADDING_PX = 80;
const FIT_MAX_ZOOM = 14;
/** Zoom used when there is a single point to show. */
const SINGLE_POINT_ZOOM = 13;

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
/** Pitch used when 3D terrain is switched on, in degrees. */
const TERRAIN_PITCH_DEG = 60;

export function createPlannerMap(container: HTMLElement): PlannerMap {
  const map = new maplibregl.Map({
    container,
    center: [121.0, 23.7],
    zoom: 7,
    maxPitch: 85,
    // Computations always use the terrain tiles, so their credit is shown even with hillshade/3D off.
    attributionControl: { customAttribution: ['<a href="https://maplibre.org/" target="_blank">MapLibre</a>', TERRAIN_ATTRIBUTION] },
    style: {
      version: 8,
      sources: {
        ...Object.fromEntries(Object.entries(BASEMAPS).map(([id, s]) => [`base-${id}`, s])),
        'dem-hillshade': demSource(),
        'dem-terrain': demSource(),
        'night-lights': {
          type: 'raster',
          tiles: [NIGHT_LIGHTS_TILES],
          tileSize: 256,
          maxzoom: NIGHT_LIGHTS_MAX_ZOOM,
          attribution: GIBS_ATTRIBUTION,
        },
        lines: { type: 'geojson', data: EMPTY },
      },
      layers: [
        ...(Object.keys(BASEMAPS) as BasemapId[]).map(
          (id): maplibregl.LayerSpecification => ({
            id: `base-${id}`,
            type: 'raster',
            source: `base-${id}`,
            ...(id === 'rudy' && { minzoom: RUDY_LAYER_MIN_ZOOM }),
            layout: { visibility: id === 'emap' ? 'visible' : 'none' },
          }),
        ),
        // Below the 魯地圖 layer's minimum zoom the 電子地圖 shows instead, so the map is not blank when zoomed out.
        ...(__PUBLIC_BUILD__
          ? []
          : [{ id: 'base-rudy-low', type: 'raster', source: 'base-emap', maxzoom: RUDY_LAYER_MIN_ZOOM, layout: { visibility: 'none' } } satisfies maplibregl.LayerSpecification]),
        {
          id: 'hillshade',
          type: 'hillshade',
          source: 'dem-hillshade',
          layout: { visibility: 'none' },
          paint: { 'hillshade-exaggeration': 0.5 },
        },
        {
          id: 'night-lights',
          type: 'raster',
          source: 'night-lights',
          layout: { visibility: 'none' },
          paint: { 'raster-opacity': 0.7 },
        },
        ...(Object.keys(LINE_PAINT) as LineStyle[]).map(
          (style): maplibregl.LayerSpecification => ({
            id: `line-${style}`,
            type: 'line',
            source: 'lines',
            filter: ['==', ['get', 'style'], style],
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: LINE_PAINT[style],
          }),
        ),
      ],
    },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

  // Style calls made before the style finishes loading are queued until 'load'.
  let loaded = false;
  const pending: (() => void)[] = [];
  map.once('load', () => {
    loaded = true;
    pending.splice(0).forEach((f) => f());
  });
  const whenLoaded = (f: () => void) => (loaded ? f() : pending.push(f));

  const markers: Partial<Record<PinId, maplibregl.Marker>> = {};
  const objects = new Map<string, { marker: maplibregl.Marker; el: HTMLElement; icon: HTMLElement; label: HTMLElement }>();
  const dragListeners = new Set<(id: PinId, pos: LatLon) => void>();
  const landmarkListeners = new Set<(id: string) => void>();

  // ---- Popup (one at a time) ----
  let popup: maplibregl.Popup | null = null;
  const closePopup = () => popup?.remove();
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && popup) closePopup();
  };
  window.addEventListener('keydown', onKey);

  // ---- Built-in landmarks: HTML markers, decluttered after every move ----
  let landmarkMarkers: { item: MapLandmark; marker: maplibregl.Marker; el: HTMLElement }[] = [];
  const LANDMARK_ICON_PX = 12;
  const declutterLandmarks = () => {
    // Sizes are read here, all before any write, because a marker has no layout yet when it is created.
    const boxes = landmarkMarkers.map((m) => {
      const p = map.project([m.item.pos.lon, m.item.pos.lat]);
      const w = m.el.offsetWidth;
      const h = m.el.offsetHeight;
      // Anchor 'left' with offset -LANDMARK_ICON_PX / 2: the icon centre sits on the point, the row is centred on it.
      return { id: m.item.id, x: p.x - LANDMARK_ICON_PX / 2, y: p.y - h / 2, w, h };
    });
    const keep = declutter(boxes);
    for (const m of landmarkMarkers) m.el.style.visibility = keep.has(m.item.id) ? 'visible' : 'hidden';
  };
  map.on('moveend', declutterLandmarks);

  /** What a press landed on, from the element under it. */
  const pressTarget = (el: Element | null): PressTarget => {
    if (!el?.closest?.('.maplibregl-marker, .maplibregl-popup')) return { kind: 'map' };
    if (el.closest('.map-pin')) return { kind: 'pin' };
    const lm = landmarkMarkers.find((m) => m.el.contains(el));
    return lm ? { kind: 'landmark', id: lm.item.id } : { kind: 'other' };
  };

  return {
    setBasemap(id) {
      whenLoaded(() => {
        for (const b of Object.keys(BASEMAPS)) map.setLayoutProperty(`base-${b}`, 'visibility', b === id ? 'visible' : 'none');
        if (!__PUBLIC_BUILD__) map.setLayoutProperty('base-rudy-low', 'visibility', id === 'rudy' ? 'visible' : 'none');
      });
    },
    setHillshade(on) {
      whenLoaded(() => map.setLayoutProperty('hillshade', 'visibility', on ? 'visible' : 'none'));
    },
    setNightLights({ visible, opacity }) {
      whenLoaded(() => {
        map.setLayoutProperty('night-lights', 'visibility', visible ? 'visible' : 'none');
        map.setPaintProperty('night-lights', 'raster-opacity', Math.min(1, Math.max(0, opacity)));
      });
    },
    setTerrain3d(on) {
      whenLoaded(() => {
        map.setTerrain(on ? { source: 'dem-terrain', exaggeration: 1 } : null);
        // Tilt only when needed: an ease stops any camera move in progress, such as the fit to restored pins at start-up.
        const pitch = on ? TERRAIN_PITCH_DEG : 0;
        if (map.getPitch() !== pitch) map.easeTo({ pitch });
      });
    },
    setPin(id, pos) {
      const existing = markers[id];
      if (!pos) {
        existing?.remove();
        delete markers[id];
        return;
      }
      if (existing) {
        existing.setLngLat([pos.lon, pos.lat]);
        return;
      }
      const el = document.createElement('div');
      el.className = `map-pin map-pin-${id}`;
      const badge = document.createElement('div');
      badge.className = 'map-pin-badge';
      badge.innerHTML = PIN_ICON[id];
      badge.append(PIN_TITLE[id]);
      const tip = document.createElement('div');
      tip.className = 'map-pin-tip';
      el.append(badge, tip);
      const m = new maplibregl.Marker({ element: el, anchor: 'bottom', draggable: true }).setLngLat([pos.lon, pos.lat]).addTo(map);
      el.title = `${PIN_TITLE[id]}（可拖曳）`;
      m.on('dragend', () => {
        const p = m.getLngLat();
        // On a repeated world copy MapLibre reports, for example, -239° for Taiwan.
        dragListeners.forEach((cb) => cb(id, { lat: p.lat, lon: wrapLon(p.lng) }));
      });
      markers[id] = m;
    },
    setLines(lines: MapLine[]) {
      const data: FeatureCollection = {
        type: 'FeatureCollection',
        features: lines.map((l) => ({
          type: 'Feature',
          properties: { id: l.id, style: l.style },
          geometry: { type: 'LineString', coordinates: l.coords.map((c) => [c.lon, c.lat]) },
        })),
      };
      whenLoaded(() => (map.getSource('lines') as maplibregl.GeoJSONSource).setData(data));
    },
    setObjects(list) {
      const seen = new Set<string>();
      for (const o of list) {
        seen.add(o.id);
        let entry = objects.get(o.id);
        if (!entry) {
          const el = document.createElement('div');
          el.className = `map-object map-object-${o.kind}`;
          const icon = document.createElement('div');
          icon.className = 'map-object-icon';
          icon.innerHTML = OBJECT_ICON[o.kind];
          const label = document.createElement('div');
          label.className = 'map-object-label';
          el.append(icon, label);
          entry = { marker: new maplibregl.Marker({ element: el }).setLngLat([o.pos.lon, o.pos.lat]).addTo(map), el, icon, label };
          objects.set(o.id, entry);
        }
        entry.marker.setLngLat([o.pos.lon, o.pos.lat]);
        entry.icon.style.transform = o.headingDeg === undefined ? '' : `rotate(${o.headingDeg}deg)`;
        entry.label.textContent = o.label ?? '';
        entry.el.dataset.emphasis = o.emphasis ?? 'normal';
      }
      for (const [id, e] of objects) {
        if (seen.has(id)) continue;
        e.marker.remove();
        objects.delete(id);
      }
    },
    flyTo(pos, zoom) {
      map.flyTo({ center: [pos.lon, pos.lat], zoom: zoom ?? Math.max(map.getZoom(), 12) });
    },
    fitPoints(points) {
      if (points.length === 0) return;
      if (points.length === 1) {
        map.flyTo({ center: [points[0].lon, points[0].lat], zoom: SINGLE_POINT_ZOOM });
        return;
      }
      const b = new maplibregl.LngLatBounds();
      for (const p of points) b.extend([p.lon, p.lat]);
      map.fitBounds(b, { padding: FIT_PADDING_PX, maxZoom: FIT_MAX_ZOOM });
    },
    openPopup(pos, content, onClose) {
      closePopup();
      const p = new maplibregl.Popup({ closeOnClick: false, closeButton: true, maxWidth: '300px', className: 'planner-popup' })
        .setLngLat([pos.lon, pos.lat])
        .setDOMContent(content)
        .addTo(map);
      p.on('close', () => {
        if (popup === p) popup = null;
        onClose();
      });
      popup = p;
    },
    closePopup,
    setLandmarks(items) {
      for (const m of landmarkMarkers) m.marker.remove();
      landmarkMarkers = items.map((item) => {
        const el = document.createElement('div');
        el.className = `map-landmark map-landmark-${item.kind}`;
        el.title = `${item.name}（${LANDMARK_KIND_TEXT[item.kind]}）`;
        const icon = document.createElement('span');
        icon.className = 'map-landmark-icon';
        icon.innerHTML = LANDMARK_ICON[item.kind];
        const label = document.createElement('span');
        label.className = 'map-landmark-label';
        label.textContent = item.name;
        el.append(icon, label);
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          landmarkListeners.forEach((cb) => cb(item.id));
        });
        const marker = new maplibregl.Marker({ element: el, anchor: 'left', offset: [-LANDMARK_ICON_PX / 2, 0] }).setLngLat([item.pos.lon, item.pos.lat]).addTo(map);
        return { item, marker, el };
      });
      declutterLandmarks();
    },
    onLandmarkClick(cb) {
      landmarkListeners.add(cb);
      return () => landmarkListeners.delete(cb);
    },
    getCenter() {
      const c = map.getCenter();
      return { lat: c.lat, lon: c.lng };
    },
    onClick(cb) {
      const h = (e: maplibregl.MapMouseEvent) => {
        const oe = e.originalEvent;
        // MapLibre makes the touch long-press contextmenu itself and never dispatches it, so it has no target:
        // the element under the finger tells whether it was on a pin or a landmark.
        const longPress = e.type === 'contextmenu' && oe.target === null;
        const el = (longPress ? document.elementFromPoint(oe.clientX, oe.clientY) : oe.target) as Element | null;
        const on = pressTarget(el);
        if (e.type === 'contextmenu' && on.kind === 'map') oe.preventDefault();
        const press: PressKind = e.type === 'click' ? 'click' : longPress ? 'longPress' : 'rightClick';
        const a = pressAction(press, on, popup !== null);
        if (a.kind === 'close') closePopup();
        else if (a.kind === 'landmark') landmarkListeners.forEach((l) => l(a.id));
        else if (a.kind === 'point') {
          const lat = e.lngLat.lat;
          const lon = wrapLon(e.lngLat.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90) return;
          cb({ lat, lon });
        }
      };
      // Right-click on a mouse and long-press on most touch browsers arrive as contextmenu.
      map.on('click', h);
      map.on('contextmenu', h);
      return () => {
        map.off('click', h);
        map.off('contextmenu', h);
      };
    },
    onPinDragEnd(cb) {
      dragListeners.add(cb);
      return () => dragListeners.delete(cb);
    },
    onMoveEnd(cb) {
      const h = () => {
        const c = map.getCenter();
        cb({ lat: c.lat, lon: c.lng });
      };
      map.on('moveend', h);
      return () => map.off('moveend', h);
    },
    destroy() {
      window.removeEventListener('keydown', onKey);
      map.remove();
    },
  };
}
