// Lens field of view and rectilinear (pinhole) projection for the 模擬取景 view. The camera has
// no roll: its right vector stays horizontal.

export type Orientation = 'landscape' | 'portrait';

export interface Lens {
  focalMm: number;
  /** Crop factor; the sensor is 36 mm × 24 mm divided by it. */
  crop: number;
  orientation: Orientation;
}

export interface ViewDir {
  azimuthDeg: number;
  altitudeDeg: number;
}

const FULL_FRAME_LONG_MM = 36;
const FULL_FRAME_SHORT_MM = 24;
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export function fieldOfViewDeg(lens: Lens): { horizontalDeg: number; verticalDeg: number } {
  const across = (side: number) => 2 * Math.atan(side / lens.crop / (2 * lens.focalMm)) * R2D;
  const long = across(FULL_FRAME_LONG_MM);
  const short = across(FULL_FRAME_SHORT_MM);
  return lens.orientation === 'landscape' ? { horizontalDeg: long, verticalDeg: short } : { horizontalDeg: short, verticalDeg: long };
}

type Vec = [number, number, number]; // east, north, up

function unit(d: ViewDir): Vec {
  const az = d.azimuthDeg * D2R;
  const alt = d.altitudeDeg * D2R;
  return [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];
}

/** Forward, right and up unit vectors of a camera looking along view, without roll. */
function basis(view: ViewDir): { f: Vec; r: Vec; u: Vec } {
  const az = view.azimuthDeg * D2R;
  const alt = view.altitudeDeg * D2R;
  return {
    f: unit(view),
    r: [Math.cos(az), -Math.sin(az), 0],
    u: [-Math.sin(alt) * Math.sin(az), -Math.sin(alt) * Math.cos(az), Math.cos(alt)],
  };
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Image-plane position in tangent units (x right, y up); null unless the target is in front of the camera. */
export function projectDir(view: ViewDir, target: ViewDir): { x: number; y: number } | null {
  const { f, r, u } = basis(view);
  const v = unit(target);
  const z = dot(v, f);
  if (z <= 1e-6) return null;
  return { x: dot(v, r) / z, y: dot(v, u) / z };
}

export function unprojectDir(view: ViewDir, x: number, y: number): ViewDir {
  const { f, r, u } = basis(view);
  const v: Vec = [f[0] + x * r[0] + y * u[0], f[1] + x * r[1] + y * u[1], f[2] + x * r[2] + y * u[2]];
  const n = Math.hypot(v[0], v[1], v[2]);
  const az = Math.atan2(v[0], v[1]) * R2D;
  return { azimuthDeg: az < 0 ? az + 360 : az, altitudeDeg: Math.asin(v[2] / n) * R2D };
}

/**
 * Azimuths of the frame's left and right edges where terrain is: on the horizon row, or on the frame row
 * nearest the horizon when the horizon is outside the frame. A tilted frame is narrower at the horizon than
 * at its centre, so this is what the map shows as the frame's coverage.
 */
export function frameEdgeAzimuths(view: ViewDir, lens: Lens): [number, number] {
  const { horizontalDeg, verticalDeg } = fieldOfViewDeg(lens);
  const tx = Math.tan((horizontalDeg / 2) * D2R);
  const ty = Math.tan((verticalDeg / 2) * D2R);
  const y = Math.min(ty, Math.max(-ty, -Math.tan(view.altitudeDeg * D2R)));
  return [unprojectDir(view, -tx, y).azimuthDeg, unprojectDir(view, tx, y).azimuthDeg];
}
