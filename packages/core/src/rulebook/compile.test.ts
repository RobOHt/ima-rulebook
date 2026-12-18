import { describe, expect, it } from "vitest";
import { rulebookAsOf } from "./asof.ts";
import { compile, type CompileDocument } from "./compile.ts";
import type { RuleSpec, StatedRule } from "./schema.ts";

// Helpers build stated rules the way validation emits them; only key, spec and docId matter here.
const issuerLimit = (docId: string, percent: string): StatedRule => {
  const spec: RuleSpec = {
    kind: "CONCENTRATION", groupBy: "ISSUER", universe: "ALL_INVESTMENTS", exempt: [], denominator: "ACCOUNT_VALUE",
    denominatorDetail: null, limit: { cmp: "LTE", value: percent, unit: "PERCENT" }, approvalAbove: null,
  };
  return stated(docId, "CONCENTRATION/ISSUER/ALL_INVESTMENTS/MAX", spec);
};
const bucket = (docId: string, subject: "BELOW_INVESTMENT_GRADE" | "CASH_AND_EQUIVALENTS", cmp: "LTE" | "GTE", percent: string): StatedRule => {
  const spec: RuleSpec = { kind: "BUCKET", subject, subjectDetail: null, denominator: "ACCOUNT_VALUE", denominatorDetail: null, limit: { cmp, value: percent, unit: "PERCENT" } };
  return stated(docId, `BUCKET/${subject}/${cmp === "LTE" ? "MAX" : "MIN"}`, spec);
};
function stated(docId: string, key: string, spec: RuleSpec): StatedRule {
  return { docId, key, accountScope: null, title: key, spec, timing: "UNSTATED", span: { docId, start: 0, end: 1, exact: "x" }, thresholdSpan: null, flags: [] };
}
const limitOf = (v: { spec: RuleSpec }): string | null => ("limit" in v.spec ? v.spec.limit.value : null);
const doc = (id: string, effectiveFrom: string, filedOn: string, effect: CompileDocument["effect"], effectiveTo: string | null = null): CompileDocument =>
  ({ id, agreementId: "A", effectiveFrom, effectiveTo, filedOn, effect });

describe("bitemporal compile, against a scenario checked independently in SQLite with append only triggers", () => {
  // IMA effective 1 Jan 2024 (recorded 2 Jan 2024) with a 5% issuer limit and a 5% below investment
  // grade bucket; Amendment No. 1 raises the issuer limit to 7% from 1 Apr 2025 (recorded 12 Mar 2025);
  // an A&R effective as of 1 Oct 2025, recorded 5 Jan 2026, sets 6% and does not restate the bucket.
  const documents = [
    doc("IMA", "2024-01-01", "2024-01-02", "REPLACES_ALL"),
    doc("AMD1", "2025-04-01", "2025-03-12", "AMENDS_LISTED"),
    doc("AR", "2025-10-01", "2026-01-05", "REPLACES_ALL"),
  ];
  const rules = [issuerLimit("IMA", "5"), bucket("IMA", "BELOW_INVESTMENT_GRADE", "LTE", "5"), issuerLimit("AMD1", "7"), issuerLimit("AR", "6")];
  const { versions } = compile(documents, rules);
  const issuer = (date: string, knownAt?: string) => rulebookAsOf(versions, "A", date, knownAt).filter((v) => v.key.startsWith("CONCENTRATION"));

  // Invariant: a retroactive restatement governs dates before it was recorded, under current knowledge.
  // Defect caught: valid time taken from the filing date instead of the stated effective date.
  it("answers 6% for 15 Nov 2025 under current knowledge", () => {
    expect(issuer("2025-11-15").map(limitOf)).toEqual(["6"]);
  });

  // Invariant: earlier beliefs stay queryable. Defect caught: overwriting history in place.
  it("answers 7% for 15 Nov 2025 as the record stood on 1 Dec 2025", () => {
    expect(issuer("2025-11-15", "2025-12-01").map(limitOf)).toEqual(["7"]);
  });

  it("answers 5% for 1 May 2025 as the record stood on 11 Mar 2025, before the amendment was recorded", () => {
    expect(issuer("2025-05-01", "2025-03-11").map(limitOf)).toEqual(["5"]);
  });

  // Invariant: periods are closed open. Defect caught: an off by one at the amendment boundary.
  it("switches from 5% to 7% exactly on the amendment's effective date", () => {
    expect(issuer("2025-03-31").map(limitOf)).toEqual(["5"]);
    expect(issuer("2025-04-01").map(limitOf)).toEqual(["7"]);
  });

  // Invariant: a restatement ends every rule it does not restate. Defect caught: dropped rules surviving.
  it("ends the bucket the restatement omits, while earlier beliefs still show it", () => {
    expect(rulebookAsOf(versions, "A", "2025-09-30").map((v) => v.key)).toContain("BUCKET/BELOW_INVESTMENT_GRADE/MAX");
    expect(rulebookAsOf(versions, "A", "2025-10-01").map((v) => v.key)).not.toContain("BUCKET/BELOW_INVESTMENT_GRADE/MAX");
    expect(rulebookAsOf(versions, "A", "2025-11-15", "2025-12-01").map((v) => v.key)).toContain("BUCKET/BELOW_INVESTMENT_GRADE/MAX");
  });

  // Invariant: current belief never holds two versions of one rule on one date.
  it("never returns two versions of the same rule for one date and belief", () => {
    for (const date of ["2024-06-01", "2025-04-01", "2025-09-30", "2025-10-01", "2026-06-01"]) {
      for (const knownAt of [undefined, "2025-03-11", "2025-12-01", "2026-01-05"]) {
        const keys = rulebookAsOf(versions, "A", date, knownAt).map((v) => v.key);
        expect(new Set(keys).size).toBe(keys.length);
      }
    }
  });
});

describe("temporary instruments", () => {
  // A side letter imposes a 50% cash floor from 1 Jun to 31 Dec 2019 inclusive over a standing 25% floor.
  const documents = [doc("BASE", "2018-01-01", "2018-01-05", "REPLACES_ALL"), doc("LETTER", "2019-06-01", "2019-08-05", "ADDS_TEMPORARY", "2019-12-31")];
  const rules = [bucket("BASE", "CASH_AND_EQUIVALENTS", "GTE", "25"), bucket("LETTER", "CASH_AND_EQUIVALENTS", "GTE", "50")];
  const { versions } = compile(documents, rules);
  const cash = (date: string) => rulebookAsOf(versions, "A", date).map(limitOf);

  // Invariant: a stated period end is inclusive, and the displaced rule resumes the next day.
  // Defect caught: treating "to December 31" as exclusive, or losing the standing rule for good.
  it("applies the letter through 31 Dec 2019 and restores 25% on 1 Jan 2020", () => {
    expect(cash("2019-05-31")).toEqual(["25"]);
    expect(cash("2019-06-01")).toEqual(["50"]);
    expect(cash("2019-12-31")).toEqual(["50"]);
    expect(cash("2020-01-01")).toEqual(["25"]);
  });

  // Invariant: when a second temporary instrument replaces the first (Greenlight's December 2019
  // letter replacing the June letter), the first never comes back, and the standing rule governs once
  // the second ends. Defect caught: the first letter's floor reopening with no end date.
  it("restores the standing rule, not the first letter, after a replacing letter ends", () => {
    const { versions: chained } = compile(
      [...documents, doc("LETTER2", "2019-12-27", "2020-02-27", "ADDS_TEMPORARY", "2020-06-30")],
      [...rules, bucket("LETTER2", "CASH_AND_EQUIVALENTS", "GTE", "40")],
    );
    const at = (date: string) => rulebookAsOf(chained, "A", date).map((v) => `${limitOf(v)}:${v.docId}`);
    expect(at("2019-12-26")).toEqual(["50:LETTER"]);
    expect(at("2019-12-27")).toEqual(["40:LETTER2"]);
    expect(at("2020-01-15")).toEqual(["40:LETTER2"]);
    expect(at("2020-06-30")).toEqual(["40:LETTER2"]);
    expect(at("2020-07-01")).toEqual(["25:BASE"]);
  });

  // Invariant: a full restatement during a temporary period cancels the displaced rule's return.
  // Defect caught: the old floor reappearing after the letter ends although a restatement dropped it.
  it("does not restore a rule that a later restatement dropped", () => {
    const withRestatement = compile(
      [...documents, doc("AR", "2019-09-01", "2019-09-10", "REPLACES_ALL")],
      [...rules, issuerLimit("AR", "10")],
    ).versions;
    expect(rulebookAsOf(withRestatement, "A", "2020-02-01").map((v) => v.key)).toEqual(["CONCENTRATION/ISSUER/ALL_INVESTMENTS/MAX"]);
  });
});
