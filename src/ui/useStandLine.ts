// Terrain-backed hooks: the stand line for the current time and the camera-to-landmark line of sight.
import { useEffect, useRef, useState } from 'react';
import { horizontalAt } from '../core/astro/body';
import { direct, inverse } from '../core/geo/geodesy';
import { isLineOfSightClear, NEAR_SKIP_M, type ProfilePoint } from '../core/geo/sightline';
import {
  classifyStandLine,
  standLinePoints,
  STAND_LINE_STEP_M,
  type AlignTolerance,
  type StandSample,
} from '../core/geo/standLine';
import type { LatLon, Site, Target } from '../core/types';

export interface Sampler {
  sample(points: LatLon[]): Promise<(number | null)[]>;
}

/** Recompute after the time stops changing for this long, ms. */
const DEBOUNCE_MS = 200;

export function useStandLine(args: {
  landmarkTop: Site | null;
  target: Target;
  time: Date;
  lengthM: number;
  tolerance: AlignTolerance;
  sampler: Sampler;
}): { samples: StandSample[]; loading: boolean } {
  const { landmarkTop, target, time, lengthM, tolerance, sampler } = args;
  const [samples, setSamples] = useState<StandSample[]>([]);
  const [loading, setLoading] = useState(false);
  const run = useRef(0);
  const key = JSON.stringify([landmarkTop, target, time.getTime(), lengthM, tolerance]);

  useEffect(() => {
    const id = ++run.current;
    if (!landmarkTop) {
      setSamples([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(async () => {
      const az = horizontalAt(target, landmarkTop, time).azimuthDeg;
      const points = standLinePoints(landmarkTop, az, lengthM, STAND_LINE_STEP_M);
      const ground = await sampler.sample(points.map((p) => p.point));
      if (id !== run.current) return;
      setSamples(classifyStandLine({ landmarkTop, points, ground, target, time, tolerance }));
      setLoading(false);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // key captures every input by value, so the effect reruns only when one really changes.
  }, [key, sampler]);

  return { samples, loading };
}

export type LosResult =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'tooClose' }
  | { kind: 'clear' }
  | { kind: 'blocked'; atM: number }
  | { kind: 'noData' };

/** Terrain profile from the camera to the landmark every 50 m, then the line-of-sight test. */
export function useLineOfSight(camera: Site | null, landmarkTop: Site | null, sampler: Sampler): LosResult {
  const [result, setResult] = useState<LosResult>({ kind: 'none' });
  const run = useRef(0);
  const key = JSON.stringify([camera, landmarkTop]);

  useEffect(() => {
    const id = ++run.current;
    if (!camera || !landmarkTop) {
      setResult({ kind: 'none' });
      return;
    }
    const inv = inverse(camera, landmarkTop);
    if (inv.distanceM < NEAR_SKIP_M) {
      setResult({ kind: 'tooClose' });
      return;
    }
    setResult({ kind: 'loading' });
    const dists: number[] = [];
    for (let d = STAND_LINE_STEP_M; d < inv.distanceM; d += STAND_LINE_STEP_M) dists.push(d);
    const pts = dists.map((d) => direct(camera, inv.azimuth1Deg, d));
    sampler.sample(pts).then((ground) => {
      if (id !== run.current) return;
      const profile: ProfilePoint[] = dists.map((d, i) => ({ distanceM: d, elevationM: ground[i] }));
      const r = isLineOfSightClear(profile, camera.elevationM, landmarkTop.elevationM, inv.distanceM);
      setResult(r.clear === null ? { kind: 'noData' } : r.clear ? { kind: 'clear' } : { kind: 'blocked', atM: r.blockingDistanceM! });
    });
  }, [key, sampler]);

  return result;
}
