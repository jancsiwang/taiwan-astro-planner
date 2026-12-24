import { describe, expect, it } from 'vitest';
import { calendarFile, calendarFileName, distinctItems, toIcsEvent, type CalendarItem, type CalendarPlace } from './calendar';

const place: CalendarPlace = { name: '昆陽停車場', lat: 24.1215, lon: 121.2737 };
const eclipse = (phase: string, at: string): CalendarItem => ({
  kind: 'lunarEclipse',
  summary: '月全食',
  start: new Date('2026-08-28T02:23:00Z'),
  end: new Date('2026-08-28T07:58:00Z'),
  details: [`${phase} ${at}`, '月亮高度 30°'],
  pickTime: new Date(`2026-08-28T${at}:00+08:00`),
});

describe('calendarFileName', () => {
  it('uses the UTC+8 date and replaces characters Windows does not allow', () => {
    expect(calendarFileName(new Date('2026-12-10T23:30:00Z'), null, '對位/銀河:核心')).toBe('astro-20261211-對位-銀河-核心.ics');
  });

  it('adds the last date when it is another day', () => {
    expect(calendarFileName(new Date('2026-12-11T12:00:00Z'), new Date('2027-01-05T12:00:00Z'), '事件')).toBe('astro-20261211-20270105-事件.ics');
    expect(calendarFileName(new Date('2026-12-11T12:00:00Z'), new Date('2026-12-11T15:00:00Z'), '事件')).toBe('astro-20261211-事件.ics');
  });
});

describe('toIcsEvent', () => {
  it('writes the place with coordinates and puts the plan link last', () => {
    const e = toIcsEvent(eclipse('初虧', '10:23'), place, 'http://localhost:5173/#v=1');
    expect(e.location).toBe('昆陽停車場（24.12150, 121.27370）');
    expect(e.geo).toEqual({ lat: 24.1215, lon: 121.2737 });
    expect(e.summary).toBe('月全食');
    expect(e.description).toBe('初虧 10:23\n月亮高度 30°\n計畫連結：http://localhost:5173/#v=1');
  });

  it('says so when the link was too long', () => {
    expect(toIcsEvent(eclipse('初虧', '10:23'), place, null).description.endsWith('\n計畫連結：超過長度，未附上')).toBe(true);
  });

  it('gives every phase row of one eclipse the same UID, and another place another UID', () => {
    const a = toIcsEvent(eclipse('初虧', '10:23'), place, 'x');
    const b = toIcsEvent(eclipse('食甚', '12:11'), place, 'y');
    expect(a.uid).toBe(b.uid);
    expect(toIcsEvent(eclipse('初虧', '10:23'), { ...place, lat: 24.2 }, 'x').uid).not.toBe(a.uid);
  });

  it('rejects an item that ends before it starts', () => {
    const bad = { ...eclipse('初虧', '10:23'), end: new Date('2026-08-28T02:22:00Z') };
    expect(() => toIcsEvent(bad, place, null)).toThrow();
  });
});

describe('distinctItems and calendarFile', () => {
  const later = { ...eclipse('初虧', '10:23'), summary: '月偏食', start: new Date('2027-03-02T01:00:00Z'), end: new Date('2027-03-02T03:00:00Z') };
  const items = [eclipse('半影食始', '09:20'), eclipse('初虧', '10:23'), later];

  it('keeps the first item of each kind, summary and span', () => {
    expect(distinctItems(items).map((i) => i.details[0])).toEqual(['半影食始 09:20', '初虧 10:23']);
    expect(distinctItems(items)[1].summary).toBe('月偏食');
  });

  it('names the file from the first and last start and writes one event per distinct item, each with its own link', () => {
    const f = calendarFile(items, place, (t) => `link-${t.toISOString()}`, '月食', new Date('2026-12-11T03:00:00Z'));
    expect(f.name).toBe('astro-20260828-20270302-月食.ics');
    expect(f.text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    const unfolded = f.text.replace(/\r\n /g, '');
    expect(unfolded).toContain('計畫連結：link-2026-08-28T01:20:00.000Z');
    // The second event is `later`, whose row click goes to 02:23 UTC.
    expect(unfolded).toContain('計畫連結：link-2026-08-28T02:23:00.000Z');
  });

  it('names a one-event file by its date only', () => {
    expect(calendarFile([later], place, () => null, '月偏食', new Date()).name).toBe('astro-20270302-月偏食.ics');
  });
});
