import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '../data/landmarks';
import { decodePlan, encodePlan, PLAN_LINK_MAX_CHARS, type Plan } from './planLink';
import { newPin, pinSite, type PinState } from './PinPanel';
import { skylineStorageKey } from '../core/view/skylineStore';

const lighthouse = LANDMARKS.find((l) => l.id === 'eluanbi-lighthouse')!;
const camera: PinState = { ...newPin({ lat: 24.1215, lon: 121.2737 }, '昆陽 & 停車場=#%,;', null), overrideM: 3100 };
const landmark: PinState = { ...newPin({ lat: 21.90201, lon: 120.85242 }, lighthouse.name, lighthouse), structureM: 21.4 };
const plan: Plan = {
  camera,
  landmark,
  date: '2026-12-11',
  minute: 600,
  tab: 'night',
  lens: { focalMm: 24, crop: 1.5, orientation: 'portrait' },
  view: { azimuthDeg: 123.45, altitudeDeg: 5.67 },
};
const bare: Plan = { ...plan, camera: null, landmark: null, view: null, tab: 'pins' };

const encode = (p: Plan) => {
  const r = encodePlan(p);
  if (!r.ok) throw new Error(r.reason);
  return r.fragment;
};
const decode = (f: string) => decodePlan(f, LANDMARKS);
/** The encoded fragment with one key's value replaced, or the key removed when value is null. */
const withKey = (f: string, key: string, value: string | null) => {
  const parts = f.split('&').filter((p) => !p.startsWith(`${key}=`));
  return value === null ? parts.join('&') : [...parts, `${key}=${value}`].join('&');
};

describe('encodePlan / decodePlan', () => {
  it('round-trips both pins, the date, minute, tab, lens and view', () => {
    const r = decode(encode(plan));
    expect(r).toEqual({ ok: true, plan });
  });

  it('round-trips every tab, and a plan without pins or view', () => {
    for (const tab of ['pins', 'events', 'night', 'align', 'air', 'view'] as const) {
      expect(decode(encode({ ...bare, tab }))).toEqual({ ok: true, plan: { ...bare, tab } });
    }
  });

  it('writes readable keys in a fixed order, coordinates to 5 decimals', () => {
    const f = encode(plan);
    expect(f.startsWith('v=1&date=2026-12-11&min=600&tab=night&cam.lat=24.12150&cam.lon=121.27370&cam.name=')).toBe(true);
    expect(f).toContain('&cam.elev=3100&cam.struct=0&lm.lat=21.90201&lm.lon=120.85242&');
    expect(f).toContain('&lm.id=eluanbi-lighthouse&lm.struct=21.4&focal=24&crop=1.5&orient=portrait&view.az=123.45&view.alt=5.67');
    expect(f).not.toContain('lm.elev');
  });

  it('round-trips the terrain elevation exactly, also values String() writes in exponent form', () => {
    const p: Plan = { ...plan, camera: { ...camera, groundM: 3057.123456789, overrideM: 1e-7 }, landmark: { ...landmark, groundM: -1.5e-7, structureM: 2e-7 } };
    const f = encode(p);
    expect(f).toContain('cam.ground=3057.123456789');
    expect(f).toContain('cam.elev=0.0000001');
    expect(f).toContain('lm.ground=-0.00000015');
    expect(f).toContain('lm.struct=0.0000002');
    expect(decode(f)).toEqual({ ok: true, plan: p });
  });

  it('gives a map-clicked camera the same stored-skyline key after a round trip', () => {
    const clicked: PinState = { ...newPin({ lat: 24.121534567891, lon: 121.273712345678 }, '地圖點選', null), groundM: 2913.5465126167983 };
    const r = decode(encode({ ...plan, camera: clicked }));
    if (!r.ok || !r.plan.camera) throw new Error('not decoded');
    const key = (p: PinState) => {
      const s = pinSite(p, false)!;
      return skylineStorageKey(s.lat, s.lon, s.elevationM);
    };
    expect(key(r.plan.camera)).toBe(key(clicked));
  });

  it('leaves the terrain elevation out when it is not known, so it is read again', () => {
    for (const groundM of [undefined, null]) {
      const f = encode({ ...plan, camera: { ...camera, groundM } });
      expect(f).not.toContain('cam.ground');
      const r = decode(f);
      expect(r.ok && r.plan.camera?.groundM).toBeUndefined();
    }
  });

  it('rounds the view to 2 decimals and keeps the azimuth below 360', () => {
    const r = decode(encode({ ...plan, view: { azimuthDeg: 359.996, altitudeDeg: 5.678 } }));
    expect(r.ok && r.plan.view).toEqual({ azimuthDeg: 0, altitudeDeg: 5.68 });
  });

  it('gives no link when the plan does not fit in 2,000 characters', () => {
    const r = encodePlan({ ...plan, camera: { ...camera, name: '名'.repeat(200) }, landmark: { ...landmark, name: '名'.repeat(200) } });
    expect(r.ok).toBe(false);
  });
});

describe('decodePlan rejects the whole link', () => {
  const good = encode(plan);
  const cases: [string, string][] = [
    ['an empty fragment', ''],
    ['another version', withKey(good, 'v', '2')],
    ['more than 2,000 characters', `${good}&${'x'.repeat(PLAN_LINK_MAX_CHARS)}`],
    ['an unknown key', `${good}&utm=1`],
    ['a repeated key', `${good}&min=601`],
    ['a part without =', `${good}&min`],
    ['a missing date', withKey(good, 'date', null)],
    ['a date that does not exist', withKey(good, 'date', '2026-02-30')],
    ['a minute of 1440', withKey(good, 'min', '1440')],
    ['a fractional minute', withKey(good, 'min', '1.5')],
    ['an unknown tab', withKey(good, 'tab', 'foo')],
    ['a focal length below 8 mm', withKey(good, 'focal', '7')],
    ['a crop factor above 6', withKey(good, 'crop', '6.1')],
    ['an unknown orientation', withKey(good, 'orient', 'square')],
    ['a view azimuth without altitude', withKey(good, 'view.alt', null)],
    ['a view azimuth of 360', withKey(good, 'view.az', '360')],
    ['a view altitude above 80', withKey(good, 'view.alt', '81')],
    ['a latitude above 90', withKey(good, 'cam.lat', '91')],
    ['a number in exponent form', withKey(good, 'cam.lat', '1e1')],
    ['a number with spaces', withKey(good, 'focal', '%2024')],
    ['a missing longitude', withKey(good, 'cam.lon', null)],
    ['an empty name', withKey(good, 'cam.name', '')],
    ['a name over 200 characters', withKey(good, 'lm.name', 'a'.repeat(201))],
    ['an unknown landmark id', withKey(good, 'lm.id', 'nowhere')],
    ['a manual elevation above 9,000 m', withKey(good, 'cam.elev', '9001')],
    ['a terrain elevation above 9,000 m', withKey(good, 'cam.ground', '9001')],
    ['a terrain elevation below -500 m', withKey(good, 'lm.ground', '-501')],
    ['a terrain elevation in exponent form', withKey(good, 'cam.ground', '1e-7')],
    ['an empty terrain elevation', withKey(good, 'cam.ground', '')],
    ['a negative structure height', withKey(good, 'lm.struct', '-1')],
    ['a missing structure height', withKey(good, 'cam.struct', null)],
    ['broken percent-encoding', withKey(good, 'cam.name', '%E0')],
  ];
  it.each(cases)('for %s', (_, fragment) => {
    const r = decode(fragment);
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.reason).not.toBe('');
  });
});
