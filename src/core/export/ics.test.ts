import ICAL from 'ical.js';
import { describe, expect, it } from 'vitest';
import { buildIcs, escapeText, eventUid, foldLine, icsUtc, type IcsEvent } from './ics';

const enc = new TextEncoder();
const strict = new TextDecoder('utf-8', { fatal: true });
const event = (over: Partial<IcsEvent> = {}): IcsEvent => ({
  uid: eventUid(['sunrise', '日出', '2026-12-11T22:44:21Z']),
  summary: '日出',
  start: new Date('2026-12-11T22:44:21Z'),
  end: new Date('2026-12-11T22:44:21Z'),
  location: '昆陽停車場（24.12150, 121.27370）',
  geo: { lat: 24.1215, lon: 121.2737 },
  description: '方位 115.3°（東南東）\n地形遮蔽後：06:44:21 出現',
  ...over,
});

describe('icsUtc', () => {
  it('writes UTC as YYYYMMDDTHHMMSSZ, rounded to the second', () => {
    expect(icsUtc(new Date('2026-12-11T14:04:05.600Z'))).toBe('20261211T140406Z');
    expect(icsUtc(new Date('2026-12-31T23:59:59.500Z'))).toBe('20270101T000000Z');
  });
});

describe('escapeText', () => {
  it('escapes backslash, semicolon, comma and newline, and drops carriage returns', () => {
    expect(escapeText('a\\b;c,d\ne\r\nf')).toBe('a\\\\b\\;c\\,d\\ne\\nf');
  });
});

describe('foldLine', () => {
  it('keeps every line within 75 octets without cutting a UTF-8 character, and unfolds to the original', () => {
    for (const prefix of ['SUMMARY:', 'SUMMARY:x', 'SUMMARY:xy']) {
      const line = prefix + '銀河中心對齊合歡山東峰'.repeat(10);
      const folded = foldLine(line);
      const physical = folded.split('\r\n');
      expect(physical.length).toBeGreaterThan(1);
      physical.forEach((p, i) => {
        expect(enc.encode(p).length).toBeLessThanOrEqual(75);
        if (i > 0) expect(p.startsWith(' ')).toBe(true);
        expect(() => strict.decode(enc.encode(p))).not.toThrow();
      });
      expect(folded.replace(/\r\n /g, '')).toBe(line);
    }
  });

  it('leaves a short line alone', () => {
    expect(foldLine('SUMMARY:日出')).toBe('SUMMARY:日出');
  });
});

describe('eventUid', () => {
  it('is the same for the same event and different when any part differs', () => {
    expect(eventUid(['a', 'b'])).toBe(eventUid(['a', 'b']));
    expect(eventUid(['a', 'b'])).not.toBe(eventUid(['a', 'c']));
    expect(eventUid(['ab', 'c'])).not.toBe(eventUid(['a', 'bc']));
    expect(eventUid(['a'])).toMatch(/^astro-[0-9a-f]{8}@taiwan-astro-planner$/);
  });
});

describe('buildIcs', () => {
  const stamp = new Date('2026-12-11T03:00:00Z');

  it('uses CRLF only, ends with CRLF, has no VALARM, and drops a repeated UID', () => {
    const text = buildIcs([event(), event(), event({ uid: 'other@x', summary: '日落' })], stamp);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(text).not.toContain('VALARM');
    expect(text).toContain('PRODID:-//Taiwan Astro Photo Planner//ZH-TW');
    expect(text).toContain('DTSTAMP:20261211T030000Z');
  });

  it('reads back with ical.js: text, times in UTC and position', () => {
    const tricky = event({
      summary: '銀河中心對齊合歡山東峰, 測試; 反斜線\\ 與很長的名稱'.repeat(3),
      start: new Date('2026-12-20T11:30:00Z'),
      end: new Date('2026-12-20T13:05:30Z'),
      description: '第一行，含逗號, 分號; 反斜線\\\n第二行\n計畫連結：http://localhost:5173/#v=1&date=2026-12-20&min=630',
    });
    const comp = new ICAL.Component(ICAL.parse(buildIcs([tricky], stamp)));
    const [vevent] = comp.getAllSubcomponents('vevent');
    const ev = new ICAL.Event(vevent);
    expect(ev.uid).toBe(tricky.uid);
    expect(ev.summary).toBe(tricky.summary);
    expect(ev.location).toBe(tricky.location);
    expect(ev.description).toBe(tricky.description);
    expect(ev.startDate.toJSDate().toISOString()).toBe('2026-12-20T11:30:00.000Z');
    expect(ev.endDate.toJSDate().toISOString()).toBe('2026-12-20T13:05:30.000Z');
    expect(ev.startDate.zone?.tzid).toBe('UTC');
    expect(vevent.getFirstPropertyValue('geo')).toEqual([24.1215, 121.2737]);
  });
});
