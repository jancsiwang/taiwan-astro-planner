// What a press on the map does, kept apart from MapLibre so it can be tested. No MapLibre types here.

/** What a press landed on: the map itself, a camera/landmark pin, a built-in landmark, or anything else (popup, other markers). */
export type PressTarget = { kind: 'map' } | { kind: 'pin' } | { kind: 'landmark'; id: string } | { kind: 'other' };
/** A touch long-press is MapLibre's own contextmenu event; a mouse right-click is the browser's. */
export type PressKind = 'click' | 'rightClick' | 'longPress';
export type PressAction = { kind: 'none' } | { kind: 'close' } | { kind: 'point' } | { kind: 'landmark'; id: string };

/**
 * A press on the map opens the popup for that point, or only closes the open popup. A click or long-press on a
 * pin only closes the open popup (a pin has no popup); on a built-in landmark it opens that landmark's popup.
 */
export function pressAction(press: PressKind, on: PressTarget, popupOpen: boolean): PressAction {
  switch (on.kind) {
    case 'map':
      return popupOpen ? { kind: 'close' } : { kind: 'point' };
    case 'pin':
      return press !== 'rightClick' && popupOpen ? { kind: 'close' } : { kind: 'none' };
    case 'landmark':
      return press === 'rightClick' ? { kind: 'none' } : { kind: 'landmark', id: on.id };
    case 'other':
      return { kind: 'none' };
  }
}

/** Longitude in [-180, 180): MapLibre reports positions on the repeated world copies as, for example, 481° or -239°. */
export function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}
