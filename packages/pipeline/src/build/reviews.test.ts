import { describe, expect, it } from "vitest";
import type { RuleSpec, StatedRule } from "@ima/core";
import { applyReviews, type Review } from "./reviews.ts";

const text = "Schedule B. Investment in any one issuer | 0% | 15%*** with percentages of Investment Account.";
const spec: RuleSpec = {
  kind: "CONCENTRATION", groupBy: "ISSUER", universe: "ALL_INVESTMENTS", exempt: [], denominator: "OTHER", denominatorDetail: "amount of funds",
  limit: { cmp: "LTE", value: "15", unit: "PERCENT" }, approvalAbove: "10",
};
const rule: StatedRule = { docId: "D", key: "CONCENTRATION/ISSUER/MAX", accountScope: null, title: "Issuer", spec, timing: "AT_PURCHASE", span: { docId: "D", start: 12, end: 45, exact: "x" }, thresholdSpan: null, flags: [] };
const facts = { guidelineEffect: "REPLACES_ALL" as const, effectiveFrom: "2014-04-21", effectiveTo: null };
const review = (change: Review["change"], quote = "percentages of Investment Account"): Review => ({ id: "R-001", docId: "D", reviewer: "Reviewer", reviewedOn: "2026-12-18", change, quote, reason: "because" });

describe("reviews", () => {
  // Invariant: a review changes exactly the slot it names and marks the rule as reviewed.
  // Defect caught: a denominator correction also altering the limit, or leaving no trace on the rule.
  it("sets one slot of one rule and flags it", () => {
    const { rules, applied } = applyReviews("D", text, facts, [rule], [review({ type: "RULE", ruleKey: rule.key, set: { denominator: "ACCOUNT_VALUE" } })]);
    expect(rules[0]?.spec).toEqual({ ...spec, denominator: "ACCOUNT_VALUE" });
    expect(rules[0]?.flags).toEqual(["REVIEWED:R-001"]);
    expect(applied[0]?.span.exact).toBe("percentages of Investment Account");
  });

  // Invariant: a review must cite words that are in the filing. Defect caught: a correction justified
  // by a quote the reviewer misremembered, published as if the document said it.
  it("refuses a review whose quote is not in the document", () => {
    expect(() => applyReviews("D", text, facts, [rule], [review({ type: "DOCUMENT", set: { effectiveTo: "2020-06-30" } }, "a sentence the filing never had")])).toThrow(/quote not found/);
  });

  // Invariant: a review never applies silently to nothing. Defect caught: a rerun renaming a rule key
  // and the correction quietly vanishing.
  it("refuses a review whose rule does not exist", () => {
    expect(() => applyReviews("D", text, facts, [rule], [review({ type: "RULE", ruleKey: "BUCKET/CASH_AND_EQUIVALENTS/MIN", set: { denominator: "ACCOUNT_VALUE" } })])).toThrow(/no rule/);
  });
});
