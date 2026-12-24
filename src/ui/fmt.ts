// Small display helpers shared by the panels (Traditional Chinese, UTC+8).
import type { SkyState } from '../core/astro/night';
import { TW_OFFSET_MS, twNoonUtc } from '../core/time';

const DIRS = ['北', '北北東', '東北', '東北東', '東', '東南東', '東南', '南南東', '南', '南南西', '西南', '西南西', '西', '西北西', '西北', '北北西'];

export const fmtDeg = (x: number, digits = 1) => `${x.toFixed(digits)}°`;
export const fmtAz = (az: number) => `${az.toFixed(1)}°（${DIRS[Math.round((((az % 360) + 360) % 360) / 22.5) % 16]}）`;
export const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);
export const fmtElev = (m: number) => `${Math.round(m).toLocaleString('zh-TW')} m`;
export const fmtPct = (f: number) => `${Math.round(f * 100)}%`;

/** "HH:MM:SS" in UTC+8, rounded to the nearest second. */
export const fmtTwSec = (d: Date) => new Date(Math.round(d.getTime() / 1000) * 1000 + TW_OFFSET_MS).toISOString().slice(11, 19);

export const SKY_TEXT: Record<SkyState, string> = { day: '白天', twilight: '曙暮光', dark: '天文暗空' };

const DAY_MS = 86_400_000;
const HALF_DAY_MS = DAY_MS / 2;

/** 'YYYY-MM-DD' plus n days. */
export function addDays(twDate: string, n: number): string {
  const d = new Date(`${twDate}T00:00:00Z`);
  return new Date(d.getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

/** Inclusive list of dates from..to. */
export function dateList(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** 00:00 UTC+8 of a calendar date. */
export const twMidnight = (twDate: string) => new Date(`${twDate}T00:00:00+08:00`);

/** The timeline night (noon to noon UTC+8) holding t, and the minute offset from its noon. */
export function nightOf(t: Date): { date: string; minute: number } {
  const date = new Date(t.getTime() - HALF_DAY_MS + 8 * 3_600_000).toISOString().slice(0, 10);
  return { date, minute: Math.round((t.getTime() - twNoonUtc(date).getTime()) / 60_000) };
}

/** Lets the browser paint between chunks of a long computation. */
export const yieldToBrowser = () => new Promise<void>((r) => setTimeout(r, 0));
