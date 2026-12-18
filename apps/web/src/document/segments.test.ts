import { describe, expect, it } from "vitest";
import { parseSpanParam, segment, thresholdWithin, type Mark } from "./segments.ts";

describe("document highlight segments", () => {
  // Invariant: the segments partition the text exactly, and each mark covers precisely the segments
  // inside its own range. Defects caught: a dropped or duplicated character at a boundary (the
  // rendered filing would no longer match its SHA-256), and a highlight bleeding past its quote.
  it("partitions the text and keeps every mark exact", () => {
    const length = 100;
    const marks: Mark[] = [
      { layer: "rule", start: 10, end: 60, label: "Issuer limit" },
      { layer: "threshold", start: 30, end: 40 },
      { layer: "key", start: 20, end: 70 },
      { layer: "effective", start: 90, end: 140 },
      { layer: "rule", start: 50, end: 50 },
    ];
    const segments = segment(length, marks);
    expect(segments[0]?.start).toBe(0);
    expect(segments.at(-1)?.end).toBe(length);
    for (let i = 1; i < segments.length; i++) expect(segments[i]?.start).toBe(segments[i - 1]?.end);
    for (const mark of marks.filter((m) => m.end > m.start)) {
      const covered = segments.filter((s) => s.layers.has(mark.layer) && s.start >= mark.start && s.end <= Math.min(mark.end, length));
      const total = covered.reduce((n, s) => n + (s.end - s.start), 0);
      expect(total).toBe(Math.min(mark.end, length) - mark.start);
    }
    const threshold = segments.find((s) => s.layers.has("threshold"));
    expect(threshold).toMatchObject({ start: 30, end: 40 });
    expect(threshold?.labels).toEqual(["Issuer limit"]);
  });

  // Invariant: a dashed key outline gets its left edge only where a key quote starts and its right edge
  // only where it ends. Defect caught: edges drawn at every internal cut, which draws boxes inside a quote.
  it("marks the outer edges of answer key quotes only", () => {
    const segments = segment(50, [
      { layer: "key", start: 5, end: 40 },
      { layer: "threshold", start: 10, end: 20 },
    ]);
    const keyed = segments.filter((s) => s.layers.has("key"));
    expect(keyed.map((s) => [s.keyStart, s.keyEnd])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);
  });

  // Invariant: threshold words are placed inside the clause by offset, or found by their words, or
  // not highlighted at all. Defect caught: highlighting the wrong words when the threshold span lies
  // outside the quoted clause.
  it("places threshold words inside a quote", () => {
    const span = { docId: "D", start: 100, end: 150, exact: "no more than 15% of the account in any one issuer" };
    expect(thresholdWithin(span, { docId: "D", start: 100, end: 116, exact: "no more than 15%" })).toEqual([0, 16]);
    expect(thresholdWithin(span, { docId: "D", start: 400, end: 403, exact: "15%" })).toEqual([13, 16]);
    expect(thresholdWithin(span, { docId: "D", start: 400, end: 403, exact: "25%" })).toBeNull();
    expect(thresholdWithin(span, null)).toBeNull();
  });

  it("reads span links only when they fit the text", () => {
    expect(parseSpanParam("46327-46418", 48504)).toEqual({ start: 46327, end: 46418 });
    expect(parseSpanParam("46418-46327", 48504)).toBeNull();
    expect(parseSpanParam("1-99999", 48504)).toBeNull();
    expect(parseSpanParam(null, 10)).toBeNull();
  });
});
