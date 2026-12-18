import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  Denominator,
  GroupBy,
  RatingPolicy,
  RatingSymbol,
  Subject,
  type Limit,
  type Provision,
  type RuleSpec,
  type Timing,
} from "../rulebook/schema.ts";
import { addDays } from "../time/dates.ts";
import { deadline } from "./clock.ts";
import { evaluateRule, type RuleEvaluation } from "./evaluate.ts";
import { AssetClass, PortfolioSnapshot, type PortfolioSnapshotInput } from "./portfolio.ts";
import { MoodysSymbol } from "./ratings.ts";

type HoldingInput = PortfolioSnapshotInput["holdings"][number];
type LimitedRule = Extract<RuleSpec, { limit: Limit }>;
type Unit = Limit["unit"];

const AS_OF = "2026-03-02";

function holding(fields: Pick<HoldingInput, "id" | "issuerId" | "assetClass" | "marketValueCents"> & Partial<HoldingInput>): HoldingInput {
  return { name: fields.id, issuerName: fields.issuerId, issueId: `${fields.issuerId}-1`, currency: "USD", ratings: {}, ...fields };
}

function snapshot(holdings: HoldingInput[], cashCents: string, extra: Partial<PortfolioSnapshotInput> = {}): PortfolioSnapshot {
  return PortfolioSnapshot.parse({ agreementId: "TEST", asOf: AS_OF, baseCurrency: "USD", baseCountry: "US", holdings, cashCents, externals: {}, ...extra });
}

/** "No more than x% of the account in any one issuer, except US government and agency securities." */
const issuerLimit = (cmp: Limit["cmp"], value: string, denominator: Denominator = "ACCOUNT_VALUE"): RuleSpec => ({
  kind: "CONCENTRATION",
  groupBy: "ISSUER",
  universe: "ALL_INVESTMENTS",
  exempt: ["US_GOVERNMENT_AND_AGENCY"],
  denominator,
  denominatorDetail: null,
  limit: { cmp, value, unit: "PERCENT" },
  approvalAbove: null,
});

describe("exact thresholds", () => {
  // Invariant: a share exactly at the threshold satisfies an inclusive bound and fails a strict one,
  // decided on integer cents. Oracle: domain notes 8.3, by hand: 266,230.60 + 3,638,693.68 =
  // 3,904,924.28 and 20 x 3,904,924.28 = 78,098,485.60, so the issuer is exactly one twentieth of
  // the account (the two positions, a $70,000,000 Treasury that the rule exempts, and $4,193,561.32
  // of cash). Defects caught: dividing dollars as floats, where 0.05000000000000001 fails "no more
  // than 5%"; swapping LT and LTE or GT and GTE; leaving cash out of account value.
  it("passes no more than 5% and at least 5%, and fails less than and more than 5%, at exactly 5%", () => {
    const portfolio = snapshot(
      [
        holding({ id: "ACME-A", issuerId: "ACME", assetClass: "COMMON_EQUITY", marketValueCents: "26623060" }),
        holding({ id: "ACME-B", issuerId: "ACME", assetClass: "COMMON_EQUITY", marketValueCents: "363869368" }),
        holding({ id: "UST-2030", issuerId: "UST", assetClass: "US_TREASURY", marketValueCents: "7000000000" }),
      ],
      "419356132",
    );
    const equity = (cmp: Limit["cmp"]): RuleSpec => ({
      kind: "BUCKET", subject: "COMMON_EQUITY", subjectDetail: null, denominator: "ACCOUNT_VALUE", denominatorDetail: null, limit: { cmp, value: "5", unit: "PERCENT" },
    });
    expect(evaluateRule(issuerLimit("LTE", "5"), "CONTINUOUS", portfolio)).toMatchObject({
      status: "PASS", measured: "5.00%", headroom: "0.00 pp", numeratorCents: 390492428n, denominatorCents: 7809848560n,
    });
    expect(evaluateRule(issuerLimit("LT", "5"), "CONTINUOUS", portfolio).status).toBe("FAIL");
    expect(evaluateRule(equity("GTE"), "CONTINUOUS", portfolio).status).toBe("PASS");
    expect(evaluateRule(equity("GT"), "CONTINUOUS", portfolio).status).toBe("FAIL");
  });
});

describe("missing inputs", () => {
  // Invariant: no fabricated defaults. A share of net assets is measured against the snapshot's net
  // assets or not at all. Oracle: the $6,000,000 position is 6% of the $100,000,000 account but 3%
  // of $200,000,000 net assets, so only the real denominator passes 5%, with 2 points to spare.
  // Defects caught: falling back to account value when netAssetsCents is absent (FAIL at 6%),
  // reading a missing figure as zero, or headroom measured from the wrong side of the limit.
  it("is NOT_EVALUABLE without net assets and measures against them when given", () => {
    const holdings = [holding({ id: "ACME-2031", issuerId: "ACME", assetClass: "CORPORATE_BOND", marketValueCents: "600000000" })];
    const rule = issuerLimit("LTE", "5", "NET_ASSETS");
    const without = evaluateRule(rule, "CONTINUOUS", snapshot(holdings, "9400000000"));
    expect(without.status).toBe("NOT_EVALUABLE");
    expect(without).not.toHaveProperty("measured");
    expect(without).toMatchObject({ reason: expect.stringContaining("netAssetsCents") });
    const given = evaluateRule(rule, "CONTINUOUS", snapshot(holdings, "9400000000", { externals: { netAssetsCents: "20000000000" } }));
    expect(given).toMatchObject({ status: "PASS", measured: "3.00%", headroom: "+2.00 pp", denominatorCents: 20000000000n });
  });
});

describe("downgrade with a cure clock", () => {
  // Invariant: under LOWEST a split rated bond is judged by its worse rating against an inclusive
  // floor, and a cure clock counts business days after its start, skipping weekends and the holidays
  // supplied. Oracle, by hand: 2 March 2026 is a Monday. Counting starts the next day and each week
  // holds five business days, so 45 business days end nine weeks later on Monday 4 May 2026 (2 March
  // plus 63 days: 29 to 31 March, 30 in April, 4 in May). With Good Friday, 3 April 2026, as a holiday
  // one more day is needed, ending Tuesday 5 May 2026. Defects caught: combining with the highest
  // rating, a strict floor, counting the start day, counting weekends, or ignoring holidays.
  it("fails the BBB- floor once S&P cuts the bond to BB+, with the Athene 45 business day cure", () => {
    const floor: RuleSpec = { kind: "RATING_FLOOR", appliesTo: "FIXED_INCOME", minimum: "BBB-", policy: { combine: "LOWEST", unrated: "TREAT_AS_FAILING" } };
    const portfolio = (sp: RatingSymbol, asOf: string) =>
      snapshot(
        [
          holding({ id: "XYZ-2031", issuerId: "XYZ", assetClass: "CORPORATE_BOND", marketValueCents: "250000000", ratings: { sp, moodys: "Baa3" } }),
          holding({ id: "UST-2030", issuerId: "UST", assetClass: "US_TREASURY", marketValueCents: "750000000", ratings: { sp: "AA+", moodys: "Aaa", fitch: "AA+" } }),
        ],
        "0",
        { asOf },
      );
    expect(evaluateRule(floor, "CONTINUOUS", portfolio("BBB-", "2026-02-27"))).toMatchObject({ status: "PASS", measured: "BBB-", headroom: "0 notches" });
    expect(evaluateRule(floor, "CONTINUOUS", portfolio("BB+", "2026-03-02"))).toMatchObject({
      status: "FAIL", measured: "BB+", headroom: "-1 notch", contributors: [{ holdingId: "XYZ-2031" }],
    });

    // The clause as quoted in corpus/manifest.json; the span offsets are placeholders, since only days, dayType and anchor matter here.
    const quote = "AEM shall use commercially reasonable efforts to dispose of such security, or transfer such security within 45 business days of its knowledge of such noncompliance";
    const cure: Provision = {
      kind: "CURE", appliesTo: "ALL_GUIDELINES", days: 45, dayType: "BUSINESS", anchor: "DISCOVERY", statement: quote, span: { docId: "AT-02", start: 0, end: quote.length, exact: quote },
    };
    expect(deadline("2026-03-02", cure, new Set())).toMatchObject({ status: "COMPUTED", due: "2026-05-04" });
    expect(deadline("2026-03-02", cure, new Set(["2026-04-03"]))).toMatchObject({ status: "COMPUTED", due: "2026-05-05" });
  });
});

// ---------- Properties over random portfolios and rules ----------

/** Exact decimal text for thousandths, with at least `decimals` places ("5", "5.0", "9.5", "10.250"). */
function decimalText(thousandths: bigint, decimals: number): string {
  const whole = thousandths / 1000n;
  let fraction = (thousandths % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  while (fraction.length < decimals) fraction += "0";
  return fraction === "" ? whole.toString() : `${whole}.${fraction}`;
}

/** The largest threshold drawn for each unit, in thousandths, sized so generated outcomes flip often. */
const RANGE: Readonly<Record<Unit, bigint>> = { PERCENT: 100_000n, MULTIPLE: 3_000n, YEARS: 40_000n, COUNT: 15_000n, USD: 100_000_000_000n };
const thousandths = (unit: Unit) => fc.bigInt({ min: 0n, max: RANGE[unit] });
const places = fc.integer({ min: 0, max: 3 });
const threshold = (unit: Unit) => fc.tuple(thousandths(unit), places).map(([t, d]) => decimalText(t, d));

const limitOf = (cmps: readonly Limit["cmp"][], units: readonly Unit[]) =>
  fc.constantFrom(...units).chain((unit) => fc.record({ cmp: fc.constantFrom(...cmps), value: threshold(unit), unit: fc.constant(unit) }));

const ANY_CMP = ["LT", "LTE", "GT", "GTE"] as const;
const MAX_CMP = ["LT", "LTE"] as const;

/** Rules of every kind; `scaleFree` keeps out dollar limits and figures from outside the account. */
function ruleArb(scaleFree: boolean): fc.Arbitrary<RuleSpec> {
  const subject = fc.constantFrom(...Subject.options);
  const groupBy = fc.constantFrom(...GroupBy.options);
  const denominator: fc.Arbitrary<Denominator> = fc.oneof(
    { arbitrary: fc.constantFrom("ACCOUNT_VALUE", "UNSTATED"), weight: 3 },
    { arbitrary: scaleFree ? fc.constantFrom("SUBSET_OF_ACCOUNT", "OTHER") : fc.constantFrom(...Denominator.options), weight: 1 },
  );
  const shareUnits: readonly Unit[] = scaleFree ? ["PERCENT", "MULTIPLE"] : ["PERCENT", "MULTIPLE", "USD"];
  const policy = fc.record({ combine: fc.constantFrom(...RatingPolicy.shape.combine.options), unrated: fc.constantFrom(...RatingPolicy.shape.unrated.options) });
  const kinds: fc.Arbitrary<RuleSpec>[] = [
    fc.record({
      kind: fc.constant("CONCENTRATION"), groupBy, universe: subject, exempt: fc.subarray([...Subject.options], { maxLength: 2 }), denominator,
      denominatorDetail: fc.constant(null), limit: limitOf(MAX_CMP, shareUnits), approvalAbove: fc.option(threshold("PERCENT"), { nil: null }),
    }),
    fc.record({ kind: fc.constant("BUCKET"), subject, subjectDetail: fc.constant(null), denominator, denominatorDetail: fc.constant(null), limit: limitOf(ANY_CMP, shareUnits) }),
    fc.record({ kind: fc.constant("TOP_N_CONCENTRATION"), groupBy, n: fc.integer({ min: 1, max: 4 }), denominator, denominatorDetail: fc.constant(null), limit: limitOf(ANY_CMP, shareUnits) }),
    fc.record({ kind: fc.constant("MIN_DISTINCT"), groupBy, limit: limitOf(ANY_CMP, ["COUNT"]) }),
    fc.record({ kind: fc.constant("ELIGIBILITY"), mode: fc.constantFrom("PROHIBIT", "ALLOW_ONLY"), subjects: fc.subarray([...Subject.options], { minLength: 1, maxLength: 3 }), subjectDetail: fc.constant(null) }),
    fc.record({ kind: fc.constant("RATING_FLOOR"), appliesTo: subject, minimum: fc.constantFrom(...RatingSymbol.options), policy }),
    fc.record({ kind: fc.constant("AVERAGE_QUALITY"), minimum: fc.constantFrom(...RatingSymbol.options), method: fc.constantFrom("LINEAR_NOTCH", "WARF", "UNSTATED"), policy }),
    fc.record({
      kind: fc.constant("PORTFOLIO_METRIC"), metric: fc.constantFrom("AVERAGE_DURATION", "AVERAGE_MATURITY", "MAXIMUM_MATURITY"), universe: subject, limit: limitOf(ANY_CMP, ["YEARS"]),
    }),
    fc.record({ kind: fc.constant("OWNERSHIP"), subject, limit: limitOf(MAX_CMP, ["PERCENT"]) }),
  ];
  if (scaleFree) return fc.oneof(...kinds);
  return fc.oneof(
    ...kinds,
    fc.record({
      kind: fc.constant("LEVERAGE"), measure: fc.constantFrom("GROSS_EXPOSURE", "NET_EXPOSURE", "LONG_EXPOSURE", "SHORT_EXPOSURE", "BORROWINGS"), denominator,
      denominatorDetail: fc.constant(null), limit: limitOf(ANY_CMP, ["PERCENT", "MULTIPLE", "USD"]),
      window: fc.oneof(
        { arbitrary: fc.constant(null), weight: 3 },
        { arbitrary: fc.record({ maxDays: fc.integer({ min: 1, max: 10 }), outOfDays: fc.integer({ min: 10, max: 30 }), dayType: fc.constantFrom("TRADING", "BUSINESS", "CALENDAR", "UNSTATED") }), weight: 1 },
      ),
    }),
    fc.record({ kind: fc.constant("ABSOLUTE_AMOUNT"), subject, subjectDetail: fc.constant(null), limit: limitOf(ANY_CMP, ["USD"]) }),
    fc.record({ kind: fc.constant("QUALITATIVE"), statement: fc.constant("Manage the account prudently") }),
  );
}

const holdingArb = fc.record({
  issuer: fc.integer({ min: 1, max: 5 }),
  series: fc.integer({ min: 1, max: 2 }),
  assetClass: fc.constantFrom(...AssetClass.options),
  // Round amounts dominate so that groups tie for largest and shares land exactly on thresholds.
  cents: fc.oneof(
    { arbitrary: fc.constantFrom(0n, 250_000_000n, 500_000_000n), weight: 3 },
    { arbitrary: fc.bigInt({ min: 0n, max: 500_000_000n }), weight: 1 },
  ),
  sector: fc.constantFrom("Financials", "Energy", "Utilities", "Government"),
  industry: fc.constantFrom("Banks", "Insurance", "Oil and Gas", "Sovereign"),
  country: fc.constantFrom("US", "GB", "JP", "BR"),
  region: fc.constantFrom("North America", "Europe", "Asia", "Latin America"),
  currency: fc.constantFrom("USD", "EUR", "JPY"),
  sp: fc.option(fc.constantFrom(...RatingSymbol.options), { nil: undefined }),
  moodys: fc.option(fc.constantFrom(...MoodysSymbol.options), { nil: undefined }),
  fitch: fc.option(fc.constantFrom(...RatingSymbol.options), { nil: undefined }),
  naic: fc.integer({ min: 1, max: 6 }),
  durationHundredths: fc.integer({ min: 0, max: 3_000 }),
  maturityDays: fc.integer({ min: 0, max: 15_000 }),
  distressed: fc.boolean(),
  illiquid: fc.boolean(),
  ownedThousandths: fc.integer({ min: 0, max: 30_000 }),
});

type Drawn<A> = A extends fc.Arbitrary<infer T> ? T : never;

function holdingInput(h: Drawn<typeof holdingArb>, index: number): HoldingInput {
  const usIssued = h.assetClass === "US_TREASURY" || h.assetClass === "US_AGENCY" || h.assetClass === "MUNICIPAL";
  return {
    id: `H${index}`,
    name: `Holding ${index}`,
    issuerId: `I${h.issuer}`,
    issuerName: `Issuer ${h.issuer}`,
    issueId: `I${h.issuer}-${h.series}`,
    assetClass: h.assetClass,
    marketValueCents: h.cents.toString(),
    sector: h.sector,
    industry: h.industry,
    country: usIssued ? "US" : h.assetClass === "SOVEREIGN_NON_US" && h.country === "US" ? "GB" : h.country,
    region: h.region,
    currency: usIssued ? "USD" : h.currency,
    ratings: { sp: h.sp, moodys: h.moodys, fitch: h.fitch },
    naic: h.naic,
    durationYears: decimalText(BigInt(h.durationHundredths) * 10n, 2),
    maturityDate: addDays(AS_OF, h.maturityDays),
    distressed: h.distressed,
    exchangeTraded: true,
    shortPosition: false,
    illiquid: h.illiquid,
    pctOfIssuerOutstanding: decimalText(BigInt(h.ownedThousandths), 0),
  };
}

// Holdings run to $5m each and outside figures to $100m, so shares of either base spread over the threshold ranges.
const optionalCents = fc.option(fc.bigInt({ min: 1n, max: 10_000_000_000n }), { nil: undefined });

const portfolioArb = fc
  .record({
    holdings: fc.array(holdingArb, { maxLength: 12 }),
    cash: fc.oneof(fc.constant(0n), fc.bigInt({ min: 0n, max: 2_000_000_000n })),
    netAssets: optionalCents,
    surplus: optionalCents,
    admitted: optionalCents,
    allocation: optionalCents,
    borrowings: optionalCents,
    long: optionalCents,
    short: fc.bigInt({ min: 0n, max: 10_000_000_000n }),
  })
  .map((g): PortfolioSnapshotInput => {
    const externals: Record<string, string> = {};
    const put = (field: string, cents: bigint | undefined): void => {
      if (cents !== undefined) externals[field] = cents.toString();
    };
    put("netAssetsCents", g.netAssets);
    put("clientSurplusCents", g.surplus);
    put("admittedAssetsCents", g.admitted);
    put("fixedAllocationCents", g.allocation);
    put("borrowingsCents", g.borrowings);
    if (g.long !== undefined) {
      put("longExposureCents", g.long);
      put("grossExposureCents", g.long + g.short);
      put("netExposureCents", g.long - g.short);
    }
    return {
      agreementId: "PROPERTY",
      asOf: AS_OF,
      baseCurrency: "USD",
      baseCountry: "US",
      holdings: g.holdings.map(holdingInput),
      cashCents: g.cash.toString(),
      externals,
      emergingMarketCountries: ["BR"],
    };
  });

const timingArb = fc.constantFrom<Timing>("AT_PURCHASE", "CONTINUOUS", "UNSTATED");
const limited = (rule: RuleSpec): rule is LimitedRule => "limit" in rule;
const meets = (r: RuleEvaluation): boolean => r.status === "PASS" || r.status === "APPROVAL_REQUIRED";

/** Everything a share or average says, without the money amounts that scale. */
const proportions = (r: RuleEvaluation) =>
  r.status === "NOT_EVALUABLE"
    ? { status: r.status, reason: r.reason, limit: r.limit, holdings: r.contributors.map((c) => c.holdingId), assumptions: r.assumptions }
    : { status: r.status, measured: r.measured, basis: r.basis, limit: r.limit, headroom: r.headroom, holdings: r.contributors.map((c) => c.holdingId), assumptions: r.assumptions };

describe("properties", () => {
  // Invariant: loosening a threshold never turns a pass into a failure (for an upper bound a larger
  // value is looser, for a lower bound a smaller one), and whether a rule can be evaluated never
  // depends on its threshold. Oracle: the monotone relation itself, over random portfolios, rules of
  // every kind with a limit, and threshold texts of varying form ("9.5" against "10.000"). Defects
  // caught: comparing decimal text as strings ("9.5" sorts after "10"), or a per holding test read
  // backwards in one kind, such as a maximum maturity that fails the holdings within it.
  it("threshold monotonicity: passing at a threshold implies passing at every looser one", async () => {
    const withPair = ruleArb(false)
      .filter(limited)
      .chain((rule) => fc.tuple(fc.constant(rule), thousandths(rule.limit.unit), fc.bigInt({ min: 1n, max: RANGE[rule.limit.unit] }), places, places));
    await fc.assert(
      fc.property(portfolioArb, withPair, timingArb, (input, [rule, low, step, d1, d2], timing) => {
        const portfolio = PortfolioSnapshot.parse(input);
        const at = (value: string) => evaluateRule({ ...rule, limit: { ...rule.limit, value } } as RuleSpec, timing, portfolio);
        const tight = at(decimalText(low, d1));
        const loose = at(decimalText(low + step, d2));
        const upper = rule.limit.cmp === "LT" || rule.limit.cmp === "LTE";
        const [smaller, larger] = upper ? [tight, loose] : [loose, tight];
        expect(smaller.status === "NOT_EVALUABLE").toBe(larger.status === "NOT_EVALUABLE");
        if (meets(smaller)) expect(meets(larger)).toBe(true);
      }),
      { numRuns: 2000 },
    );
  }, 60_000); // property runs; generous under parallel load

  // Invariant: a percentage, multiple, count, rating or average of the account depends only on
  // proportions, so multiplying every holding and the cash by k > 0 changes no outcome, measure,
  // headroom or contributor. Dollar limits and figures from outside the account are excluded, since
  // they do not scale with it. Oracle: the scaled and unscaled snapshots must agree. Defects caught:
  // account value reading a figure from outside the account (net assets) when one is present, or a
  // fixed amount added to a denominator.
  it("scale invariance: multiplying every holding and the cash by k leaves percentage outcomes unchanged", async () => {
    await fc.assert(
      fc.property(portfolioArb, ruleArb(true), fc.bigInt({ min: 2n, max: 1_000_000n }), timingArb, (input, rule, k, timing) => {
        const scaled: PortfolioSnapshotInput = {
          ...input,
          cashCents: (BigInt(input.cashCents) * k).toString(),
          holdings: input.holdings.map((h) => ({ ...h, marketValueCents: (BigInt(h.marketValueCents) * k).toString() })),
        };
        const before = evaluateRule(rule, timing, PortfolioSnapshot.parse(input));
        const after = evaluateRule(rule, timing, PortfolioSnapshot.parse(scaled));
        expect(proportions(after)).toEqual(proportions(before));
      }),
      { numRuns: 400 },
    );
  }, 60_000); // property runs; generous under parallel load

  // Invariant: the order of holdings in a snapshot never changes any part of any result. Oracle: a
  // shuffled copy of the same snapshot must give a deeply equal result for rules of every kind, with
  // round amounts common enough that groups often tie for largest. Defects caught: the first group
  // seen winning a tie for largest or for the last top n place, or contributors listed in the order
  // holdings arrive.
  it("permutation invariance: holding order never changes any outcome", async () => {
    const shuffled = portfolioArb.chain((input) =>
      fc.tuple(fc.constant(input), fc.shuffledSubarray(input.holdings, { minLength: input.holdings.length, maxLength: input.holdings.length })),
    );
    await fc.assert(
      fc.property(shuffled, ruleArb(false), timingArb, ([input, reordered], rule, timing) => {
        const original = evaluateRule(rule, timing, PortfolioSnapshot.parse(input));
        const permuted = evaluateRule(rule, timing, PortfolioSnapshot.parse({ ...input, holdings: reordered }));
        expect(permuted).toEqual(original);
      }),
      { numRuns: 1000 },
    );
  }, 60_000); // property runs; generous under parallel load
});
