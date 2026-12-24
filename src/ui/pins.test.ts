import { describe, expect, it } from 'vitest';
import { pinsReducer, UNDO_LIMIT, type PinHistory } from './pins';

interface P {
  pos: { lat: number; lon: number };
  name: string;
  groundM?: number | null;
  overrideM?: number | null;
}
const at = (lat: number, name = 'x'): P => ({ pos: { lat, lon: 121 }, name });
const EMPTY: PinHistory<P> = { camera: null, landmark: null, past: [] };
const run = (...actions: Parameters<typeof pinsReducer<P>>[1][]) => actions.reduce((s, a) => pinsReducer(s, a), EMPTY);

describe('pinsReducer', () => {
  it('places a pin and undo removes it again', () => {
    const s = run({ type: 'set', id: 'camera', pin: at(24) });
    expect(s.camera?.pos.lat).toBe(24);
    expect(pinsReducer(s, { type: 'undo' }).camera).toBeNull();
  });

  it('undo after a move restores the old position', () => {
    const s = run({ type: 'set', id: 'camera', pin: at(24) }, { type: 'set', id: 'camera', pin: at(25) });
    expect(pinsReducer(s, { type: 'undo' }).camera?.pos.lat).toBe(24);
  });

  it('replaces both pins in one step, and one undo restores both', () => {
    const before = run({ type: 'set', id: 'camera', pin: at(24, 'cam') }, { type: 'set', id: 'landmark', pin: at(23, 'peak') });
    const s = pinsReducer(before, { type: 'replace', pins: { camera: at(25, 'link cam'), landmark: null } });
    expect(s.camera?.name).toBe('link cam');
    expect(s.landmark).toBeNull();
    expect(s.past).toHaveLength(before.past.length + 1);
    const back = pinsReducer(s, { type: 'undo' });
    expect(back.camera).toBe(before.camera);
    expect(back.landmark).toBe(before.landmark);
    expect(back.past).toEqual(before.past);
  });

  it('undo after remove brings the pin back', () => {
    const s = run({ type: 'set', id: 'landmark', pin: at(23, 'peak') }, { type: 'remove', id: 'landmark' });
    expect(s.landmark).toBeNull();
    expect(pinsReducer(s, { type: 'undo' }).landmark?.name).toBe('peak');
  });

  it('swap exchanges camera and landmark and undo restores them', () => {
    const s = run({ type: 'set', id: 'camera', pin: at(24, 'cam') }, { type: 'set', id: 'landmark', pin: at(23, 'lm') }, { type: 'swap' });
    expect([s.camera?.name, s.landmark?.name]).toEqual(['lm', 'cam']);
    const u = pinsReducer(s, { type: 'undo' });
    expect([u.camera?.name, u.landmark?.name]).toEqual(['cam', 'lm']);
  });

  it('undo leaves a value typed after the last step alone (typed values are not undone)', () => {
    const s = run(
      { type: 'set', id: 'camera', pin: at(24, 'cam') },
      { type: 'set', id: 'landmark', pin: at(23, 'lm') },
      { type: 'patch', id: 'camera', patch: { overrideM: 3100 } },
    );
    const u = pinsReducer(s, { type: 'undo' });
    expect(u.landmark).toBeNull();
    expect(u.camera?.overrideM).toBe(3100);
  });

  it('undoing a swap swaps back the pins as they are now, keeping values typed after the swap', () => {
    const s = run(
      { type: 'set', id: 'camera', pin: at(24, 'cam') },
      { type: 'set', id: 'landmark', pin: at(23, 'lm') },
      { type: 'swap' },
      { type: 'patch', id: 'camera', patch: { overrideM: 3100 } },
    );
    const u = pinsReducer(s, { type: 'undo' });
    expect([u.camera?.name, u.landmark?.name]).toEqual(['cam', 'lm']);
    expect(u.landmark?.overrideM).toBe(3100);
  });

  it('patch changes a pin without adding an undo step', () => {
    const s = run({ type: 'set', id: 'camera', pin: at(24) }, { type: 'patch', id: 'camera', patch: { groundM: 3090 } });
    expect(s.camera?.groundM).toBe(3090);
    expect(s.past).toHaveLength(1);
  });

  it('ignores a patch meant for another position (a late elevation result)', () => {
    const s = run({ type: 'set', id: 'camera', pin: at(24) }, { type: 'set', id: 'camera', pin: at(25) });
    const p = pinsReducer(s, { type: 'patch', id: 'camera', patch: { groundM: 1 }, at: { lat: 24, lon: 121 } });
    expect(p).toBe(s);
  });

  it('adds no undo step when nothing changes', () => {
    expect(run({ type: 'remove', id: 'camera' }).past).toHaveLength(0);
    expect(run({ type: 'swap' }).past).toHaveLength(0);
    expect(run({ type: 'undo' })).toEqual(EMPTY);
  });

  it(`keeps at most ${UNDO_LIMIT} undo steps`, () => {
    let s = EMPTY;
    for (let i = 0; i < UNDO_LIMIT + 5; i++) s = pinsReducer(s, { type: 'set', id: 'camera', pin: at(20 + i / 100) });
    expect(s.past).toHaveLength(UNDO_LIMIT);
  });
});
