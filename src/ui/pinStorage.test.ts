import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '../data/landmarks';
import { newPin, type PinState } from './PinPanel';
import { loadPins, MAX_STORED_CHARS, PIN_STORAGE_KEY, PIN_STORAGE_VERSION, pinSaver, savePins, type PinStore } from './pinStorage';
import { pinsReducer, type PinHistory } from './pins';

function memoryStore(initial?: string): PinStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(PIN_STORAGE_KEY, initial);
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const lighthouse = LANDMARKS.find((l) => l.type === 'lighthouse' && l.towerHeightM !== null)!;
const mapPoint: PinState = { ...newPin({ lat: 24.1222, lon: 121.27264 }, '地圖點選', null), groundM: 3089, overrideM: 3100 };
const lighthousePin: PinState = { ...newPin({ lat: lighthouse.lat, lon: lighthouse.lon }, lighthouse.name, lighthouse), groundM: 40 };

const goodPin = { lat: 24.1222, lon: 121.27264, name: '地圖點選', landmarkId: null, overrideM: null, structureM: 0 };
const stored = (camera: unknown, landmark: unknown = null, v: unknown = PIN_STORAGE_VERSION) => JSON.stringify({ v, camera, landmark });

describe('pin storage', () => {
  it('round-trips a map point with a manual elevation and a lighthouse with its tower height, with their terrain elevations', () => {
    const store = memoryStore();
    savePins(store, { camera: mapPoint, landmark: lighthousePin });
    const back = loadPins(store, LANDMARKS);
    expect(back.camera).toEqual(mapPoint);
    expect(back.landmark).toEqual(lighthousePin);
    expect(back.landmark?.db).toBe(lighthouse);
    expect(back.landmark?.structureM).toBe(lighthouse.towerHeightM);
  });

  it('keeps the terrain elevation exactly, so no terrain request is needed', () => {
    const store = memoryStore();
    const pin = { ...mapPoint, groundM: 2914.123456789012 };
    savePins(store, { camera: pin, landmark: null });
    expect(loadPins(store, LANDMARKS).camera?.groundM).toBe(2914.123456789012);
  });

  it('reads old data without a terrain elevation, and a stored null, as not read yet', () => {
    expect(loadPins(memoryStore(stored(goodPin)), LANDMARKS).camera?.groundM).toBeUndefined();
    expect(loadPins(memoryStore(stored({ ...goodPin, groundM: null })), LANDMARKS).camera?.groundM).toBeUndefined();
  });

  it('writes null for a terrain elevation not read yet or without data', () => {
    for (const groundM of [undefined, null]) {
      const store = memoryStore();
      savePins(store, { camera: { ...mapPoint, groundM }, landmark: null });
      expect(JSON.parse(store.data.get(PIN_STORAGE_KEY)!).camera.groundM).toBeNull();
      expect(loadPins(store, LANDMARKS).camera?.groundM).toBeUndefined();
    }
  });

  it('drops a pin whose terrain elevation is out of the manual-elevation range or not a number', () => {
    for (const groundM of [9001, -501, '2914', true, {}]) expect(loadPins(memoryStore(stored({ ...goodPin, groundM })), LANDMARKS).camera).toBeNull();
    expect(loadPins(memoryStore(stored({ ...goodPin, groundM: 9000 })), LANDMARKS).camera?.groundM).toBe(9000);
    expect(loadPins(memoryStore(stored({ ...goodPin, groundM: -500 })), LANDMARKS).camera?.groundM).toBe(-500);
  });

  it('starts with no pins when nothing is stored', () => {
    expect(loadPins(memoryStore(), LANDMARKS)).toEqual({ camera: null, landmark: null });
    expect(loadPins(null, LANDMARKS)).toEqual({ camera: null, landmark: null });
  });

  it('clears the stored entry when both pins are removed, and keeps the other pin when one is', () => {
    const store = memoryStore();
    savePins(store, { camera: mapPoint, landmark: lighthousePin });
    savePins(store, { camera: null, landmark: lighthousePin });
    expect(loadPins(store, LANDMARKS)).toEqual({ camera: null, landmark: lighthousePin });
    savePins(store, { camera: null, landmark: null });
    expect(store.data.has(PIN_STORAGE_KEY)).toBe(false);
  });

  it('stores what undo restored', () => {
    const store = memoryStore();
    let s: PinHistory<PinState> = { camera: null, landmark: null, past: [] };
    s = pinsReducer(s, { type: 'set', id: 'camera', pin: mapPoint });
    s = pinsReducer(s, { type: 'remove', id: 'camera' });
    savePins(store, s);
    expect(loadPins(store, LANDMARKS).camera).toBeNull();
    s = pinsReducer(s, { type: 'undo' });
    savePins(store, s);
    expect(loadPins(store, LANDMARKS).camera).toEqual(mapPoint);
  });

  it.each([
    ['text that is not JSON', '{"v":1,"camera":'],
    ['JSON that is not an object', '[1,2]'],
    ['null', 'null'],
    ['another version', stored(goodPin, null, 2)],
    ['no version', JSON.stringify({ camera: goodPin, landmark: null })],
    ['more than the length limit', stored({ ...goodPin, name: 'x'.repeat(MAX_STORED_CHARS) })],
  ])('drops everything for %s', (_label, raw) => {
    expect(loadPins(memoryStore(raw), LANDMARKS)).toEqual({ camera: null, landmark: null });
  });

  it.each([
    ['latitude above 90', { ...goodPin, lat: 90.5 }],
    ['longitude below -180', { ...goodPin, lon: -181 }],
    ['latitude as text', { ...goodPin, lat: '24.1' }],
    ['latitude missing', { ...goodPin, lat: undefined }],
    ['empty name', { ...goodPin, name: '' }],
    ['name not text', { ...goodPin, name: 5 }],
    ['name over 200 characters', { ...goodPin, name: 'x'.repeat(201) }],
    ['unknown built-in landmark', { ...goodPin, landmarkId: 'no-such-landmark' }],
    ['landmark id not text', { ...goodPin, landmarkId: 7 }],
    ['manual elevation as text', { ...goodPin, overrideM: '3100' }],
    ['manual elevation above 9,000 m', { ...goodPin, overrideM: 9001 }],
    ['negative structure height', { ...goodPin, structureM: -1 }],
    ['structure height above 1,000 m', { ...goodPin, structureM: 1001 }],
    ['a pin that is not an object', 'camera'],
  ])('drops only the pin with %s and keeps the other', (_label, bad) => {
    const back = loadPins(memoryStore(stored(bad, goodPin)), LANDMARKS);
    expect(back.camera).toBeNull();
    expect(back.landmark?.pos).toEqual({ lat: goodPin.lat, lon: goodPin.lon });
  });

  it('drops a pin whose number overflows to infinity in the stored text', () => {
    const raw = `{"v":1,"camera":{"lat":1e999,"lon":121,"name":"a","landmarkId":null,"overrideM":null,"structureM":0},"landmark":null}`;
    expect(loadPins(memoryStore(raw), LANDMARKS).camera).toBeNull();
  });

  it('treats a storage that throws as empty and never throws itself', () => {
    const broken: PinStore = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadPins(broken, LANDMARKS)).toEqual({ camera: null, landmark: null });
    expect(() => savePins(broken, { camera: mapPoint, landmark: null })).not.toThrow();
    expect(() => savePins(broken, { camera: null, landmark: null })).not.toThrow();
  });
});

describe('pinSaver', () => {
  const v2 = JSON.stringify({ v: 2, pins: [{ kind: 'camera', lat: 24.1222, lon: 121.27264 }] });

  it('leaves an entry of another version alone while the pins stay as they were loaded', () => {
    const store = memoryStore(v2);
    const pins = loadPins(store, LANDMARKS);
    const save = pinSaver(store, pins);
    save({ camera: pins.camera, landmark: pins.landmark });
    save({ camera: pins.camera, landmark: pins.landmark });
    expect(store.data.get(PIN_STORAGE_KEY)).toBe(v2);
  });

  it('overwrites it once a pin is placed, and clears the entry when undo takes the pin away again', () => {
    const store = memoryStore(v2);
    const save = pinSaver(store, loadPins(store, LANDMARKS));
    save({ camera: mapPoint, landmark: null });
    expect(JSON.parse(store.data.get(PIN_STORAGE_KEY)!).v).toBe(PIN_STORAGE_VERSION);
    save({ camera: null, landmark: null });
    expect(store.data.has(PIN_STORAGE_KEY)).toBe(false);
  });

  it('saves every change to restored pins, such as the terrain elevation read for them', () => {
    const store = memoryStore();
    savePins(store, { camera: mapPoint, landmark: null });
    const pins = loadPins(store, LANDMARKS);
    const save = pinSaver(store, pins);
    store.data.clear();
    save({ camera: { ...pins.camera!, groundM: 3089 }, landmark: null });
    expect(loadPins(store, LANDMARKS).camera).toEqual(pins.camera);
  });
});
