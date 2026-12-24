import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '../data/landmarks';
import { fieldStep, fieldText, newPin, pinSite, typedOverride, typedStructure, type FieldDraft } from './PinPanel';
import { loadPins, savePins, type PinStore } from './pinStorage';
import { pinsReducer } from './pins';

const eluanbi = LANDMARKS.find((l) => l.id === 'eluanbi-lighthouse')!;
const pos = { lat: eluanbi.lat, lon: eluanbi.lon };

describe('newPin', () => {
  it('keeps a lighthouse tower height when placed as the camera, so a swap gives the landmark its full height', () => {
    const cam = newPin(pos, eluanbi.name, eluanbi);
    expect(cam.structureM).toBe(21.4);
    // As the camera the tower is not added; after a swap the landmark top is the light height (56.4 m).
    expect(pinSite(cam, false)!.elevationM).toBeCloseTo(35, 6);
    const swapped = pinsReducer({ camera: cam, landmark: null, past: [] }, { type: 'swap' });
    expect(pinSite(swapped.landmark!, true)!.elevationM).toBeCloseTo(56.4, 6);
  });

  it('starts a plain map point with no structure and terrain elevation still loading', () => {
    const p = newPin({ lat: 24, lon: 121 }, '地圖點選', null);
    expect(p).toEqual({ pos: { lat: 24, lon: 121 }, name: '地圖點選', groundM: undefined, overrideM: null, db: null, structureM: 0 });
  });
});

describe('typed elevations', () => {
  it('accepts a manual elevation from -500 to 9,000 m, clears it when empty, and ignores anything else', () => {
    expect(typedOverride('3100')).toBe(3100);
    expect(typedOverride('-500')).toBe(-500);
    expect(typedOverride('9000')).toBe(9000);
    expect(typedOverride('')).toBeNull();
    expect(typedOverride('31000')).toBeUndefined();
    expect(typedOverride('-501')).toBeUndefined();
  });

  it('accepts a structure height from 0 to 1,000 m, empty as 0, and nothing outside that range', () => {
    expect(typedStructure('21.4')).toBe(21.4);
    expect(typedStructure('')).toBe(0);
    expect(typedStructure('0')).toBe(0);
    expect(typedStructure('1000')).toBe(1000);
    expect(typedStructure('1001')).toBeUndefined();
    expect(typedStructure('-3')).toBeUndefined();
  });

  it('keeps a pin whose typed values are at the limits across a reload', () => {
    const data = new Map<string, string>();
    const store: PinStore = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
    const lm = { ...newPin({ lat: 24, lon: 121 }, '塔', null), overrideM: typedOverride('9000')!, structureM: typedStructure('1000')! };
    savePins(store, { camera: null, landmark: lm });
    expect(loadPins(store, LANDMARKS).landmark).toEqual(lm);
  });
});

describe('number field: Enter or leaving the field applies what was typed', () => {
  const PIN_A = '24.1215,121.2737';
  const PIN_B = '24.086458,121.323263';
  /** Types `text` key by key into a field whose applied value is `value`; returns the draft and every value applied on the way. */
  const typeKeys = (text: string, value: number | null, pin = PIN_A) => {
    let draft: FieldDraft | null = null;
    const applied: (number | null)[] = [];
    for (let i = 1; i <= text.length; i++) {
      const r = fieldStep(draft, { type: 'type', text: text.slice(0, i) }, { value, pin }, typedOverride);
      if (r.apply !== undefined) applied.push(r.apply);
      draft = r.draft;
      expect(fieldText(draft, value, pin)).toBe(text.slice(0, i));
    }
    return { draft, applied };
  };

  it('applies nothing while typing', () => {
    expect(typeKeys('3100', 2950).applied).toEqual([]);
  });

  it('applies the typed value on commit (Enter or leaving the field), and then shows the value', () => {
    const { draft } = typeKeys('3100', 2950);
    const r = fieldStep(draft, { type: 'commit' }, { value: 2950, pin: PIN_A }, typedOverride);
    expect(r.apply).toBe(3100);
    expect(fieldText(r.draft, 3100, PIN_A)).toBe('3100');
  });

  it('keeps the value from before typing when the text is out of range, and keeps the text', () => {
    const { draft, applied } = typeKeys('31000', 2950);
    expect(applied).toEqual([]);
    const r = fieldStep(draft, { type: 'commit' }, { value: 2950, pin: PIN_A }, typedOverride);
    expect(r.apply).toBeUndefined();
    expect(fieldText(r.draft, 2950, PIN_A)).toBe('31000');
  });

  it('goes back to automatic when the manual elevation is emptied', () => {
    const r1 = fieldStep(null, { type: 'type', text: '' }, { value: 3100, pin: PIN_A }, typedOverride);
    const r2 = fieldStep(r1.draft, { type: 'commit' }, { value: 3100, pin: PIN_A }, typedOverride);
    expect(r2.apply).toBeNull();
  });

  it('drops text not yet applied when another pin takes the field, so it never reaches that pin', () => {
    const { draft } = typeKeys('3100', null, PIN_A);
    // Swap, undo, removal or a new spot: the field now belongs to pin B (also without a manual elevation).
    expect(fieldText(draft, null, PIN_B)).toBe('');
    const r = fieldStep(draft, { type: 'commit' }, { value: null, pin: PIN_B }, typedOverride);
    expect(r.apply).toBeUndefined();
    expect(r.draft).toBeNull();
  });

  it('drops text not yet applied when the value changes elsewhere', () => {
    const { draft } = typeKeys('31000', 2950);
    expect(fieldText(draft, 3100, PIN_A)).toBe('3100');
    expect(fieldStep(draft, { type: 'commit' }, { value: 3100, pin: PIN_A }, typedOverride).apply).toBeUndefined();
  });

  it('applies nothing when left without typing', () => {
    expect(fieldStep(null, { type: 'commit' }, { value: 3100, pin: PIN_A }, typedOverride)).toEqual({ draft: null });
  });
});
