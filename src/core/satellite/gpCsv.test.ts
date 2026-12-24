import { describe, expect, it } from 'vitest';
import csv from './fixtures/celestrak-20261210.csv?raw';
import json from './fixtures/celestrak-20261210.json';
import real from './fixtures/celestrak-20261223.csv?raw';
import { parseGpCsv } from './gpCsv';
import { observeSatellite, parseOmmList } from './orbit';

// The .csv fixture holds the two records of the .json one, written the way CelesTrak writes CSV numbers (.13536E-3).
const [HEADER, ISS, CSS] = csv.trim().split(/\r?\n/);
const table = (...lines: string[]) => lines.join('\r\n') + '\r\n';
const DAY_MS = 86_400_000;

describe('parseGpCsv', () => {
  it('gives the same records as the JSON format: names, number types and epochs', () => {
    expect(parseGpCsv(csv)).toEqual(json);
  });

  it('leads to the same orbits: identical SGP4 records and positions over 10 days', () => {
    const a = parseOmmList(parseGpCsv(csv));
    const b = parseOmmList(json);
    expect(a.rejected).toBe(0);
    expect(a).toEqual(b);
    const site = { lat: 24.1371, lon: 121.2761, elevationM: 3275 };
    for (let i = 0; i < 2; i++) {
      for (let d = 0; d <= 10; d += 0.25) {
        const t = new Date(b.sats[i].epoch.getTime() + d * DAY_MS);
        expect(observeSatellite(a.sats[i], site, t)).toEqual(observeSatellite(b.sats[i], site, t));
      }
    }
  });

  // Six lines of a real answer (GROUP=visual&FORMAT=CSV, 20261223). The JSON answer for the same update had the
  // values given here for the first and the last of them.
  it('reads a real CelesTrak answer, with a negative number and a six-digit catalogue number', () => {
    const records = parseGpCsv(real) as Record<string, unknown>[];
    expect(records[0]).toMatchObject({ OBJECT_NAME: 'ATLAS CENTAUR 2', OBJECT_ID: '1963-047A', EPOCH: '2026-12-22T10:53:58.077888', MEAN_MOTION: 14.13001457, ECCENTRICITY: 0.05439559 });
    expect(records.at(-1)).toMatchObject({ NORAD_CAT_ID: 100657, MEAN_MOTION_DDOT: 0.000009093353 });
    expect(records[1]).toMatchObject({ OBJECT_NAME: 'SL-3 R/B', MEAN_MOTION_DOT: -0.32e-6 });
    const { sats, rejected } = parseOmmList(records);
    expect(rejected).toBe(0);
    expect(sats.map((s) => s.noradId)).toEqual([694, 877, 25544, 27422, 48274, 100657]);
  });

  it('reads either line ending and any column order', () => {
    expect(parseGpCsv(table(HEADER, ISS, CSS))).toEqual(json);
    expect(parseGpCsv([HEADER, ISS, CSS].join('\n'))).toEqual(json);
    const reversed = [HEADER, ISS, CSS].map((l) => l.split(',').reverse().join(','));
    expect(parseGpCsv(table(...reversed))).toEqual(json);
  });

  it('reads quoted fields: a comma or a quote inside a name', () => {
    const named = (name: string) => (parseGpCsv(table(HEADER, ISS.replace('ISS (ZARYA)', name)))![0] as { OBJECT_NAME: string }).OBJECT_NAME;
    expect(named('"SAT, A"')).toBe('SAT, A');
    expect(named('"SAT ""A"""')).toBe('SAT "A"');
    expect(named('SAT "A"')).toBe('SAT "A"');
  });

  it('is null for anything without the expected header line', () => {
    for (const text of [
      '',
      'No GP data found',
      'Invalid query: "GROUP=visua&FORMAT=CSV"',
      '<!DOCTYPE html><html><head><title>403 Forbidden</title></head><body>, , ,</body></html>',
      JSON.stringify(json),
      table(ISS, CSS),
      table(HEADER.replace('MEAN_MOTION,', 'MEAN_MOTIONS,'), ISS),
      table(`${HEADER},EPOCH`, `${ISS},x`),
    ]) {
      expect(parseGpCsv(text), text.slice(0, 40)).toBeNull();
    }
  });

  it('a row with a wrong column count or a bad number costs only that row', () => {
    const bad = [
      ISS.replace(',U,', ','),
      `${ISS},1`,
      ISS.replace('15.49809537', ''),
      ISS.replace('15.49809537', '15.4x'),
      ISS.replace('15.49809537', '0x0F'),
      ISS.replace('15.49809537', '1E999'),
      ISS.replace('2026-12-09T20:11:15.278784', '2026-12-09'),
      ISS.replace('ISS (ZARYA)', '"ISS'),
    ];
    const r = parseOmmList(parseGpCsv(table(HEADER, ...bad, CSS)));
    expect(r.rejected).toBe(bad.length);
    expect(r.sats.map((s) => s.noradId)).toEqual([48274]);
  });

  it('is an empty list when there is only the header', () => {
    expect(parseGpCsv(table(HEADER))).toEqual([]);
  });
});
