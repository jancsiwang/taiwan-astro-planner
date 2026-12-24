// The plan in a URL fragment: readable key=value pairs, version 1. A link is external input: it is
// applied whole or not at all.
import { isValidDate } from '../core/time';
import type { Lens, ViewDir } from '../core/view/lens';
import type { Landmark } from '../data/landmarkTypes';
import { VIEW_ALT_MAX_DEG, VIEW_ALT_MIN_DEG } from './FramingView';
import type { PinState } from './PinPanel';
import { restorePin } from './pinStorage';

export const PLAN_LINK_VERSION = '1';
/** Longest fragment (after encoding, without '#') written or read. */
export const PLAN_LINK_MAX_CHARS = 2_000;

export const PLAN_TABS = ['pins', 'events', 'night', 'align', 'air', 'view'] as const;
export type PlanTab = (typeof PLAN_TABS)[number];

export interface Plan {
  camera: PinState | null;
  landmark: PinState | null;
  /** Night date, YYYY-MM-DD. */
  date: string;
  /** Timeline minute after 12:00 UTC+8. */
  minute: number;
  tab: PlanTab;
  lens: Lens;
  /** Direction set by hand in 模擬取景; null follows the default. */
  view: ViewDir | null;
}

/** Same ranges as the inputs (Timeline, FramingPanel). */
const MINUTE_MAX = 1439;
const FOCAL_MIN_MM = 8;
const FOCAL_MAX_MM = 800;
const CROP_MIN = 0.5;
const CROP_MAX = 6;

const PIN_KEYS = ['lat', 'lon', 'name', 'id', 'elev', 'struct', 'ground'] as const;
const PIN_PREFIX = { camera: 'cam', landmark: 'lm' } as const;
const KNOWN_KEYS = new Set([
  'v',
  'date',
  'min',
  'tab',
  ...PIN_KEYS.map((k) => `cam.${k}`),
  ...PIN_KEYS.map((k) => `lm.${k}`),
  'focal',
  'crop',
  'orient',
  'view.az',
  'view.alt',
]);

const round2 = (x: number) => Math.round(x * 100) / 100;

/** The number as String() writes it, but in plain decimals where that would be exponent form (|n| < 1e-6), so it reads back exactly. */
function plainDecimal(n: number): string {
  const s = String(n);
  const m = /^(-?)(\d)(?:\.(\d+))?e-(\d+)$/.exec(s);
  return m ? `${m[1]}0.${'0'.repeat(Number(m[4]) - 1)}${m[2]}${m[3] ?? ''}` : s;
}

function pinPairs(prefix: string, p: PinState | null): [string, string][] {
  if (!p) return [];
  const pairs: [string, string][] = [
    [`${prefix}.lat`, p.pos.lat.toFixed(5)],
    [`${prefix}.lon`, p.pos.lon.toFixed(5)],
    [`${prefix}.name`, p.name],
  ];
  if (p.db) pairs.push([`${prefix}.id`, p.db.id]);
  if (p.overrideM !== null) pairs.push([`${prefix}.elev`, plainDecimal(p.overrideM)]);
  pairs.push([`${prefix}.struct`, plainDecimal(p.structureM)]);
  // Written as it is, not rounded: the stored skyline is keyed by the camera's elevation.
  if (typeof p.groundM === 'number') pairs.push([`${prefix}.ground`, plainDecimal(p.groundM)]);
  return pairs;
}

/** The fragment (without '#'), or why there is none: the only failure is a plan too long for a link. */
export function encodePlan(p: Plan): { ok: true; fragment: string } | { ok: false; reason: string } {
  const pairs: [string, string][] = [
    ['v', PLAN_LINK_VERSION],
    ['date', p.date],
    ['min', String(p.minute)],
    ['tab', p.tab],
    ...pinPairs(PIN_PREFIX.camera, p.camera),
    ...pinPairs(PIN_PREFIX.landmark, p.landmark),
    ['focal', String(p.lens.focalMm)],
    ['crop', String(p.lens.crop)],
    ['orient', p.lens.orientation],
  ];
  if (p.view) {
    // Rounded first, so a direction just below 360° is written as 0, never as the out-of-range 360.00.
    const az = round2(p.view.azimuthDeg) % 360;
    pairs.push(['view.az', az.toFixed(2)], ['view.alt', round2(p.view.altitudeDeg).toFixed(2)]);
  }
  const fragment = pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  if (fragment.length > PLAN_LINK_MAX_CHARS)
    return { ok: false, reason: `計畫編成連結後超過 ${PLAN_LINK_MAX_CHARS.toLocaleString('en-US')} 字元（通常是名稱太長），無法產生連結` };
  return { ok: true, fragment };
}

type Decoded = { ok: true; plan: Plan } | { ok: false; reason: string };
class Invalid extends Error {}
const fail: (reason: string) => never = (reason) => {
  throw new Invalid(reason);
};

/** Plain decimal numbers only: no exponent, sign other than '-', spaces, Infinity or hex. */
const DECIMAL = /^-?\d+(\.\d+)?$/;

/** The plan in a fragment (without '#'), checked in full; any invalid part rejects the whole link. */
export function decodePlan(fragment: string, landmarks: readonly Landmark[]): Decoded {
  try {
    if (fragment.length > PLAN_LINK_MAX_CHARS) fail(`連結超過 ${PLAN_LINK_MAX_CHARS.toLocaleString('en-US')} 字元`);
    if (fragment === '') fail('連結中沒有計畫');
    const values = new Map<string, string>();
    for (const part of fragment.split('&')) {
      const eq = part.indexOf('=');
      if (eq < 0) fail(`無法讀取「${part.slice(0, 20)}」`);
      const key = part.slice(0, eq);
      if (!KNOWN_KEYS.has(key)) fail(`有不認得的欄位「${key.slice(0, 20)}」`);
      if (values.has(key)) fail(`欄位「${key}」重複`);
      let value = '';
      try {
        value = decodeURIComponent(part.slice(eq + 1));
      } catch {
        fail(`欄位「${key}」的編碼不正確`);
      }
      values.set(key, value);
    }
    const take = (key: string) => values.get(key) ?? fail(`缺少欄位「${key}」`);
    const bad: (key: string) => never = (key) => fail(`欄位「${key}」不合法`);
    const num = (key: string, min: number, max: number, below = false) => {
      const s = take(key);
      if (!DECIMAL.test(s)) bad(key);
      const n = Number(s);
      return n >= min && (below ? n < max : n <= max) ? n : bad(key);
    };

    if (take('v') !== PLAN_LINK_VERSION) fail(`版本不符（v=${values.get('v')!.slice(0, 10)}）`);
    const date = take('date');
    if (!isValidDate(date)) bad('date');
    const minS = take('min');
    if (!/^\d+$/.test(minS) || Number(minS) > MINUTE_MAX) bad('min');
    const tab = take('tab');
    if (!(PLAN_TABS as readonly string[]).includes(tab)) bad('tab');
    const orientation = take('orient');
    if (orientation !== 'landscape' && orientation !== 'portrait') bad('orient');
    const lens: Lens = { focalMm: num('focal', FOCAL_MIN_MM, FOCAL_MAX_MM), crop: num('crop', CROP_MIN, CROP_MAX), orientation };
    const hasAz = values.has('view.az');
    if (hasAz !== values.has('view.alt')) fail('取景方向的方位與仰角要一起出現');
    const view: ViewDir | null = hasAz ? { azimuthDeg: num('view.az', 0, 360, true), altitudeDeg: num('view.alt', VIEW_ALT_MIN_DEG, VIEW_ALT_MAX_DEG) } : null;

    const pin = (prefix: string, label: string): PinState | null => {
      if (!PIN_KEYS.some((k) => values.has(`${prefix}.${k}`))) return null;
      const lat = num(`${prefix}.lat`, -90, 90);
      const lon = num(`${prefix}.lon`, -180, 180);
      const elev = values.has(`${prefix}.elev`) ? num(`${prefix}.elev`, -Infinity, Infinity) : null;
      const ground = values.has(`${prefix}.ground`) ? num(`${prefix}.ground`, -Infinity, Infinity) : null;
      const struct = num(`${prefix}.struct`, -Infinity, Infinity);
      // The same checks as stored pins: name length, landmark id, elevation and structure limits.
      const p = restorePin({ lat, lon, name: take(`${prefix}.name`), landmarkId: values.get(`${prefix}.id`) ?? null, overrideM: elev, structureM: struct, groundM: ground }, landmarks);
      return p ?? fail(`${label}的資料不合法`);
    };
    const camera = pin(PIN_PREFIX.camera, '拍攝點');
    const landmark = pin(PIN_PREFIX.landmark, '地標');
    return { ok: true, plan: { camera, landmark, date, minute: Number(minS), tab: tab as PlanTab, lens, view } };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, reason: e.message };
    throw e;
  }
}
