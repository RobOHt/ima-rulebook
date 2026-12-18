// Calendar helpers on ISO dates (UTC, no time of day).

import type { IsoDate } from "../rulebook/schema.ts";

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`invalid date ${date}`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isWeekend(date: IsoDate): boolean {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

/** The date `count` business days after `date` (weekends skipped, holidays given explicitly). */
export function addBusinessDays(date: IsoDate, count: number, holidays: ReadonlySet<IsoDate> = new Set()): IsoDate {
  let current = date;
  let remaining = count;
  while (remaining > 0) {
    current = addDays(current, 1);
    if (!isWeekend(current) && !holidays.has(current)) remaining--;
  }
  return current;
}
