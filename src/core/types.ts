// Plain data types shared by the pure core modules. No map-engine or DOM types here.

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Site extends LatLon {
  /** Elevation above mean sea level, in meters. */
  elevationM: number;
}

export interface HorizontalPos {
  /** Degrees clockwise from true north, 0..360. */
  azimuthDeg: number;
  /** Degrees above the horizon (refraction-corrected where stated). */
  altitudeDeg: number;
}

export interface Interval {
  start: Date;
  end: Date;
}

export type Target =
  | { kind: 'sun' }
  | { kind: 'moon' }
  | { kind: 'star'; id: string; name: string; raHours: number; decDeg: number };

/** Stand-line sample classification. */
export type StandStatus = 'match' | 'visible' | 'blocked' | 'noData';
