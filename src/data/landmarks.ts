// Built-in landmarks, cross-checked on 20261210 (百岳 elevations read again from official data on
// 20261223); every entry in landmarks.json lists its sources.
import type { Landmark } from './landmarkTypes';
import data from './landmarks.json';

export const LANDMARKS: Landmark[] = data as Landmark[];
