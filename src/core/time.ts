// Time helpers. All computation uses UTC Date objects; display is fixed to UTC+8
// (Taiwan has no daylight saving time).

export const TW_OFFSET_MS = 28_800_000; // 8 h in ms
const DAY_MS = 86_400_000;
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

const pad = (n: number) => String(n).padStart(2, '0');

/** Shift so that the UTC getters return Taiwan wall-clock fields. */
function twFields(d: Date) {
  const s = new Date(d.getTime() + TW_OFFSET_MS);
  return {
    y: s.getUTCFullYear(),
    mo: s.getUTCMonth() + 1,
    d: s.getUTCDate(),
    h: s.getUTCHours(),
    mi: s.getUTCMinutes(),
    wd: s.getUTCDay(),
  };
}

/** Nearest whole minute (CWA almanac convention), applied before display. */
function roundToMinute(d: Date): Date {
  return new Date(Math.round(d.getTime() / 60_000) * 60_000);
}

/** e.g. "2027/05/02（日）03:04" in UTC+8, rounded to the nearest minute. */
export function formatTw(d: Date): string {
  const f = twFields(roundToMinute(d));
  return `${f.y}/${pad(f.mo)}/${pad(f.d)}（${WEEKDAYS[f.wd]}）${pad(f.h)}:${pad(f.mi)}`;
}

/** e.g. "03:04" in UTC+8, rounded to the nearest minute. */
export function formatTwTime(d: Date): string {
  const f = twFields(roundToMinute(d));
  return `${pad(f.h)}:${pad(f.mi)}`;
}

/** Taiwan calendar date "YYYY-MM-DD" of an instant. */
export function twDateString(d: Date): string {
  const f = twFields(d);
  return `${f.y}-${pad(f.mo)}-${pad(f.d)}`;
}

/** 12:00 UTC+8 of the given Taiwan date, as a UTC instant. */
export function twNoonUtc(twDate: string): Date {
  const [y, m, d] = twDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12) - TW_OFFSET_MS);
}

export function addMinutes(d: Date, min: number): Date {
  return new Date(d.getTime() + min * 60_000);
}

function dateToDayNumber(twDate: string): number {
  const [y, m, d] = twDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

function dayNumberToDate(n: number): string {
  const s = new Date(n * DAY_MS);
  return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`;
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isValidDate(twDate: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(twDate) && dayNumberToDate(dateToDayNumber(twDate)) === twDate;
}

/** Orders a date range and limits it to maxDays after `from`; null if either date is empty or invalid. */
export function clampDateRange(from: string, to: string, maxDays = 366): { from: string; to: string; clamped: boolean } | null {
  if (!isValidDate(from) || !isValidDate(to)) return null;
  let a = dateToDayNumber(from);
  let b = dateToDayNumber(to);
  if (b < a) [a, b] = [b, a];
  const clamped = b - a > maxDays;
  if (clamped) b = a + maxDays;
  return { from: dayNumberToDate(a), to: dayNumberToDate(b), clamped };
}
