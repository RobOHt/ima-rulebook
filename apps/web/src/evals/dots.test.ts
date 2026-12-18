import { describe, expect, it } from "vitest";
import type { PerDocument } from "../data/files.ts";
import { buildDots, groupDots, kindOfKey } from "./dots.ts";

const slots = { kind: true, subject: true, value: true, cmp: true, unit: true, denominator: null, timing: null, scope: true, key: true };

const docs: PerDocument[] = [
  {
    docId: "SJ-06",
    agreementId: "st-joe__fcm",
    gold: { effectiveFrom: "2019-08-23", guidelineEffect: "REPLACES_ALL", rules: 4 },
    found: { effectiveFrom: "2019-08-23", guidelineEffect: "REPLACES_ALL", rules: 4, disqualified: 0 },
    matched: [
      { goldKey: "BUCKET/EQUITY/MAX", foundKey: "BUCKET/EQUITY/MAX", strict: true, slots, goldSpan: [1, 5], foundSpan: [1, 5] },
      { goldKey: "TOP_N/ISSUER/5", foundKey: "BUCKET/OTHER:top-five/MAX", strict: false, slots: { ...slots, kind: false }, goldSpan: [6, 9], foundSpan: [6, 9] },
      { goldKey: "BUCKET/CASH_AND_EQUIVALENTS/MIN", foundKey: "BUCKET/CASH_AND_EQUIVALENTS/MIN", strict: true, slots, goldSpan: [10, 12], foundSpan: [10, 12] },
    ],
    missed: [{ key: "QUALITATIVE/no-margin", kind: "QUALITATIVE", importance: "MINOR", title: "No margin", span: [20, 30] }],
    extra: [{ key: "BUCKET/OTHER:x/MAX", kind: "BUCKET", title: "Extra bucket", span: [40, 44] }],
    costUsd: 0.1,
    durationMs: 1000,
  },
  {
    docId: "AT-01",
    agreementId: "athene__aem",
    gold: { effectiveFrom: "2014-04-01", guidelineEffect: "REPLACES_ALL", rules: 1 },
    found: { effectiveFrom: "2014-04-01", guidelineEffect: "REPLACES_ALL", rules: 1, disqualified: 0 },
    matched: [{ goldKey: "BUCKET/EQUITY/MAX", foundKey: "BUCKET/EQUITY/MAX", strict: true, slots, goldSpan: [1, 5], foundSpan: [1, 5] }],
    missed: [],
    extra: [],
    costUsd: 0.1,
    durationMs: 1000,
  },
];

const splitOf = (id: string) => (id === "athene__aem" ? "holdout" : "dev");

describe("eval dot grouping", () => {
  // Invariant: every answer key rule is one dot (matched or missed), every unpaired extracted rule is
  // one more, and a matched rule is grouped under the key's kind, not the extraction's. Defects caught:
  // counting a matched pair twice, losing misses, and filing a mis-kinded extraction under its own
  // kind, which would hide the error inside the wrong row.
  it("draws one dot per key rule plus extras, grouped by the key's kind", () => {
    const dots = buildDots(docs, splitOf);
    expect(dots).toHaveLength(3 + 1 + 1 + 1);
    const groups = groupDots(dots, "all");
    const bucket = groups.find((g) => g.kind === "BUCKET");
    expect(bucket?.counts).toEqual({ STRICT: 3, SLOT_ERRORS: 0, MISSED: 0, EXTRA: 1 });
    expect(bucket?.keyRules).toBe(3);
    expect(groups.find((g) => g.kind === "TOP_N_CONCENTRATION")?.counts.SLOT_ERRORS).toBe(1);
    expect(groups[0]?.kind).toBe("BUCKET");
    expect(bucket?.dots.map((d) => d.outcome)).toEqual(["STRICT", "STRICT", "STRICT", "EXTRA"]);
  });

  // Invariant: a split filter keeps only that split's documents. Defect caught: holdout dots leaking
  // into the dev view, which would mix tuned and untouched agreements.
  it("filters by split", () => {
    const dots = buildDots(docs, splitOf);
    const holdout = groupDots(dots, "holdout");
    expect(holdout.flatMap((g) => g.dots).map((d) => d.docId)).toEqual(["AT-01"]);
    expect(groupDots(dots, "dev").flatMap((g) => g.dots)).toHaveLength(5);
  });

  it("reads the kind from a canonical key", () => {
    expect(kindOfKey("CONCENTRATION/ISSUER/MAX@aem")).toBe("CONCENTRATION");
    expect(kindOfKey("TOP_N/ISSUER/10")).toBe("TOP_N_CONCENTRATION");
    expect(kindOfKey("NOT_A_KIND/X")).toBeNull();
  });
});
