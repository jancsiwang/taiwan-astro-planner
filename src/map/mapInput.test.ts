import { describe, expect, it } from 'vitest';
import { pressAction, wrapLon } from './mapInput';

describe('pressAction', () => {
  it('opens a popup for a press on the map itself, or only closes the open one', () => {
    for (const press of ['click', 'rightClick', 'longPress'] as const) {
      expect(pressAction(press, { kind: 'map' }, false)).toEqual({ kind: 'point' });
      expect(pressAction(press, { kind: 'map' }, true)).toEqual({ kind: 'close' });
    }
  });

  it('closes the open popup on a click on a pin, as a click anywhere else does; with no popup a pin click does nothing', () => {
    expect(pressAction('click', { kind: 'pin' }, true)).toEqual({ kind: 'close' });
    expect(pressAction('click', { kind: 'pin' }, false)).toEqual({ kind: 'none' });
  });

  it('treats a touch long-press on a pin as a click on it', () => {
    expect(pressAction('longPress', { kind: 'pin' }, true)).toEqual({ kind: 'close' });
    expect(pressAction('longPress', { kind: 'pin' }, false)).toEqual({ kind: 'none' });
  });

  it('opens the landmark popup for a click or touch long-press on a built-in landmark, replacing any open popup', () => {
    for (const press of ['click', 'longPress'] as const) {
      for (const open of [false, true]) expect(pressAction(press, { kind: 'landmark', id: 'qilai-main' }, open)).toEqual({ kind: 'landmark', id: 'qilai-main' });
    }
  });

  it('leaves a mouse right-click on a pin or landmark, and any press inside the popup or on another marker, alone', () => {
    expect(pressAction('rightClick', { kind: 'pin' }, true)).toEqual({ kind: 'none' });
    expect(pressAction('rightClick', { kind: 'landmark', id: 'qilai-main' }, false)).toEqual({ kind: 'none' });
    for (const press of ['click', 'rightClick', 'longPress'] as const) {
      for (const open of [false, true]) expect(pressAction(press, { kind: 'other' }, open)).toEqual({ kind: 'none' });
    }
  });
});

describe('wrapLon', () => {
  it('keeps a longitude in -180 to 180 as it is', () => {
    expect(wrapLon(121.2737)).toBeCloseTo(121.2737, 9);
    expect(wrapLon(-179.5)).toBeCloseTo(-179.5, 9);
    expect(wrapLon(-180)).toBe(-180);
  });

  it('brings a longitude from another world copy back to -180 to 180', () => {
    expect(wrapLon(121.2737 + 360)).toBeCloseTo(121.2737, 9);
    expect(wrapLon(121.2737 - 720)).toBeCloseTo(121.2737, 9);
    // Measured in the browser: a pin dragged on the copy west of the main map.
    expect(wrapLon(-251.29905)).toBeCloseTo(108.70095, 9);
    expect(wrapLon(180)).toBe(-180);
  });
});
