// Layout for the instrument timeline: a date scale, lanes that keep markers apart, and year ticks.

import type { IsoDate } from "@ima/core";
import { dayNumber, fromDayNumber } from "../lib/dates.ts";

export interface Scale {
  readonly x: (date: IsoDate) => number;
  readonly date: (x: number) => IsoDate;
  readonly from: IsoDate;
  readonly to: IsoDate;
}

/** A linear scale from dates to pixels over [x0, x1]. */
export function dateScale(from: IsoDate, to: IsoDate, x0: number, x1: number): Scale {
  const d0 = dayNumber(from);
  const d1 = Math.max(d0 + 1, dayNumber(to));
  const k = (x1 - x0) / (d1 - d0);
  return {
    x: (date) => x0 + (dayNumber(date) - d0) * k,
    date: (x) => fromDayNumber(d0 + (Math.min(Math.max(x, x0), x1) - x0) / k),
    from,
    to,
  };
}

/**
 * Lane for each interval, lowest first, so that intervals in one lane never overlap. Intervals are
 * placed in order of their start; the result is indexed like the input.
 */
export function assignLanes(intervals: ReadonlyArray<{ readonly start: number; readonly end: number }>, gap = 6): number[] {
  const order = intervals.map((_, i) => i).sort((a, b) => (intervals[a]?.start ?? 0) - (intervals[b]?.start ?? 0) || a - b);
  const laneEnds: number[] = [];
  const lanes = new Array<number>(intervals.length).fill(0);
  for (const i of order) {
    const { start, end } = intervals[i] as { start: number; end: number };
    let lane = laneEnds.findIndex((laneEnd) => laneEnd + gap <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else laneEnds[lane] = end;
    lanes[i] = lane;
  }
  return lanes;
}

/** January 1 ticks, thinned so labels stay at least `minSpacing` pixels apart. */
export function yearTicks(scale: Scale, minSpacing = 44): Array<{ date: IsoDate; label: string; x: number }> {
  const first = Number(scale.from.slice(0, 4)) + 1;
  const last = Number(scale.to.slice(0, 4));
  const all = [];
  for (let year = first; year <= last; year++) {
    const date = `${String(year).padStart(4, "0")}-01-01`;
    all.push({ date, label: String(year), x: scale.x(date) });
  }
  const perYear = all.length >= 2 ? (all[1]?.x ?? 0) - (all[0]?.x ?? 0) : Infinity;
  const step = perYear >= minSpacing ? 1 : Math.ceil(minSpacing / Math.max(1, perYear));
  return all.filter((t) => Number(t.label) % step === 0);
}
