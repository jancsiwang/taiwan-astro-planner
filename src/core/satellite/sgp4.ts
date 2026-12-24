// satellite.js 7.2.0 (MIT). Its package entry also re-exports a WebAssembly build whose pthread worker
// Vite cannot bundle (top-level await in an iife worker) and which this app does not use, so the
// plain-JS modules are imported by file. Types still come from the package entry (type-only, erased).
export { jday } from '../../../node_modules/satellite.js/dist/ext.js';
export { json2satrec } from '../../../node_modules/satellite.js/dist/io.js';
export { gstime, propagate } from '../../../node_modules/satellite.js/dist/propagation.js';
export { shadowFraction } from '../../../node_modules/satellite.js/dist/shadow.js';
export { sunPos } from '../../../node_modules/satellite.js/dist/sun.js';
export { degreesToRadians, ecfToLookAngles, eciToEcf, eciToGeodetic } from '../../../node_modules/satellite.js/dist/transforms.js';
export type { OMMJsonObject, SatRec } from 'satellite.js';
