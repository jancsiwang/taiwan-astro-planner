export interface Landmark {
  id: string;
  name: string;
  type: 'peak' | 'lighthouse' | 'spot';
  lat: number;
  lon: number;
  /**
   * Summit (peak) or ground (spot) elevation above sea level, m. null when no source that may be relicensed gives
   * it (all lighthouses, some spots); the UI then uses the terrain tiles and says so.
   */
  elevationM: number | null;
  /** Lighthouse structure height (航港局), m; null when not applicable. */
  towerHeightM: number | null;
  /** Lighthouse light height above chart high water (燈高), m; null when not applicable. */
  lightHeightM: number | null;
  note: string;
  sources: string[];
  /** Cross-check result; 'low' entries are not shipped. */
  confidence: 'high' | 'medium';
}
