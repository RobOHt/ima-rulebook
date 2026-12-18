// Calendar dates as YYYY-MM-DD strings (UTC, no time of day), formatted for reading.

import { OPEN_DATE, addDays, type IsoDate } from "@ima/core";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** True for a real calendar date written YYYY-MM-DD; "2021-02-30" is false. */
export function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function parts(date: IsoDate): { year: number; month: number; day: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) };
}

/** "30 June 2020". */
export function longDate(date: IsoDate): string {
  const { year, month, day } = parts(date);
  return `${day} ${MONTHS[month - 1] ?? "?"} ${year}`;
}

/** "30 Jun 2020". */
export function shortDate(date: IsoDate): string {
  const { year, month, day } = parts(date);
  return `${day} ${(MONTHS[month - 1] ?? "?").slice(0, 3)} ${year}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/**
 * The same day `months` calendar months away, clamped to the end of a shorter month, so six months
 * before 31 August is 29 February in a leap year rather than spilling into March.
 */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const { year, month, day } = parts(date);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  return `${pad(y, 4)}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
}

/** The local calendar date of a moment, which is what a reader means by "today". */
export function localIsoDate(moment: Date): IsoDate {
  return `${pad(moment.getFullYear(), 4)}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
}

/** Day number since 1970-01-01, for scales. */
export function dayNumber(date: IsoDate): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

export function fromDayNumber(day: number): IsoDate {
  return new Date(Math.round(day) * 86_400_000).toISOString().slice(0, 10);
}

export const isOpen = (date: IsoDate): boolean => date === OPEN_DATE;

/** The last day of a closed open period ending at `end`, or null when the period has no end. */
export function lastDay(end: IsoDate): IsoDate | null {
  return isOpen(end) ? null : addDays(end, -1);
}

/** "23 Aug 2019 to 22 Feb 2021" or "since 23 Aug 2019" for a closed open period. */
export function periodLabel(from: IsoDate, to: IsoDate): string {
  const last = lastDay(to);
  return last === null ? `since ${shortDate(from)}` : `${shortDate(from)} to ${shortDate(last)}`;
}

export const minDate = (a: IsoDate, b: IsoDate): IsoDate => (a < b ? a : b);
export const maxDate = (a: IsoDate, b: IsoDate): IsoDate => (a > b ? a : b);
