// What `npm run build:public` (GitHub Pages) leaves out or words differently, checked on the build output itself.
import { build, type Rolldown } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import mitLicense from '../LICENSE?raw';
import pkg from '../package.json';
import readme from '../README.md?raw';
import landmarkNotice from './data/LICENSE-landmarks.md?raw';

const BUILD_TIMEOUT_MS = 120_000;

const ODBL_URL = 'https://opendatacommons.org/licenses/odbl/1-0/';

/** Attribution the government sources of landmarks.json ask for. */
const LANDMARK_CREDITS = [
  '臺灣地區一等三角點',
  '臺灣地區二等三角點',
  '臺灣地區三等三角點',
  '玉山國家公園山峰點位',
  '107年至111年經建版地形圖數值資料檔（比例尺二萬五千分之一）',
  '燈塔燈質表',
  '此開放資料依政府資料開放授權條款',
  'https://data.gov.tw/license',
  '百岳分級表',
  'https://www.nps.gov.tw/ch/sglarticle/opendata',
];

async function buildText(mode: string): Promise<{ html: string; js: string; files: string[]; licenses: string }> {
  const out = (await build({ mode, logLevel: 'silent', build: { write: false } })) as Rolldown.RolldownOutput;
  const text = (f: (typeof out.output)[number]) => (f.type === 'chunk' ? f.code : typeof f.source === 'string' ? f.source : new TextDecoder().decode(f.source));
  return {
    html: text(out.output.find((f) => f.fileName === 'index.html')!),
    js: out.output.filter((f) => f.type === 'chunk').map(text).join('\n'),
    files: out.output.map((f) => f.fileName),
    licenses: out.output.filter((f) => f.fileName === 'licenses.txt').map(text).join(''),
  };
}

let pub: Awaited<ReturnType<typeof buildText>>;
let normal: Awaited<ReturnType<typeof buildText>>;
beforeAll(async () => {
  normal = await buildText('production');
  pub = await buildText('public');
}, BUILD_TIMEOUT_MS);

describe('public build', () => {
  it.each(['happyman', '魯地圖', 'Rudy Chung'])('has no 魯地圖: %s', (s) => {
    expect(normal.js.includes(s)).toBe(true);
    expect(pub.js.includes(s)).toBe(false);
  });

  it.each(['/api/aircraft', '飛機即時位置', '衛星與飛機', '飛機資料', 'adsb.lol', 'npm run dev'])('has no aircraft layer: %s', (s) => {
    expect(normal.js.includes(s)).toBe(true);
    expect(pub.js.includes(s)).toBe(false);
  });

  it('loads its files by relative path, so it works under any sub-path', () => {
    expect(normal.html.includes('src="/assets/')).toBe(true);
    expect(pub.html.includes('src="./assets/')).toBe(true);
    expect(pub.html).not.toMatch(/(src|href)="\//);
    const worker = pub.files.find((f) => f.includes('maplibre-gl-worker'))!;
    expect(pub.js.includes(worker.replace('assets/', ''))).toBe(true);
    expect(pub.js.includes(`/${worker}`)).toBe(false);
  });

  it('names its own icon, so browsers do not ask the domain root for /favicon.ico', () => {
    expect(normal.html.includes('rel="icon"')).toBe(false);
    expect(pub.html.includes('<link rel="icon" href="data:,">')).toBe(true);
  });

  it.each(['存在這台電腦的瀏覽器裡', '日後若公開或商用', '；每秒最多查詢一次'])('does not repeat wording that only holds on the user\'s own computer: %s', (s) => {
    expect(normal.js.includes(s)).toBe(true);
    expect(pub.js.includes(s)).toBe(false);
  });

  it('credits OpenStreetMap for the built-in landmarks', () => {
    expect(pub.js.includes('內建地標的座標主要取自 OpenStreetMap')).toBe(true);
  });

  it.each(LANDMARK_CREDITS)('credits the government source of the landmark data, here, in the README and in its notice: %s', (s) => {
    expect(pub.js.includes(s)).toBe(true);
    expect(readme.includes(s)).toBe(true);
    expect(landmarkNotice.includes(s)).toBe(true);
  });

  it('takes no elevation from the 1/5000 map, whose terms do not allow relicensing', () => {
    expect(pub.js.includes('1/5000')).toBe(false);
    expect(normal.js.includes('1/5000')).toBe(false);
    expect(readme.includes('1/5000')).toBe(false);
  });

  it('says it is a personal, non-commercial site, and ships the licences of the bundled packages', () => {
    expect(normal.js.includes('本網站由個人製作，只供非商業用途')).toBe(false);
    expect(pub.js.includes('本網站由個人製作，只供非商業用途')).toBe(true);
    expect(normal.files).not.toContain('licenses.txt');
    expect(pub.files).toContain('licenses.txt');
  });

  it('is MIT licensed code with ODbL landmark data, and says so in every place', () => {
    expect(pkg.license).toBe('MIT');
    expect(pkg.private).toBe(true);
    expect(mitLicense).toMatch(/^MIT License\s+Copyright \(c\) 2026 jancsiwang\s/);
    expect(landmarkNotice).toContain('© OpenStreetMap contributors');
    for (const s of [pub.js, readme, landmarkNotice]) expect(s.includes(ODBL_URL)).toBe(true);
    for (const s of [pub.js, readme]) expect(s.includes('MIT 授權')).toBe(true);
  });

  it('puts both licences in licenses.txt, before those of the bundled packages', () => {
    const at = [mitLicense.trim(), landmarkNotice.trim(), '## maplibre-gl'].map((s) => pub.licenses.indexOf(s));
    expect(at[0]).toBeGreaterThanOrEqual(0);
    expect(at[1]).toBeGreaterThan(at[0]);
    expect(at[2]).toBeGreaterThan(at[1]);
  });
});
