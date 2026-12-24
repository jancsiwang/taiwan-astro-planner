// iCalendar (.ics, RFC 5545) for exported events: UTC times, escaped text, lines folded at
// 75 octets without splitting a UTF-8 character, CRLF line ends, no alarms.

export interface IcsEvent {
  uid: string;
  summary: string;
  start: Date;
  /** Equal to start for an instant. */
  end: Date;
  location: string;
  geo: { lat: number; lon: number };
  description: string;
}

const CRLF = '\r\n';
/** Longest line in octets, excluding the line break (RFC 5545 3.1). */
const MAX_OCTETS = 75;
const encoder = new TextEncoder();
const pad = (n: number) => String(n).padStart(2, '0');

/** YYYYMMDDTHHMMSSZ, rounded to the nearest second. */
export function icsUtc(d: Date): string {
  const t = new Date(Math.round(d.getTime() / 1000) * 1000);
  return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}Z`;
}

/** TEXT value escaping (RFC 5545 3.3.11): backslash, semicolon, comma, and line breaks as \n. */
export function escapeText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\n/g, '\\n')
    .replace(/\r/g, '');
}

/** Folds a content line into lines of at most 75 octets; continuation lines start with one space. */
export function foldLine(line: string): string {
  const out: string[] = [];
  let cur = '';
  let octets = 0;
  for (const ch of line) {
    const n = encoder.encode(ch).length;
    if (octets + n > MAX_OCTETS) {
      out.push(cur);
      cur = ' ';
      octets = 1;
    }
    cur += ch;
    octets += n;
  }
  out.push(cur);
  return out.join(CRLF);
}

/** A UID that depends only on the given parts: the same event exported again gets the same UID. */
export function eventUid(parts: string[]): string {
  // FNV-1a, 32 bit, over the UTF-8 bytes; parts are separated by a unit separator so ['ab','c'] ≠ ['a','bc'].
  let h = 0x811c9dc5;
  for (const b of encoder.encode(parts.join('\u001f'))) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `astro-${h.toString(16).padStart(8, '0')}@taiwan-astro-planner`;
}

/** One calendar with the events in order; an event whose UID already appeared is left out. */
export function buildIcs(events: IcsEvent[], dtstamp: Date): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Taiwan Astro Photo Planner//ZH-TW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  const seen = new Set<string>();
  for (const e of events) {
    if (seen.has(e.uid)) continue;
    seen.add(e.uid);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeText(e.uid)}`,
      `DTSTAMP:${icsUtc(dtstamp)}`,
      `DTSTART:${icsUtc(e.start)}`,
      `DTEND:${icsUtc(e.end)}`,
      `SUMMARY:${escapeText(e.summary)}`,
      `LOCATION:${escapeText(e.location)}`,
      `GEO:${e.geo.lat.toFixed(5)};${e.geo.lon.toFixed(5)}`,
      `DESCRIPTION:${escapeText(e.description)}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}
