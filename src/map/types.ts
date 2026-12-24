// Map-engine-neutral interface used by the UI. No MapLibre types here.
import type { LatLon } from '../core/types';

export type BasemapId = 'emap' | 'photo' | 'osm' | 'rudy';
export type PinId = 'camera' | 'landmark';
export type LineStyle =
  | 'azimuth'
  | 'azimuthBelowHorizon'
  | 'stand-visible'
  | 'stand-match'
  | 'stand-blocked'
  | 'stand-noData'
  | 'satellite-track'
  | 'view-edge';

export interface MapLine {
  id: string;
  coords: LatLon[];
  style: LineStyle;
}

/** A moving object drawn as an HTML marker (satellite sub-point, aircraft). */
export interface MapObject {
  id: string;
  kind: 'satellite' | 'aircraft';
  pos: LatLon;
  /** Direction of travel, degrees clockwise from north; rotates the icon. */
  headingDeg?: number;
  /** Plain text shown next to the icon (never parsed as HTML). */
  label?: string;
  emphasis?: 'normal' | 'inFrame' | 'entering';
}

/** A built-in landmark drawn on the map. */
export interface MapLandmark {
  id: string;
  pos: LatLon;
  name: string;
  kind: 'peak' | 'lighthouse' | 'spot';
}

export interface PlannerMap {
  setBasemap(id: BasemapId): void;
  setHillshade(on: boolean): void;
  /** Night-lights (light pollution) overlay; opacity 0..1. */
  setNightLights(state: { visible: boolean; opacity: number }): void;
  setTerrain3d(on: boolean): void;
  setPin(id: PinId, pos: LatLon | null): void;
  setLines(lines: MapLine[]): void;
  /** Replaces the set of moving objects; objects are matched by id and moved, added or removed. */
  setObjects(objects: MapObject[]): void;
  flyTo(pos: LatLon, zoom?: number): void;
  /** Moves the map so every point is in view. */
  fitPoints(points: LatLon[]): void;
  getCenter(): LatLon;
  /**
   * Opens a popup at pos showing `content` (owned by the caller); one popup at a time. Esc, the close button,
   * a click elsewhere on the map or on a pin, or opening another popup closes it, and then onClose runs.
   */
  openPopup(pos: LatLon, content: HTMLElement, onClose: () => void): void;
  closePopup(): void;
  /** Built-in landmarks, in label priority order; an empty list hides them. */
  setLandmarks(items: MapLandmark[]): void;
  /** A click or touch long-press on a built-in landmark. Returns an unsubscribe function. */
  onLandmarkClick(cb: (id: string) => void): () => void;
  /**
   * A click, right-click or touch long-press on the map itself (not on a marker or inside the popup).
   * A click that only closes the open popup is not reported. Returns an unsubscribe function.
   */
  onClick(cb: (pos: LatLon) => void): () => void;
  /** Returns an unsubscribe function. */
  onPinDragEnd(cb: (id: PinId, pos: LatLon) => void): () => void;
  /** Fires after the map stops moving, with the new centre. Returns an unsubscribe function. */
  onMoveEnd(cb: (center: LatLon) => void): () => void;
  destroy(): void;
}
