// Camera and landmark pins with an undo history: placing, moving, removing and swapping can be undone.
import type { LatLon } from '../core/types';
import type { PinId } from '../map/types';

export const UNDO_LIMIT = 20;

export interface Pins<P> {
  camera: P | null;
  landmark: P | null;
}

/**
 * One undoable step, holding only what it changed: the earlier value of one pin, or a swap (undone by swapping
 * back). Values typed since (patches) are therefore kept by undo, on either pin.
 */
export type UndoStep<P> = { type: 'restore'; id: PinId; pin: P | null } | { type: 'swap' } | { type: 'restoreAll'; pins: Pins<P> };

export interface PinHistory<P> extends Pins<P> {
  /** Undoable steps, oldest first; undo reverts the last one. */
  past: UndoStep<P>[];
}

export type PinAction<P> =
  | { type: 'set'; id: PinId; pin: P }
  | { type: 'remove'; id: PinId }
  | { type: 'swap' }
  /** Both pins at once (a plan link); one undo restores both earlier pins. */
  | { type: 'replace'; pins: Pins<P> }
  | { type: 'undo' }
  /** Not undoable (elevation results, typed values); ignored when `at` is given and the pin has moved since. */
  | { type: 'patch'; id: PinId; patch: Partial<P>; at?: LatLon };

export function pinsReducer<P extends { pos: LatLon }>(s: PinHistory<P>, a: PinAction<P>): PinHistory<P> {
  const now: Pins<P> = { camera: s.camera, landmark: s.landmark };
  const push = (next: Pins<P>, step: UndoStep<P>): PinHistory<P> => ({ ...next, past: [...s.past, step].slice(-UNDO_LIMIT) });
  switch (a.type) {
    case 'set':
      return push({ ...now, [a.id]: a.pin }, { type: 'restore', id: a.id, pin: s[a.id] });
    case 'remove':
      return s[a.id] ? push({ ...now, [a.id]: null }, { type: 'restore', id: a.id, pin: s[a.id] }) : s;
    case 'swap':
      return s.camera || s.landmark ? push({ camera: s.landmark, landmark: s.camera }, { type: 'swap' }) : s;
    case 'replace':
      return push({ camera: a.pins.camera, landmark: a.pins.landmark }, { type: 'restoreAll', pins: now });
    case 'undo': {
      const step = s.past[s.past.length - 1];
      if (!step) return s;
      const past = s.past.slice(0, -1);
      if (step.type === 'restoreAll') return { ...step.pins, past };
      return step.type === 'swap' ? { camera: s.landmark, landmark: s.camera, past } : { ...now, [step.id]: step.pin, past };
    }
    case 'patch': {
      const p = s[a.id];
      if (!p || (a.at && (p.pos.lat !== a.at.lat || p.pos.lon !== a.at.lon))) return s;
      return { ...s, [a.id]: { ...p, ...a.patch } };
    }
  }
}
