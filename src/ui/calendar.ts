// Calendar export of 事件查詢 and 對位搜尋 rows: one row or a whole list becomes an .ics file.
import { buildIcs, eventUid, type IcsEvent } from '../core/export/ics';
import { TW_OFFSET_MS } from '../core/time';

/** Where the events are seen: the observer of the list. */
export interface CalendarPlace {
  name: string;
  lat: number;
  lon: number;
}

export interface CalendarItem {
  /** Event kind; part of the UID. */
  kind: string;
  summary: string;
  start: Date;
  /** Equal to start for an instant. */
  end: Date;
  /** Description lines, in order. */
  details: string[];
  /** Time the row's own click goes to; the plan link in the description opens there. */
  pickTime: Date;
}

/** Most events in one 全部匯出 file. */
export const MAX_EXPORT = 500;

/** One calendar event; the UID depends only on the kind, summary, span and place, not on the description. */
export function toIcsEvent(item: CalendarItem, place: CalendarPlace, link: string | null): IcsEvent {
  if (!(item.end.getTime() >= item.start.getTime())) throw new Error(`${item.summary}: end is before start`);
  const lat = place.lat.toFixed(5);
  const lon = place.lon.toFixed(5);
  return {
    uid: eventUid([item.kind, item.summary, item.start.toISOString(), item.end.toISOString(), lat, lon]),
    summary: item.summary,
    start: item.start,
    end: item.end,
    location: `${place.name}（${lat}, ${lon}）`,
    geo: { lat: place.lat, lon: place.lon },
    description: [...item.details, `計畫連結：${link ?? '超過長度，未附上'}`].join('\n'),
  };
}

const itemKey = (i: CalendarItem) => [i.kind, i.summary, i.start.toISOString(), i.end.toISOString()].join('\u001f');

/** The items without repeats: rows of one event (an eclipse's phases) keep only the first. */
export function distinctItems(items: CalendarItem[]): CalendarItem[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = itemKey(i);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** One .ics file for the items, each with a plan link to the time its row's click goes to. */
export function calendarFile(items: CalendarItem[], place: CalendarPlace, linkAt: (t: Date) => string | null, label: string, now: Date): { name: string; text: string } {
  const list = distinctItems(items);
  const starts = list.map((i) => i.start.getTime());
  const name = calendarFileName(new Date(Math.min(...starts)), new Date(Math.max(...starts)), label);
  return { name, text: buildIcs(list.map((i) => toIcsEvent(i, place, linkAt(i.pickTime))), now) };
}

const ymd = (d: Date) => new Date(d.getTime() + TW_OFFSET_MS).toISOString().slice(0, 10).replaceAll('-', '');

/** astro-YYYYMMDD[-YYYYMMDD]-<label>.ics, dates in UTC+8; characters Windows does not allow become '-'. */
export function calendarFileName(first: Date, last: Date | null, label: string): string {
  const a = ymd(first);
  const b = last ? ymd(last) : a;
  return `astro-${a}${b === a ? '' : `-${b}`}-${label.replace(/[\\/:*?"<>|]/g, '-')}.ics`;
}

/** Saves text as a file through a temporary link, the same way as the KML export. */
export function downloadText(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
