import { describe, expect, it } from 'vitest';
import { LANDMARKS } from './landmarks';

/** Sites whose terms were checked on 20261223. Check the terms before adding a new one. */
const CHECKED_HOSTS = [
  // Open licences.
  'www.openstreetmap.org',
  'www.wikidata.org',
  'zh.wikipedia.org',
  'en.wikipedia.org',
  // Government sites with an open data statement.
  'data.gov.tw',
  'www.nps.gov.tw',
  'recreation.forest.gov.tw',
  'hike.taiwan.gov.tw',
  'www.motcmpb.gov.tw',
  'navy.mnd.gov.tw',
  // Sanity check against ASTER GDEM only; no value is taken from it.
  'api.opentopodata.org',
  // News and blog articles, cited for a single number.
  'www.setn.com',
  'www.gvm.com.tw',
  'n.yam.com',
  'uptogo.com.tw',
];

/** Where a 百岳 summit elevation may come from, and the wording of the note that says so. */
const ELEVATION_SOURCES: { note: RegExp; url: RegExp }[] = [
  { note: /^百岳；海拔為一等三角點（內政部地政司）$/, url: /^https:\/\/data\.gov\.tw\/dataset\/26479$/ },
  { note: /^百岳；海拔為二等三角點（內政部地政司）$/, url: /^https:\/\/data\.gov\.tw\/dataset\/26483$/ },
  { note: /^百岳；海拔為三等三角點（內政部地政司）$/, url: /^https:\/\/data\.gov\.tw\/dataset\/26485$/ },
  { note: /^百岳；海拔取自「玉山國家公園山峰點位」（內政部國家公園署）$/, url: /^https:\/\/data\.gov\.tw\/dataset\/7453$/ },
  { note: /^百岳；海拔取自 1\/25000 經建版地形圖（內政部國土測繪中心）$/, url: /^https:\/\/data\.gov\.tw\/dataset\/176794$/ },
  { note: /^百岳；海拔取自百岳分級表（內政部國家公園署）$/, url: /^https:\/\/www\.nps\.gov\.tw\/uploads\/files\/674eef7c8149c707bf58a8e8892c64e4\.pdf$/ },
];

describe('built-in landmarks', () => {
  it('cite only sites whose terms were checked', () => {
    const unchecked = LANDMARKS.flatMap((l) => l.sources.filter((s) => !CHECKED_HOSTS.includes(new URL(s).host)).map((s) => `${l.id}: ${s}`));
    expect(unchecked).toEqual([]);
  });

  it('every 百岳 summit has an elevation, says where it comes from, and cites that source', () => {
    const baiyue = LANDMARKS.filter((l) => l.note.startsWith('百岳'));
    expect(baiyue).toHaveLength(48);
    const wrong = baiyue.filter((l) => {
      const src = ELEVATION_SOURCES.find((e) => e.note.test(l.note));
      return l.elevationM === null || !src || !l.sources.some((s) => src.url.test(s));
    });
    expect(wrong.map((l) => `${l.id}: ${l.note}`)).toEqual([]);
  });

  it('昆陽 has no elevation: the published figure cites map data that may not be relicensed', () => {
    expect(LANDMARKS.find((l) => l.id === 'kunyang-parking')!.elevationM).toBeNull();
  });
});
