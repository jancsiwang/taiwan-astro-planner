import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Site } from '../core/types';
import type { Skyline } from '../core/view/skyline';
import { NightPanel } from './NightPanel';

const KUNYANG: Site = { lat: 24.1215, lon: 121.2737, elevationM: 3_100 };
const YUSHAN: Site = { lat: 23.469987, lon: 120.957274, elevationM: 3_952 };
const WALL_5: Skyline = {
  azStepDeg: 1,
  angleDeg: new Float32Array(360).fill(5),
  distanceM: new Float32Array(360),
  noData: new Uint8Array(360),
  rayMaxAngle: () => ({ angleDeg: 5, noData: false }),
};

const render = (site: Site, skylineSite: Site) =>
  renderToStaticMarkup(
    createElement(NightPanel, {
      site,
      observerLabel: '拍攝點',
      date: '2026-12-10',
      time: new Date('2026-12-10T12:00:00Z'),
      onPick: () => {},
      terrain: { kind: 'ready', site: skylineSite, skyline: WALL_5, noDataRays: 0 },
    }),
  );

describe('NightPanel terrain times', () => {
  it('shows the terrain times when the skyline is the observer’s', () => {
    expect(render(KUNYANG, KUNYANG)).toContain('出現（方位');
  });

  it('shows no times from a skyline computed for another site, and says why', () => {
    const html = render(KUNYANG, YUSHAN);
    expect(html).not.toContain('出現（方位');
    expect(html).not.toContain('沒入（方位');
    expect(html).toContain('地形天際線不屬於目前的觀測位置');
  });
});
