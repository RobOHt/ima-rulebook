// Highlight layers over a long text, as a flat list of segments.
//
// A 190,000 character filing is rendered as runs of plain text between highlight boundaries, so the
// browser lays out a few hundred inline elements instead of one element per character or per rule.
// Every mark is cut at every boundary, so each segment is covered by a fixed set of marks.

import type { Span } from "@ima/core";

export type Layer = "rule" | "key" | "effective" | "threshold" | "focus";

export interface Mark {
  readonly layer: Layer;
  readonly start: number;
  readonly end: number;
  /** Shown as a tooltip on the text it covers. */
  readonly label?: string;
}

export interface Segment {
  readonly start: number;
  readonly end: number;
  readonly layers: ReadonlySet<Layer>;
  /** A key mark begins or ends exactly here, so the dashed outline gets its side edges. */
  readonly keyStart: boolean;
  readonly keyEnd: boolean;
  readonly labels: readonly string[];
}

/**
 * Segments covering [0, length) in order, with no gaps and no overlaps. `extraCuts` adds boundaries
 * that no mark needs, such as the starts of the blocks the text is rendered in.
 */
export function segment(length: number, marks: readonly Mark[], extraCuts: readonly number[] = []): Segment[] {
  const clean = marks
    .map((m) => ({ ...m, start: Math.max(0, Math.min(length, m.start)), end: Math.max(0, Math.min(length, m.end)) }))
    .filter((m) => m.end > m.start);
  const extra = extraCuts.filter((c) => c > 0 && c < length);
  const cuts = [...new Set([0, length, ...extra, ...clean.flatMap((m) => [m.start, m.end])])].sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const start = cuts[i] as number;
    const end = cuts[i + 1] as number;
    const covering = clean.filter((m) => m.start <= start && m.end >= end);
    const keys = covering.filter((m) => m.layer === "key");
    segments.push({
      start,
      end,
      layers: new Set(covering.map((m) => m.layer)),
      keyStart: keys.some((m) => m.start === start),
      keyEnd: keys.some((m) => m.end === end),
      labels: [...new Set(covering.flatMap((m) => (m.label === undefined ? [] : [m.label])))],
    });
  }
  return segments;
}

/**
 * Where to start each block of a long text: at a paragraph break after roughly `target` characters,
 * or at a line break when a stretch has no paragraph break. Blocks let the browser lay out and paint
 * only the part of a long filing on screen.
 */
export function blockStarts(text: string, target = 2500): number[] {
  const starts: number[] = [];
  let from = 0;
  while (from + target < text.length) {
    const paragraph = text.indexOf("\n\n", from + target);
    const line = text.indexOf("\n", from + target);
    const at = paragraph !== -1 && paragraph < from + 3 * target ? paragraph + 2 : line !== -1 ? line + 1 : -1;
    if (at === -1 || at >= text.length) break;
    starts.push(at);
    from = at;
  }
  return starts;
}

/**
 * Where the threshold words sit inside a quoted clause, as offsets into the quote. The threshold span
 * is normally inside the clause; when it is not, its words are looked up in the quote; when they are
 * not there either, null, and the quote is shown without a threshold highlight.
 */
export function thresholdWithin(span: Span, threshold: Span | null): readonly [number, number] | null {
  if (threshold === null) return null;
  if (threshold.docId === span.docId && threshold.start >= span.start && threshold.end <= span.end) {
    return [threshold.start - span.start, threshold.end - span.start];
  }
  const at = span.exact.indexOf(threshold.exact);
  return at === -1 ? null : [at, at + threshold.exact.length];
}

/** "start-end" from a link, or null when it does not describe a range inside the text. */
export function parseSpanParam(value: string | null, length: number): { start: number; end: number } | null {
  if (value === null) return null;
  const match = /^(\d+)-(\d+)$/.exec(value);
  if (match === null) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  return start < end && end <= length ? { start, end } : null;
}
