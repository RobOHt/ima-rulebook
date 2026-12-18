import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Provision, RuleVersion, evaluateRule, parsePortfolio, rulebookAsOf, type PortfolioSnapshot, type RuleEvaluation } from "@ima/core";
import { holdingsFiles, millions, snapshotIssues } from "./holdings.ts";

// The designed outcomes are read against the exported rulebook of the final run, the same files the
// web app and the MCP server serve.
const DATA = join(import.meta.dirname, "../../../../apps/web/public/data");
const files = holdingsFiles();

const Rulebook = z.object({ versions: z.array(RuleVersion), provisions: z.record(z.string(), z.array(Provision)) });
const rulebooks = new Map<string, z.infer<typeof Rulebook>>();
function rulebook(agreementId: string): z.infer<typeof Rulebook> {
  let found = rulebooks.get(agreementId);
  if (found === undefined) {
    found = Rulebook.parse(JSON.parse(readFileSync(join(DATA, "rulebook", `${agreementId}.json`), "utf8")));
    rulebooks.set(agreementId, found);
  }
  return found;
}

function snapshot(agreementId: string, asOf: string): PortfolioSnapshot {
  const input = files.find((f) => f.agreementId === agreementId)?.snapshots.find((s) => s.asOf === asOf);
  if (input === undefined) throw new Error(`no synthetic snapshot ${agreementId} ${asOf}`);
  const parsed = parsePortfolio(input);
  if (!parsed.ok) throw new Error(parsed.issues.join("; "));
  return parsed.portfolio;
}

/** The rule with `key` in force on `date` (as recorded on `knownAt` when given), judged against that date's snapshot. */
function judged(agreementId: string, key: string, date: string, knownAt?: string): { rule: RuleVersion; result: RuleEvaluation } {
  const rule = rulebookAsOf(rulebook(agreementId).versions, agreementId, date, knownAt).find((v) => v.key === key);
  if (rule === undefined) throw new Error(`${key} is not in force for ${agreementId} on ${date}`);
  return { rule, result: evaluateRule(rule.spec, rule.timing, snapshot(agreementId, date)) };
}

/** Every rule in force on the date whose scope is in `scopes`, judged against that date's snapshot. */
function judgedAll(agreementId: string, date: string, scopes: ReadonlyArray<string | null>, knownAt?: string): Array<{ rule: RuleVersion; result: RuleEvaluation }> {
  return rulebookAsOf(rulebook(agreementId).versions, agreementId, date, knownAt)
    .filter((rule) => scopes.includes(rule.accountScope))
    .map((rule) => ({ rule, result: evaluateRule(rule.spec, rule.timing, snapshot(agreementId, date)) }));
}

const contributorIds = (result: RuleEvaluation): string[] => result.contributors.map((c) => c.holdingId);

describe("synthetic holdings files", () => {
  // Invariant: every snapshot the web app and the MCP server read passes parsePortfolio, and each
  // scenario describes the snapshot beside it. Defect caught: a hand edit (a short without
  // shortPosition, a Treasury in CAD, a reused holding id) that makes both consumers reject the file.
  it("are valid portfolios whose scenarios line up with their snapshots", () => {
    expect(snapshotIssues(files)).toEqual([]);
    for (const f of files) {
      expect(f.scenarios.map((s) => s.asOf)).toEqual(f.snapshots.map((s) => s.asOf));
      for (const s of f.snapshots) expect(s.agreementId).toBe(f.agreementId);
    }
  });

  // Invariant: the served files are what the generator produces now. Defect caught: the generator
  // changes and nobody reruns it, so the demo and check_portfolio show stale holdings.
  it("match the files written to apps/web/public/data/holdings", () => {
    for (const f of files) {
      const written: unknown = JSON.parse(readFileSync(join(DATA, "holdings", `${f.agreementId}.json`), "utf8"));
      expect(written, `${f.agreementId}: rerun npx tsx packages/pipeline/src/export/holdings.ts`).toEqual(JSON.parse(JSON.stringify(f)));
    }
  });

  // Invariant: amounts are exact integer cents. Oracle: by hand, 1 million dollars is 10^8 cents.
  // Defect caught: a float conversion turning "0.1" or "152.5" into a value one cent off.
  it("convert millions of dollars to cents exactly", () => {
    expect(millions("0.1")).toBe("10000000");
    expect(millions("152.5")).toBe("15250000000");
    expect(millions("-14.0")).toBe("-1400000000");
    expect(millions("26800")).toBe("2680000000000");
  });
});

describe("St. Joe and Fairholme Capital Management", () => {
  // Invariant: the issuer limit in force on 2014-03-31 is the First Amendment's 10% (SJ-02), and
  // the Harbor Lane holding is 12.00% of the account ($30.0m of $250.0m). Defect caught: the
  // snapshot drifting under the limit, or the 2013 agreement's version answering for 2014.
  it("fails the 10% issuer limit on 2014-03-31 on the Harbor Lane holding alone", () => {
    const { rule, result } = judged("st-joe__fcm", "CONCENTRATION/ISSUER/MAX", "2014-03-31");
    expect(rule.docId).toBe("SJ-02");
    expect(result).toMatchObject({ status: "FAIL", measured: "12.00%", headroom: "-2.00 pp" });
    expect(contributorIds(result)).toEqual(["SYN-HLU-2024"]);
  });

  // Invariant: on 2014-06-30 the Harbor Lane holding (12.14%) sits between the Second Amendment's
  // 10% approval level and its 15% hard limit. The extraction recorded SJ-03's base as OTHER; the
  // published rulebook carries reviewer correction R-004 (corpus/reviews.json, quoting "% of
  // Investment Account*"), so the limit measures against account value and says it was reviewed.
  // Defect caught: the holding leaving the approval band, or the review silently not applied.
  it("needs approval on 2014-06-30 under the April 2014 limit, measured on the reviewed base", () => {
    const { rule, result } = judged("st-joe__fcm", "CONCENTRATION/ISSUER/MAX", "2014-06-30");
    expect(rule.docId).toBe("SJ-03");
    expect(rule.flags).toContain("REVIEWED:R-004");
    expect(result).toMatchObject({ status: "APPROVAL_REQUIRED", measured: "12.14%" });
  });

  // Invariant: the 2020 snapshot is inside every limit of the August 2019 schedule (SJ-06) that
  // governs the whole portfolio. Defect caught: a holding edit that puts equity over 25%, common
  // stock over $100m, cash under 25% or an issuer over 10% without anyone noticing.
  it("passes every whole portfolio rule of the 2019 schedule on 2020-06-30", () => {
    const results = judgedAll("st-joe__fcm", "2020-06-30", [null]);
    expect(results.length).toBe(8);
    for (const { rule, result } of results) expect(`${rule.docId} ${rule.key} ${result.status}`).toBe(`SJ-06 ${rule.key} PASS`);
  });

  // Invariant: under the 2021 Treasury only rule (SJ-07) a corporate bond still held shows as a
  // failure, and the result carries the engine's at purchase caveat. Defect caught: the caveat
  // dropped, so a snapshot reads as a breach the agreement does not define.
  it("flags the corporate bond under the Treasury only rule on 2021-06-30 with the at purchase caveat", () => {
    const { rule, result } = judged("st-joe__fcm", "ELIGIBILITY/ALLOW_ONLY", "2021-06-30");
    expect(rule.docId).toBe("SJ-07");
    expect(result.status).toBe("FAIL");
    expect(contributorIds(result)).toEqual(["SYN-HLU-2027"]);
    expect(result.assumptions.some((a) => a.includes("tested at purchase"))).toBe(true);
  });
});

describe("Fidelity & Guaranty Life and Blackstone ISG-I", () => {
  // Invariant: the downgraded Pinecairn holding is 0.52% of admitted assets on 2019-11-15, above the
  // 0.5% NAIC 4-6 single issuer limit both under current knowledge (FG-02, effective 2019-10-01)
  // and as the record stood that day (FG-01, because FG-02 was filed 2020-01-03). Defect caught: the
  // NAIC designation or the admitted assets figure edited so the story no longer fails.
  it("fails the NAIC 4-6 single issuer limit on 2019-11-15 under both knowledge views", () => {
    const current = judged("fgl__blackstone", "CONCENTRATION/ISSUER/MAX#7", "2019-11-15");
    const recorded = judged("fgl__blackstone", "CONCENTRATION/ISSUER/MAX#7", "2019-11-15", "2019-11-15");
    expect([current.rule.docId, recorded.rule.docId]).toEqual(["FG-02", "FG-01"]);
    for (const { result } of [current, recorded]) {
      expect(result).toMatchObject({ status: "FAIL", measured: "0.52%" });
      expect(contributorIds(result)).toEqual(["SYN-PCM-2026"]);
    }
  });

  // Invariant: the 2019 failure is the only one in the FGL story: the 2018 and 2025 snapshots fail
  // nothing the engine can measure. Defect caught: a stray failure (common stock over 0.5% of the
  // account, an unrated bond, Treasuries over 3% of admitted assets) burying the designed one.
  it("fails nothing measurable on 2018-06-30, 2019-11-15 apart from Pinecairn, and 2025-06-30", () => {
    const failing = (date: string, knownAt?: string) =>
      judgedAll("fgl__blackstone", date, [null], knownAt)
        .filter(({ result }) => result.status === "FAIL" || result.status === "APPROVAL_REQUIRED")
        .map(({ rule }) => rule.key);
    expect(failing("2018-06-30")).toEqual([]);
    expect(failing("2019-11-15")).toEqual(["CONCENTRATION/ISSUER/MAX#7"]);
    expect(failing("2025-06-30")).toEqual([]);
  });
});

describe("Athene and Apollo Emerging Markets (AEM)", () => {
  // Invariant: under Addendum One's BB- floor, which takes the second lowest of three ratings, the
  // Karoostone notes (B+, Ba3, B+) rate B+ and fail on 2016-12-30, while every bond passed on
  // 2016-06-30. Defect caught: a ratings edit under which the convention no longer decides, or a
  // second holding failing so the downgrade is not the story.
  it("passes the BB- floor on 2016-06-30 and fails it on 2016-12-30 on Karoostone alone", () => {
    const before = judged("athene__aem", "RATING_FLOOR/FIXED_INCOME", "2016-06-30");
    const after = judged("athene__aem", "RATING_FLOOR/FIXED_INCOME", "2016-12-30");
    expect(after.rule.docId).toBe("AT-02");
    expect(after.rule.spec).toMatchObject({ kind: "RATING_FLOOR", minimum: "BB-", policy: { combine: "SECOND_LOWEST" } });
    expect(before.result.status).toBe("PASS");
    expect(after.result).toMatchObject({ status: "FAIL", measured: "B+" });
    expect(contributorIds(after.result)).toEqual(["SYN-KPH-2025"]);
  });

  // Invariant: the Addendum states the cure the demo shows beside the failure: 45 business days from
  // knowledge of passive noncompliance. Defect caught: the provision missing from the rulebook export,
  // so the failure is shown without its remedy.
  it("states a 45 business day cure from knowledge in Addendum One", () => {
    expect(rulebook("athene__aem").provisions["AT-02"]?.filter((p) => p.kind === "CURE")).toEqual([
      expect.objectContaining({ appliesTo: "ALL_GUIDELINES", days: 45, dayType: "BUSINESS", anchor: "DISCOVERY" }),
    ]);
  });

  // Invariant: the Addendum's percentages are of the $1 billion AEM Allocation, so the snapshots
  // carry it and the allocation based limits measure. Defect caught: fixedAllocationCents dropped,
  // turning every Addendum limit NOT_EVALUABLE.
  it("measures the Addendum limits against the $1 billion allocation", () => {
    const { result } = judged("athene__aem", "BUCKET/BELOW_INVESTMENT_GRADE/MAX", "2016-12-30");
    expect(result).toMatchObject({ status: "PASS", measured: "2.40%", denominatorCents: 100_000_000_000n });
  });
});

describe("Greenlight Re and DME Advisors", () => {
  // Invariant: on 2019-09-30 Greenlight Re's portfolio holds 45.00% in cash and cash equivalents,
  // under the 50% floor of the June 2019 letter (GL-11), while its borrowings sit inside the 15%
  // limit. Defect caught: the cash balance or the money fund moved so the floor no longer fails,
  // or borrowingsCents dropped so the leverage rule goes NOT_EVALUABLE.
  it("fails the temporary 50% cash floor on 2019-09-30 and passes the borrowings limit", () => {
    const floor = judged("greenlight__dme", "BUCKET/CASH_AND_EQUIVALENTS/MIN@greenlight-re", "2019-09-30");
    expect(floor.rule.docId).toBe("GL-11");
    expect(floor.result).toMatchObject({ status: "FAIL", measured: "45.00%" });
    expect(judged("greenlight__dme", "LEVERAGE/BORROWINGS/MAX@greenlight-re", "2019-09-30").result).toMatchObject({ status: "PASS", measured: "4.00%" });
  });

  // Invariant: the August 2020 surplus cap (GL-13) measures against the GLRE surplus the snapshot
  // carries and passes. Defect caught: clientSurplusCents dropped, so the cap is NOT_EVALUABLE.
  it("passes the 50% of surplus cap on 2020-09-30", () => {
    const { rule, result } = judged("greenlight__dme", "BUCKET/ALL_INVESTMENTS/MAX", "2020-09-30");
    expect(rule.docId).toBe("GL-13");
    expect(result).toMatchObject({ status: "PASS", denominatorCents: 47_000_000_000n });
  });
});
