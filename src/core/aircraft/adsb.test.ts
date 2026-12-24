import { describe, expect, it } from 'vitest';
import { FT_TO_M, KT_TO_MS, NM_TO_M, parseAdsbResponse, radiusNmFromKm } from './adsb';

describe('units (international definitions)', () => {
  it('converts feet, knots and nautical miles', () => {
    expect(10_000 * FT_TO_M).toBeCloseTo(3_048, 9);
    expect(450 * KT_TO_MS).toBeCloseTo(231.5, 9);
    expect(NM_TO_M).toBe(1_852);
  });

  it('turns a radius in km into whole nautical miles within 1..250', () => {
    expect(radiusNmFromKm(100)).toBe(54);
    expect(radiusNmFromKm(1_000)).toBe(250);
    expect(radiusNmFromKm(0)).toBe(1);
    expect(radiusNmFromKm(Number.NaN)).toBe(1);
  });
});

// Shaped like the adsb.lol /v2/point and adsb.fi /v3 responses checked on 20261210 (ADSBExchange v2 format).
const good = {
  hex: '789295',
  flight: 'HKE182  ',
  alt_baro: 19250,
  alt_geom: 20450,
  gs: 379.1,
  track: 48.74,
  lat: 23.354466,
  lon: 119.777781,
  seen_pos: 0.667,
};

describe('parseAdsbResponse', () => {
  it('reads a valid aircraft, preferring geometric altitude', () => {
    const r = parseAdsbResponse({ now: 1_796_901_248_501, ac: [good] });
    expect(r.nowMs).toBe(1_796_901_248_501);
    expect(r.rejected).toBe(0);
    expect(r.aircraft).toHaveLength(1);
    const a = r.aircraft[0];
    expect(a.hex).toBe('789295');
    expect(a.callsign).toBe('HKE182');
    expect(a.pos).toEqual({ lat: 23.354466, lon: 119.777781 });
    expect(a.altitudeKind).toBe('geometric');
    expect(a.altitudeM).toBeCloseTo(20_450 * 0.3048, 6);
    expect(a.trackDeg).toBe(48.74);
    expect(a.groundSpeedMs).toBeCloseTo(379.1 * 1852 / 3600, 6);
  });

  it('falls back to barometric altitude and recognises "ground"', () => {
    const r = parseAdsbResponse({
      ac: [
        { ...good, alt_geom: undefined, alt_baro: -100 },
        { ...good, hex: '899123', alt_geom: undefined, alt_baro: 'ground' },
        { ...good, hex: '899124', alt_geom: 'x', alt_baro: 'y' },
      ],
    });
    expect(r.aircraft.map((a) => [a.altitudeKind, a.altitudeM])).toEqual([
      ['baro', -100 * 0.3048],
      ['ground', null],
      ['unknown', null],
    ]);
  });

  it('drops entries with a bad or missing position, an old position or no id', () => {
    const r = parseAdsbResponse({
      ac: [
        { ...good, lat: 95 },
        { ...good, lon: '121' },
        { ...good, lat: undefined },
        { ...good, lon: -181 },
        { ...good, seen_pos: 120 },
        { ...good, hex: undefined },
        { ...good, hex: '<b>x</b>' },
        null,
        'aircraft',
        good,
      ],
    });
    expect(r.rejected).toBe(9);
    expect(r.aircraft).toHaveLength(1);
  });

  it('keeps the aircraft but drops unusable track, speed and callsign values', () => {
    const [a] = parseAdsbResponse({ ac: [{ ...good, track: 'x', gs: -5, flight: 'A'.repeat(30) }] }).aircraft;
    expect(a.trackDeg).toBeNull();
    expect(a.groundSpeedMs).toBeNull();
    expect(a.callsign).toBe('');
  });

  it('returns nothing for a body that is not an ADS-B response', () => {
    expect(parseAdsbResponse('oops')).toEqual({ aircraft: [], rejected: 0, nowMs: null });
    expect(parseAdsbResponse({ ac: 'x' })).toEqual({ aircraft: [], rejected: 0, nowMs: null });
    expect(parseAdsbResponse(null)).toEqual({ aircraft: [], rejected: 0, nowMs: null });
  });
});
