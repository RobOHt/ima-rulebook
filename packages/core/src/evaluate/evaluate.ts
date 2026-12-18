// Holdings evaluation: one rule's terms against one portfolio snapshot.
//
// evaluateRule is a pure function of the rule's terms, its timing and a validated snapshot. It
// measures what the rule limits, compares the measure exactly with the written threshold and returns
// PASS, FAIL, APPROVAL_REQUIRED (a concentration above its approval level but within its hard limit)
// or NOT_EVALUABLE with the reason. NOT_EVALUABLE is the answer whenever an input the rule needs is
// missing, whether a figure from outside the account, an attribute of a holding or a definition the
// text leaves open; nothing missing is filled with a default. Where the engine does settle a choice
// the text leaves open (account value for an unstated denominator, the lowest rating for an unstated
// split rating convention), the result lists the choice under assumptions.
//
// Money stays bigint cents, other measures are exact rationals, and every comparison with a limit is
// a cross multiplication. Results never depend on the order of the holdings: groups, contributors and
// assumptions are sorted before they are reported.

import { satisfies } from "../exact/decimal.ts";
import { side } from "../rulebook/key.ts";
import type { Comparator, Denominator, GroupBy, IsoDate, Limit, RuleSpec, Subject, Timing } from "../rulebook/schema.ts";
import type { Holding, PortfolioSnapshot } from "./portfolio.ts";
import { ZERO, add, compare, decimal, fixedBeside, floor, mul, ratio, sub, type Rational } from "./rational.ts";
import { agencyNotches, effectiveRating, notchOf, symbolOf } from "./ratings.ts";
import { cashBalanceIn, countryOf, isLongTermDebt, labelKey, matchContext, matches, type Match, type MatchContext } from "./subjects.ts";

// ---------- Results ----------

export interface Contributor {
  readonly holdingId: string;
  readonly name: string;
  readonly marketValueCents: bigint;
}

export interface MeasuredResult {
  readonly status: "PASS" | "FAIL" | "APPROVAL_REQUIRED";
  /** The measure, with as many decimals as it takes to show which side of the limit it falls. */
  readonly measured: string;
  /** What was measured, such as "Largest issuer: Acme Corp, as a share of account value". */
  readonly basis: string;
  readonly limit: string;
  /** Distance to the limit in the limit's unit, positive while inside it; null where no distance applies. */
  readonly headroom: string | null;
  /** Set when the measure is an amount of money or a ratio of two amounts. */
  readonly numeratorCents: bigint | null;
  readonly denominatorCents: bigint | null;
  /** The holdings behind the measure: the deciding group, the category, or the holdings that fail. */
  readonly contributors: readonly Contributor[];
  readonly assumptions: readonly string[];
}

export interface NotEvaluableResult {
  readonly status: "NOT_EVALUABLE";
  readonly reason: string;
  readonly limit: string;
  /** The holdings whose missing inputs stopped the test, if the gap is in holdings. */
  readonly contributors: readonly Contributor[];
  readonly assumptions: readonly string[];
}

export type RuleEvaluation = MeasuredResult | NotEvaluableResult;

// ---------- Internal plumbing ----------

type SpecOf<K extends RuleSpec["kind"]> = Extract<RuleSpec, { kind: K }>;
type Unit = Limit["unit"];

interface Measured {
  readonly ok: true;
  readonly status: MeasuredResult["status"];
  readonly measured: string;
  readonly basis: string;
  readonly headroom: string | null;
  readonly numeratorCents: bigint | null;
  readonly denominatorCents: bigint | null;
  readonly contributors: readonly Holding[];
}

interface Gap {
  readonly ok: false;
  readonly reason: string;
  readonly holdings: readonly Holding[];
}

type Got<T> = { readonly ok: true; readonly value: T } | Gap;

const ok = <T>(value: T): Got<T> => ({ ok: true, value });
const gap = (reason: string, holdings: readonly Holding[] = []): Gap => ({ ok: false, reason, holdings });

/** Assumptions met along the way, reported sorted so that holding order never shows. */
class Notes {
  readonly #items = new Set<string>();
  add(...items: readonly string[]): void {
    for (const item of items) this.#items.add(item);
  }
  list(): string[] {
    return [...this.#items].sort();
  }
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const total = (holdings: readonly Holding[]): bigint => holdings.reduce((sum, h) => sum + h.marketValueCents, 0n);
const accountValue = (p: PortfolioSnapshot): bigint => total(p.holdings) + p.cashCents;
const quoted = (detail: string | null): string => (detail === null ? "" : ` ("${detail}")`);
const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

// ---------- Entry ----------

/** Evaluate one rule's terms against a validated snapshot. Pure: everything it reads is passed in. */
export function evaluateRule(spec: RuleSpec, timing: Timing, portfolio: PortfolioSnapshot): RuleEvaluation {
  const notes = new Notes();
  const result = evaluateSpec(spec, portfolio, notes);
  const limit = describeLimit(spec);
  if (!result.ok) {
    return { status: "NOT_EVALUABLE", reason: result.reason, limit, contributors: contributorsOf(result.holdings), assumptions: notes.list() };
  }
  notes.add(...timingNotes(timing));
  return {
    status: result.status,
    measured: result.measured,
    basis: result.basis,
    limit,
    headroom: result.headroom,
    numeratorCents: result.numeratorCents,
    denominatorCents: result.denominatorCents,
    contributors: contributorsOf(result.contributors),
    assumptions: notes.list(),
  };
}

function evaluateSpec(spec: RuleSpec, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  switch (spec.kind) {
    case "CONCENTRATION":
      return concentration(spec, p, notes);
    case "BUCKET":
      return bucket(spec, p, notes);
    case "TOP_N_CONCENTRATION":
      return topN(spec, p, notes);
    case "MIN_DISTINCT":
      return minDistinct(spec, p, notes);
    case "ELIGIBILITY":
      return eligibility(spec, p, notes);
    case "RATING_FLOOR":
      return ratingFloor(spec, p, notes);
    case "AVERAGE_QUALITY":
      return averageQuality(spec, p, notes);
    case "PORTFOLIO_METRIC":
      return portfolioMetric(spec, p, notes);
    case "LEVERAGE":
      return leverage(spec, p, notes);
    case "ABSOLUTE_AMOUNT":
      return absoluteAmount(spec, p, notes);
    case "OWNERSHIP":
      return ownership(spec, p, notes);
    case "QUALITATIVE":
      return gap(`A qualitative term needs an attestation, not a holdings test: ${spec.statement}`);
    default: {
      const unreachable: never = spec;
      throw new Error(`unknown rule kind ${JSON.stringify(unreachable)}`);
    }
  }
}

function timingNotes(timing: Timing): string[] {
  switch (timing) {
    case "CONTINUOUS":
      return [];
    case "AT_PURCHASE":
      return ["The rule is tested at purchase; a snapshot tests every holding as held now, so a failure is a breach only if a purchase caused it"];
    case "UNSTATED":
      return ["The rule does not say when it is tested; tested as a continuous rule"];
    default: {
      const unreachable: never = timing;
      throw new Error(`unknown timing ${String(unreachable)}`);
    }
  }
}

function contributorsOf(holdings: readonly Holding[]): Contributor[] {
  return [...holdings]
    .sort((a, b) => (a.marketValueCents > b.marketValueCents ? -1 : a.marketValueCents < b.marketValueCents ? 1 : byText(a.id, b.id)))
    .map((h) => ({ holdingId: h.id, name: h.name, marketValueCents: h.marketValueCents }));
}

// ---------- Display ----------

const SYMBOL: Readonly<Record<Comparator, string>> = { LT: "<", LTE: "≤", GT: ">", GTE: "≥" };

/** "1234567.5" as "$1,234,567.5", keeping a leading minus in front of the dollar sign. */
function dollars(text: string): string {
  const negative = text.startsWith("-");
  const unsigned = negative ? text.slice(1) : text;
  const point = unsigned.indexOf(".");
  const whole = point === -1 ? unsigned : unsigned.slice(0, point);
  const rest = point === -1 ? "" : unsigned.slice(point);
  return `${negative ? "-" : ""}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${rest}`;
}

function inUnit(text: string, unit: Unit): string {
  switch (unit) {
    case "PERCENT":
      return `${text}%`;
    case "MULTIPLE":
      return `${text}x`;
    case "YEARS":
      return `${text} years`;
    case "USD":
      return dollars(text);
    case "COUNT":
      return text;
    default: {
      const unreachable: never = unit;
      throw new Error(`unknown unit ${String(unreachable)}`);
    }
  }
}

const describeBound = (limit: Limit): string => `${SYMBOL[limit.cmp]} ${inUnit(limit.value, limit.unit)}`;

function describeLimit(spec: RuleSpec): string {
  switch (spec.kind) {
    case "CONCENTRATION":
      return spec.approvalAbove === null
        ? describeBound(spec.limit)
        : `${describeBound(spec.limit)}, approval needed above ${inUnit(spec.approvalAbove, spec.limit.unit)}`;
    case "BUCKET":
    case "TOP_N_CONCENTRATION":
    case "MIN_DISTINCT":
    case "PORTFOLIO_METRIC":
    case "LEVERAGE":
    case "ABSOLUTE_AMOUNT":
    case "OWNERSHIP":
      return describeBound(spec.limit);
    case "ELIGIBILITY":
      return spec.mode === "PROHIBIT" ? `none in ${spec.subjects.join(", ")}` : `only ${spec.subjects.join(", ")}`;
    case "RATING_FLOOR":
      return `≥ ${spec.minimum} for each holding in ${spec.appliesTo}`;
    case "AVERAGE_QUALITY":
      return `≥ ${spec.minimum} on average`;
    case "QUALITATIVE":
      return "attestation";
    default: {
      const unreachable: never = spec;
      throw new Error(`unknown rule kind ${JSON.stringify(unreachable)}`);
    }
  }
}

function signedText(value: Rational, decimals: number): string {
  const text = fixedBeside(value, [ZERO], decimals);
  return compare(value, ZERO) > 0 ? `+${text}` : text;
}

function roomText(room: Rational, unit: Unit): string {
  switch (unit) {
    case "PERCENT":
      return `${signedText(room, 2)} pp`;
    case "MULTIPLE":
      return `${signedText(room, 2)}x`;
    case "YEARS":
      return `${signedText(room, 2)} years`;
    case "USD": {
      const text = dollars(fixedBeside(room, [ZERO], 2));
      return compare(room, ZERO) > 0 ? `+${text}` : text;
    }
    case "COUNT":
      return signedText(room, 0);
    default: {
      const unreachable: never = unit;
      throw new Error(`unknown unit ${String(unreachable)}`);
    }
  }
}

function notchesText(room: Rational): string {
  const one = room.d === 1n && (room.n === 1n || room.n === -1n);
  return `${signedText(room, room.d === 1n ? 0 : 2)} ${one ? "notch" : "notches"}`;
}

interface Judged {
  readonly satisfied: boolean;
  readonly measured: string;
  readonly headroom: string;
}

/** Exact comparison of a measure with a written limit, plus display text that cannot misstate it. */
function judge(value: Rational, limit: Limit, otherLevels: readonly Rational[] = []): Judged {
  const threshold = decimal(limit.value);
  const satisfied = satisfies(compare(value, threshold), limit.cmp);
  const room = side(limit.cmp) === "MAX" ? sub(threshold, value) : sub(value, threshold);
  const measured = inUnit(fixedBeside(value, [threshold, ...otherLevels], limit.unit === "COUNT" ? 0 : 2), limit.unit);
  return { satisfied, measured, headroom: roomText(room, limit.unit) };
}

// ---------- Scope, groups and bases ----------

interface Unknown {
  readonly holding: Holding;
  readonly why: string;
}

interface Selection {
  readonly kept: readonly Holding[];
  readonly unknown: readonly Unknown[];
}

/** "no country (H3, H7); no sector (H9)": missing inputs grouped by kind, holdings sorted. */
function describeUnknown(unknown: readonly Unknown[]): string {
  const byWhy = new Map<string, string[]>();
  for (const u of unknown) byWhy.set(u.why, [...(byWhy.get(u.why) ?? []), u.holding.id]);
  return [...byWhy]
    .sort(([a], [b]) => byText(a, b))
    .map(([why, ids]) => {
      const sorted = [...ids].sort(byText);
      const shown = sorted.length <= 5 ? sorted.join(", ") : `${sorted.slice(0, 5).join(", ")} and ${sorted.length - 5} more`;
      return `${why} (${shown})`;
    })
    .join("; ");
}

const notTested = (unknown: readonly Unknown[]): string =>
  `Not tested for missing inputs, ${describeUnknown(unknown)}; the failure stands on the holdings that could be tested`;

const isUnknown = (m: Match): m is Extract<Match, { status: "UNKNOWN" }> => m.status === "UNKNOWN";

/** Holdings in `include` and in none of `exempt`, and those that cannot be placed either way. */
function select(holdings: readonly Holding[], include: Subject, exempt: readonly Subject[], ctx: MatchContext, notes: Notes): Selection {
  const kept: Holding[] = [];
  const unknown: Unknown[] = [];
  for (const h of holdings) {
    const inSubject = matches(h, include, ctx);
    if (isUnknown(inSubject)) {
      unknown.push({ holding: h, why: inSubject.reason });
      continue;
    }
    notes.add(...inSubject.assumptions);
    if (inSubject.status === "NO_MATCH") continue;
    const verdicts = exempt.map((subject) => matches(h, subject, ctx));
    for (const v of verdicts) if (!isUnknown(v)) notes.add(...v.assumptions);
    if (verdicts.some((v) => v.status === "MATCH")) continue;
    const doubt = verdicts.find(isUnknown);
    if (doubt !== undefined) unknown.push({ holding: h, why: doubt.reason });
    else kept.push(h);
  }
  return { kept, unknown };
}

/** The selected holdings when every one could be placed; otherwise the gap that names the rest. */
function allPlaced(selection: Selection, what: string): Got<readonly Holding[]> {
  if (selection.unknown.length === 0) return ok(selection.kept);
  return gap(`${what}: ${describeUnknown(selection.unknown)}`, selection.unknown.map((u) => u.holding));
}

function undefinedCategory(subjects: readonly Subject[], detail: string | null): Gap | null {
  return subjects.includes("OTHER") ? gap(`The rule's category is OTHER${quoted(detail)}, which has no computable definition`) : null;
}

function detailNote(subjects: readonly Subject[], detail: string | null): string[] {
  return detail === null ? [] : [`The text describes the category as "${detail}"; it was tested as ${subjects.join(", ")}`];
}

function noteShorts(holdings: readonly Holding[], notes: Notes): void {
  if (holdings.some((h) => h.marketValueCents < 0n)) notes.add("Short and other negative market values net against long values");
}

const GROUP_WORDS: Readonly<Record<GroupBy, readonly [string, string]>> = {
  ISSUER: ["issuer", "issuers"],
  ISSUE: ["issue", "issues"],
  SINGLE_INVESTMENT: ["single investment", "single investments"],
  ISSUER_GROUP: ["issuer group", "issuer groups"],
  SECTOR: ["sector", "sectors"],
  INDUSTRY: ["industry", "industries"],
  COUNTRY: ["country", "countries"],
  REGION: ["region", "regions"],
  CURRENCY: ["currency", "currencies"],
};

function groupKey(h: Holding, by: GroupBy): { readonly key: string; readonly label: string } | null {
  switch (by) {
    case "ISSUER":
    case "ISSUER_GROUP":
      return { key: h.issuerId, label: h.issuerName };
    case "ISSUE":
      return { key: h.issueId, label: `${h.issueId} (${h.issuerName})` };
    case "SINGLE_INVESTMENT":
      return { key: h.id, label: h.name };
    case "SECTOR":
      return h.sector === undefined ? null : { key: labelKey(h.sector), label: h.sector };
    case "INDUSTRY":
      return h.industry === undefined ? null : { key: labelKey(h.industry), label: h.industry };
    case "COUNTRY": {
      const country = countryOf(h);
      return country === undefined ? null : { key: country, label: country };
    }
    case "REGION":
      return h.region === undefined ? null : { key: labelKey(h.region), label: h.region };
    case "CURRENCY":
      return { key: h.currency, label: h.currency };
    default: {
      const unreachable: never = by;
      throw new Error(`unknown grouping ${String(unreachable)}`);
    }
  }
}

interface Group {
  readonly key: string;
  readonly label: string;
  readonly holdings: readonly Holding[];
  readonly cents: bigint;
}

/** Groups with their net value, largest first, ties broken by key. */
function groupsOf(holdings: readonly Holding[], by: GroupBy, notes: Notes): Got<Group[]> {
  if (by === "ISSUER_GROUP") notes.add("Issuer groups are taken as single issuers, because the snapshot carries no parent and subsidiary links");
  const found = new Map<string, { labels: string[]; holdings: Holding[]; cents: bigint }>();
  const unknown: Unknown[] = [];
  for (const h of holdings) {
    const k = groupKey(h, by);
    if (k === null) {
      unknown.push({ holding: h, why: `no ${GROUP_WORDS[by][0]}` });
      continue;
    }
    const entry = found.get(k.key) ?? { labels: [], holdings: [], cents: 0n };
    entry.labels.push(k.label);
    entry.holdings.push(h);
    entry.cents += h.marketValueCents;
    found.set(k.key, entry);
  }
  if (unknown.length > 0) return gap(`Cannot group by ${GROUP_WORDS[by][0]}: ${describeUnknown(unknown)}`, unknown.map((u) => u.holding));
  const groups = [...found].map(([key, e]) => ({ key, label: [...e.labels].sort(byText)[0] ?? key, holdings: e.holdings, cents: e.cents }));
  return ok(groups.sort((a, b) => (a.cents > b.cents ? -1 : a.cents < b.cents ? 1 : byText(a.key, b.key))));
}

interface Base {
  readonly cents: bigint;
  readonly label: string;
}

function positive(base: Base): Got<Base> {
  return base.cents > 0n ? ok(base) : gap(`The base (${base.label}) is not positive, so a share of it is undefined`);
}

/** What a percentage or multiple is of. Figures from outside the account come only from externals. */
function baseOf(denominator: Denominator, detail: string | null, p: PortfolioSnapshot, notes: Notes): Got<Base> {
  const external = (cents: bigint | undefined, field: string, label: string): Got<Base> =>
    cents === undefined ? gap(`The rule measures against ${label}, and the snapshot has no externals.${field}`) : positive({ cents, label });
  switch (denominator) {
    case "ACCOUNT_VALUE":
      return positive({ cents: accountValue(p), label: "account value" });
    case "UNSTATED":
      notes.add("The rule does not say what the percentage is of; measured against account value (holdings plus cash)");
      return positive({ cents: accountValue(p), label: "account value" });
    case "NET_ASSETS":
      return external(p.externals.netAssetsCents, "netAssetsCents", "net assets");
    case "CLIENT_SURPLUS":
      return external(p.externals.clientSurplusCents, "clientSurplusCents", "client surplus");
    case "ADMITTED_ASSETS":
      return external(p.externals.admittedAssetsCents, "admittedAssetsCents", "admitted assets");
    case "FIXED_ALLOCATION":
      return external(p.externals.fixedAllocationCents, "fixedAllocationCents", "the fixed allocation");
    case "LONG_EXPOSURE":
      return external(p.externals.longExposureCents, "longExposureCents", "long exposure");
    case "SUBSET_OF_ACCOUNT":
      return gap(`The rule measures against part of the account${quoted(detail)}, which the snapshot does not identify`);
    case "OTHER":
      return gap(`The rule measures against a base${quoted(detail)} that has no computable definition`);
    default: {
      const unreachable: never = denominator;
      throw new Error(`unknown denominator ${String(unreachable)}`);
    }
  }
}

interface Amount {
  readonly value: Rational; // in the limit's unit
  readonly base: Base | null; // null for a dollar limit
}

/** An amount of money in the limit's unit: a percentage or multiple of the base, or dollars. */
function amountOf(cents: bigint, limit: Limit, denominator: Denominator, detail: string | null, p: PortfolioSnapshot, notes: Notes): Got<Amount> {
  switch (limit.unit) {
    case "USD":
      return ok({ value: ratio(cents, 100n), base: null });
    case "PERCENT":
    case "MULTIPLE": {
      const base = baseOf(denominator, detail, p, notes);
      if (!base.ok) return base;
      return ok({ value: ratio(limit.unit === "PERCENT" ? cents * 100n : cents, base.value.cents), base: base.value });
    }
    case "COUNT":
    case "YEARS":
      return gap(`A limit in ${limit.unit} cannot bound an amount of money`);
    default: {
      const unreachable: never = limit.unit;
      throw new Error(`unknown unit ${String(unreachable)}`);
    }
  }
}

function against(amount: Amount, unit: Unit): string {
  if (amount.base === null) return "";
  return unit === "MULTIPLE" ? `, as a multiple of ${amount.base.label}` : `, as a share of ${amount.base.label}`;
}

// ---------- Rule kinds ----------

/** The largest group within the universe, net of exemptions, against the limit. */
function concentration(spec: SpecOf<"CONCENTRATION">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  if (side(spec.limit.cmp) === "MIN") return gap("A concentration limit caps the largest group, so a minimum has no defined meaning");
  const other = undefinedCategory([spec.universe, ...spec.exempt], null);
  if (other !== null) return other;
  const scope = allPlaced(select(p.holdings, spec.universe, spec.exempt, matchContext(p, null), notes), "Cannot tell which holdings the rule covers");
  if (!scope.ok) return scope;
  const groups = groupsOf(scope.value, spec.groupBy, notes);
  if (!groups.ok) return groups;
  noteShorts(scope.value, notes);
  const largest = groups.value[0];
  const cents = largest?.cents ?? 0n;
  const amount = amountOf(cents, spec.limit, spec.denominator, spec.denominatorDetail, p, notes);
  if (!amount.ok) return amount;
  const approvalLevel = spec.approvalAbove === null ? null : decimal(spec.approvalAbove);
  const judged = judge(amount.value.value, spec.limit, approvalLevel === null ? [] : [approvalLevel]);
  const aboveApproval = approvalLevel !== null && compare(amount.value.value, approvalLevel) > 0;
  return {
    ok: true,
    status: !judged.satisfied ? "FAIL" : aboveApproval ? "APPROVAL_REQUIRED" : "PASS",
    measured: judged.measured,
    basis: largest === undefined ? "No holdings in scope" : `Largest ${GROUP_WORDS[spec.groupBy][0]}: ${largest.label}${against(amount.value, spec.limit.unit)}`,
    headroom: judged.headroom,
    numeratorCents: cents,
    denominatorCents: amount.value.base?.cents ?? null,
    contributors: largest?.holdings ?? [],
  };
}

/** The value of one category, with the cash balance where the category includes it. */
function bucket(spec: SpecOf<"BUCKET">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  const other = undefinedCategory([spec.subject], spec.subjectDetail);
  if (other !== null) return other;
  notes.add(...detailNote([spec.subject], spec.subjectDetail));
  const scope = allPlaced(select(p.holdings, spec.subject, [], matchContext(p, null), notes), "Cannot tell which holdings are in the category");
  if (!scope.ok) return scope;
  noteShorts(scope.value, notes);
  const withCash = cashBalanceIn(spec.subject) && p.cashCents !== 0n;
  const cents = total(scope.value) + (withCash ? p.cashCents : 0n);
  const amount = amountOf(cents, spec.limit, spec.denominator, spec.denominatorDetail, p, notes);
  if (!amount.ok) return amount;
  const judged = judge(amount.value.value, spec.limit);
  return {
    ok: true,
    status: judged.satisfied ? "PASS" : "FAIL",
    measured: judged.measured,
    basis: `${spec.subject}${withCash ? " including the cash balance" : ""}${against(amount.value, spec.limit.unit)}`,
    headroom: judged.headroom,
    numeratorCents: cents,
    denominatorCents: amount.value.base?.cents ?? null,
    contributors: scope.value,
  };
}

/** The combined value of the n largest groups. */
function topN(spec: SpecOf<"TOP_N_CONCENTRATION">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  const groups = groupsOf(p.holdings, spec.groupBy, notes);
  if (!groups.ok) return groups;
  noteShorts(p.holdings, notes);
  const top = groups.value.slice(0, spec.n);
  const cents = top.reduce((sum, g) => sum + g.cents, 0n);
  const amount = amountOf(cents, spec.limit, spec.denominator, spec.denominatorDetail, p, notes);
  if (!amount.ok) return amount;
  const judged = judge(amount.value.value, spec.limit);
  const [one, many] = GROUP_WORDS[spec.groupBy];
  const what = top.length < spec.n ? `All ${top.length} ${top.length === 1 ? one : many}, fewer than ${spec.n}` : `The ${spec.n} largest ${spec.n === 1 ? one : many}`;
  return {
    ok: true,
    status: judged.satisfied ? "PASS" : "FAIL",
    measured: judged.measured,
    basis: `${what}${against(amount.value, spec.limit.unit)}`,
    headroom: judged.headroom,
    numeratorCents: cents,
    denominatorCents: amount.value.base?.cents ?? null,
    contributors: top.flatMap((g) => g.holdings),
  };
}

/** The number of groups the account holds a positive value in. */
function minDistinct(spec: SpecOf<"MIN_DISTINCT">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  const many = GROUP_WORDS[spec.groupBy][1];
  if (spec.limit.unit !== "COUNT") return gap(`A number of distinct ${many} needs a limit in COUNT, not ${spec.limit.unit}`);
  const groups = groupsOf(p.holdings, spec.groupBy, notes);
  if (!groups.ok) return groups;
  const judged = judge(ratio(BigInt(groups.value.filter((g) => g.cents > 0n).length)), spec.limit);
  return {
    ok: true,
    status: judged.satisfied ? "PASS" : "FAIL",
    measured: judged.measured,
    basis: `Distinct ${many} with a positive value`,
    headroom: judged.headroom,
    numeratorCents: null,
    denominatorCents: null,
    contributors: [],
  };
}

/**
 * Prohibited or allow only categories, holding by holding. A holding that certainly breaks the list
 * fails the rule even when others cannot be classified; with no certain breach, an unclassifiable
 * holding makes the rule NOT_EVALUABLE.
 */
function eligibility(spec: SpecOf<"ELIGIBILITY">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  const ctx = matchContext(p, null);
  const otherListed = spec.subjects.includes("OTHER");
  if (!otherListed) notes.add(...detailNote(spec.subjects, spec.subjectDetail));
  const violators: Holding[] = [];
  const unknown: Unknown[] = [];
  for (const h of p.holdings) {
    const verdicts = spec.subjects.map((subject): Match =>
      subject === "OTHER" ? { status: "UNKNOWN", reason: `OTHER${quoted(spec.subjectDetail)} has no computable definition` } : matches(h, subject, ctx),
    );
    for (const v of verdicts) if (!isUnknown(v)) notes.add(...v.assumptions);
    if (verdicts.some((v) => v.status === "MATCH")) {
      if (spec.mode === "PROHIBIT") violators.push(h);
      continue;
    }
    const doubt = verdicts.find(isUnknown);
    if (doubt !== undefined) unknown.push({ holding: h, why: doubt.reason });
    else if (spec.mode === "ALLOW_ONLY") violators.push(h);
  }
  const cashListed = spec.subjects.some(cashBalanceIn);
  if (p.cashCents !== 0n && (spec.mode === "PROHIBIT") === cashListed) {
    notes.add("The cash balance is not an investment, so the list does not apply to it");
  }
  if (violators.length === 0 && unknown.length > 0) {
    return gap(`Cannot classify every holding: ${describeUnknown(unknown)}`, unknown.map((u) => u.holding));
  }
  if (unknown.length > 0) notes.add(notTested(unknown));
  return {
    ok: true,
    status: violators.length > 0 ? "FAIL" : "PASS",
    measured: `${violators.length} of ${p.holdings.length} holdings`,
    basis: spec.mode === "PROHIBIT" ? "Holdings in a prohibited category" : "Holdings outside the allowed categories",
    headroom: null,
    numeratorCents: null,
    denominatorCents: null,
    contributors: violators,
  };
}

/** Every holding the floor applies to must hold the minimum effective rating under the rule's policy. */
function ratingFloor(spec: SpecOf<"RATING_FLOOR">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  const other = undefinedCategory([spec.appliesTo], null);
  if (other !== null) return other;
  const selection = select(p.holdings, spec.appliesTo, [], matchContext(p, spec.policy), notes);
  const floorNotch = notchOf(spec.minimum);
  const rated: Array<{ readonly holding: Holding; readonly notch: number }> = [];
  const failing: Holding[] = [];
  const unknown: Unknown[] = [...selection.unknown];
  let unratedFails = false;
  for (const h of selection.kept) {
    const rating = effectiveRating(h.ratings, spec.policy);
    switch (rating.status) {
      case "RATED":
        notes.add(...rating.assumptions);
        rated.push({ holding: h, notch: rating.notch });
        if (rating.notch > floorNotch) failing.push(h);
        break;
      case "UNRATED_FAILS":
        failing.push(h);
        unratedFails = true;
        break;
      case "UNRATED_EXCLUDED":
        break;
      case "UNRATED_UNKNOWN":
        unknown.push({ holding: h, why: rating.reason });
        break;
      default: {
        const unreachable: never = rating;
        throw new Error(`unknown rating status ${JSON.stringify(unreachable)}`);
      }
    }
  }
  if (failing.length === 0 && unknown.length > 0) {
    return gap(`Cannot rate every holding in ${spec.appliesTo}: ${describeUnknown(unknown)}`, unknown.map((u) => u.holding));
  }
  if (unknown.length > 0) notes.add(notTested(unknown));
  const worst = rated.reduce((w, r) => Math.max(w, r.notch), 0); // 0 when nothing is rated
  return {
    ok: true,
    status: failing.length > 0 ? "FAIL" : "PASS",
    measured: unratedFails ? "unrated" : worst === 0 ? "none" : symbolOf(worst),
    basis: rated.length === 0 && !unratedFails ? `No rated holdings in ${spec.appliesTo}` : `Lowest effective rating among holdings in ${spec.appliesTo}`,
    headroom: unratedFails || worst === 0 ? null : notchesText(ratio(BigInt(floorNotch - worst))),
    numeratorCents: null,
    denominatorCents: null,
    contributors: failing.length > 0 ? failing : rated.filter((r) => r.notch === worst).map((r) => r.holding),
  };
}

function describeNotch(value: Rational, minimum: number): string {
  if (value.d === 1n) return `${symbolOf(Number(value.n))} (notch ${value.n})`;
  const low = Number(floor(value));
  return `notch ${fixedBeside(value, [ratio(BigInt(minimum))], 2)}, between ${symbolOf(low)} and ${symbolOf(low + 1)}`;
}

/**
 * Market value weighted linear notch average (AAA = 1, one step per notch), the Bloomberg method in
 * domain notes 3.6. Holdings outside long term debt that carry no rating have no place on the scale
 * and are left out; unrated debt follows the rule's policy.
 */
function averageQuality(spec: SpecOf<"AVERAGE_QUALITY">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  switch (spec.method) {
    case "LINEAR_NOTCH":
      break;
    case "UNSTATED":
      notes.add("The averaging method is unstated; used the market value weighted linear notch average (AAA = 1, one step per notch)");
      break;
    case "WARF":
      return gap("WARF needs Moody's rating factors, which this engine does not hold");
    default: {
      const unreachable: never = spec.method;
      throw new Error(`unknown averaging method ${String(unreachable)}`);
    }
  }
  const items: Array<{ readonly holding: Holding; readonly notch: number }> = [];
  const unknown: Unknown[] = [];
  let leftOut = false;
  for (const h of p.holdings) {
    if (agencyNotches(h.ratings).length === 0 && !isLongTermDebt(h.assetClass)) {
      leftOut ||= h.marketValueCents !== 0n;
      continue;
    }
    const rating = effectiveRating(h.ratings, spec.policy);
    switch (rating.status) {
      case "RATED":
        notes.add(...rating.assumptions);
        items.push({ holding: h, notch: rating.notch });
        break;
      case "UNRATED_EXCLUDED":
        break;
      case "UNRATED_FAILS":
        unknown.push({ holding: h, why: "unrated, and treating unrated holdings as failing gives them no notch to average" });
        break;
      case "UNRATED_UNKNOWN":
        unknown.push({ holding: h, why: rating.reason });
        break;
      default: {
        const unreachable: never = rating;
        throw new Error(`unknown rating status ${JSON.stringify(unreachable)}`);
      }
    }
  }
  if (leftOut) notes.add("Holdings with no rating outside long term debt (equity, funds, cash equivalents and similar) are left out of the average");
  if (unknown.length > 0) return gap(`Cannot rate every holding: ${describeUnknown(unknown)}`, unknown.map((u) => u.holding));
  const negative = items.filter((i) => i.holding.marketValueCents < 0n).map((i) => i.holding);
  if (negative.length > 0) return gap("A market value weighted average needs nonnegative weights, and some rated holdings are short", negative);
  const weight = items.reduce((sum, i) => sum + i.holding.marketValueCents, 0n);
  if (weight === 0n) return gap("No rated holding has a value to average");
  const average = ratio(items.reduce((sum, i) => sum + i.holding.marketValueCents * BigInt(i.notch), 0n), weight);
  const minimum = notchOf(spec.minimum);
  const passes = compare(average, ratio(BigInt(minimum))) <= 0; // a smaller notch is a better rating
  if ((floor(add(average, ratio(1n, 2n))) <= BigInt(minimum)) !== passes) {
    notes.add("The average is compared unrounded; rounding it to the nearest notch would change the outcome, and the rule states no rounding");
  }
  return {
    ok: true,
    status: passes ? "PASS" : "FAIL",
    measured: describeNotch(average, minimum),
    basis: `Market value weighted average notch of ${items.length} rated holdings, AAA = 1`,
    headroom: notchesText(sub(ratio(BigInt(minimum)), average)),
    numeratorCents: null,
    denominatorCents: null,
    contributors: items.map((i) => i.holding),
  };
}

// Years to maturity, counted as whole years to the last anniversary of the as of date on or before
// maturity plus the elapsed share of the next year in days. Whole year limits then read as calendar
// years: a bond maturing exactly ten years out measures exactly 10, leap days or not.
const YEAR_FRACTION =
  "Years to maturity count whole years from the as of date to the last anniversary before maturity, plus the elapsed share of the next year in days";

function lastDayOfMonth(year: number, month: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, 0); // day 0 of the next month
  return date.getUTCDate();
}

function addYears(date: IsoDate, years: number): IsoDate {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  const year = y + years;
  const day = Math.min(d, lastDayOfMonth(year, m)); // 29 February becomes 28 February in other years
  return `${String(year).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const daysBetween = (from: IsoDate, to: IsoDate): number => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

function yearsBetween(from: IsoDate, to: IsoDate): Rational {
  let whole = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  if (addYears(from, whole) > to) whole -= 1;
  const anchor = addYears(from, whole);
  const next = addYears(from, whole + 1);
  return add(ratio(BigInt(whole)), ratio(BigInt(daysBetween(anchor, to)), BigInt(daysBetween(anchor, next))));
}

function yearsToMaturity(asOf: IsoDate, h: Holding): Rational | string {
  if (h.maturityDate === undefined) return "no maturity date";
  if (h.maturityDate < asOf) return "a maturity date before the as of date";
  return yearsBetween(asOf, h.maturityDate);
}

const durationOf = (h: Holding): Rational | string => (h.durationYears === undefined ? "no duration" : decimal(h.durationYears));

function portfolioMetric(spec: SpecOf<"PORTFOLIO_METRIC">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  if (spec.limit.unit !== "YEARS") return gap(`A duration or maturity limit needs YEARS, not ${spec.limit.unit}`);
  const other = undefinedCategory([spec.universe], null);
  if (other !== null) return other;
  const selection = select(p.holdings, spec.universe, [], matchContext(p, null), notes);
  switch (spec.metric) {
    case "AVERAGE_DURATION":
      return averageYears(spec, p, selection, notes, durationOf, "duration");
    case "AVERAGE_MATURITY":
      notes.add(YEAR_FRACTION);
      return averageYears(spec, p, selection, notes, (h) => yearsToMaturity(p.asOf, h), "years to maturity");
    case "MAXIMUM_MATURITY":
      return longestMaturity(spec, p, selection, notes);
    default: {
      const unreachable: never = spec.metric;
      throw new Error(`unknown metric ${String(unreachable)}`);
    }
  }
}

function averageYears(
  spec: SpecOf<"PORTFOLIO_METRIC">,
  p: PortfolioSnapshot,
  selection: Selection,
  notes: Notes,
  read: (h: Holding) => Rational | string,
  what: string,
): Measured | Gap {
  if (cashBalanceIn(spec.universe) && p.cashCents !== 0n) notes.add(`The cash balance has no ${what}, so it is outside the average`);
  const unknown: Unknown[] = [...selection.unknown];
  const items: Array<{ readonly holding: Holding; readonly years: Rational }> = [];
  for (const h of selection.kept) {
    const years = read(h);
    if (typeof years === "string") unknown.push({ holding: h, why: years });
    else items.push({ holding: h, years });
  }
  if (unknown.length > 0) return gap(`Cannot measure ${what} for every holding in ${spec.universe}: ${describeUnknown(unknown)}`, unknown.map((u) => u.holding));
  const negative = items.filter((i) => i.holding.marketValueCents < 0n).map((i) => i.holding);
  if (negative.length > 0) return gap("A market value weighted average needs nonnegative weights, and some holdings are short", negative);
  const weight = items.reduce((sum, i) => sum + i.holding.marketValueCents, 0n);
  if (weight === 0n) return gap(`No holding in ${spec.universe} has a value to average`);
  const weighted = items.reduce((sum, i) => add(sum, mul(ratio(i.holding.marketValueCents), i.years)), ZERO);
  const judged = judge(mul(weighted, ratio(1n, weight)), spec.limit);
  return {
    ok: true,
    status: judged.satisfied ? "PASS" : "FAIL",
    measured: judged.measured,
    basis: `Market value weighted average ${what} of ${items.length} holdings in ${spec.universe}`,
    headroom: judged.headroom,
    numeratorCents: null,
    denominatorCents: null,
    contributors: items.map((i) => i.holding),
  };
}

/** A per holding cap on years to maturity; the longest holding is the measure. */
function longestMaturity(spec: SpecOf<"PORTFOLIO_METRIC">, p: PortfolioSnapshot, selection: Selection, notes: Notes): Measured | Gap {
  if (side(spec.limit.cmp) === "MIN") return gap("A maximum maturity caps each holding, so a minimum has no defined meaning");
  notes.add(YEAR_FRACTION);
  const unknown: Unknown[] = [...selection.unknown];
  const items: Array<{ readonly holding: Holding; readonly years: Rational }> = [];
  for (const h of selection.kept) {
    const years = yearsToMaturity(p.asOf, h);
    if (typeof years === "string") unknown.push({ holding: h, why: years });
    else items.push({ holding: h, years });
  }
  const threshold = decimal(spec.limit.value);
  const failing = items.filter((i) => !satisfies(compare(i.years, threshold), spec.limit.cmp)).map((i) => i.holding);
  if (failing.length === 0 && unknown.length > 0) {
    return gap(`Cannot measure years to maturity for every holding in ${spec.universe}: ${describeUnknown(unknown)}`, unknown.map((u) => u.holding));
  }
  if (unknown.length > 0) notes.add(notTested(unknown));
  const longest = items.reduce<Rational | null>((max, i) => (max === null || compare(i.years, max) > 0 ? i.years : max), null);
  if (longest === null) {
    return { ok: true, status: "PASS", measured: "none", basis: `No holdings in ${spec.universe}`, headroom: null, numeratorCents: null, denominatorCents: null, contributors: [] };
  }
  const judged = judge(longest, spec.limit);
  return {
    ok: true,
    status: failing.length > 0 ? "FAIL" : "PASS",
    measured: judged.measured,
    basis: `Longest years to maturity among ${items.length} holdings in ${spec.universe}`,
    headroom: judged.headroom,
    numeratorCents: null,
    denominatorCents: null,
    contributors: failing.length > 0 ? failing : items.filter((i) => compare(i.years, longest) === 0).map((i) => i.holding),
  };
}

/** Exposure figures come from the risk system through externals; the engine only compares them. */
function exposureOf(measure: SpecOf<"LEVERAGE">["measure"], p: PortfolioSnapshot, notes: Notes): Got<{ readonly cents: bigint; readonly label: string }> {
  const e = p.externals;
  const need = (cents: bigint | undefined, field: string, label: string): Got<{ cents: bigint; label: string }> =>
    cents === undefined ? gap(`The rule limits ${label}, and the snapshot has no externals.${field}`) : ok({ cents, label });
  switch (measure) {
    case "GROSS_EXPOSURE":
      return need(e.grossExposureCents, "grossExposureCents", "gross exposure");
    case "NET_EXPOSURE":
      return need(e.netExposureCents, "netExposureCents", "net exposure");
    case "LONG_EXPOSURE":
      return need(e.longExposureCents, "longExposureCents", "long exposure");
    case "BORROWINGS":
      return need(e.borrowingsCents, "borrowingsCents", "borrowings");
    case "SHORT_EXPOSURE": {
      if (e.grossExposureCents === undefined || e.longExposureCents === undefined) {
        return gap("The rule limits short exposure, and the snapshot lacks externals.grossExposureCents or externals.longExposureCents to derive it");
      }
      notes.add("Short exposure is gross exposure minus long exposure");
      return ok({ cents: e.grossExposureCents - e.longExposureCents, label: "short exposure" });
    }
    default: {
      const unreachable: never = measure;
      throw new Error(`unknown leverage measure ${String(unreachable)}`);
    }
  }
}

function leverage(spec: SpecOf<"LEVERAGE">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  if (spec.window !== null) {
    const w = spec.window;
    return gap(`The limit turns on how long a level lasts (${w.maxDays} of ${w.outOfDays} ${w.dayType} days), which a single snapshot cannot show`);
  }
  const exposure = exposureOf(spec.measure, p, notes);
  if (!exposure.ok) return exposure;
  const amount = amountOf(exposure.value.cents, spec.limit, spec.denominator, spec.denominatorDetail, p, notes);
  if (!amount.ok) return amount;
  const judged = judge(amount.value.value, spec.limit);
  return {
    ok: true,
    status: judged.satisfied ? "PASS" : "FAIL",
    measured: judged.measured,
    basis: `${capitalized(exposure.value.label)}${against(amount.value, spec.limit.unit)}`,
    headroom: judged.headroom,
    numeratorCents: exposure.value.cents,
    denominatorCents: amount.value.base?.cents ?? null,
    contributors: [],
  };
}

/** A dollar cap on the value of a category. */
function absoluteAmount(spec: SpecOf<"ABSOLUTE_AMOUNT">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  if (spec.limit.unit !== "USD") return gap(`An absolute amount needs a limit in USD, not ${spec.limit.unit}`);
  const other = undefinedCategory([spec.subject], spec.subjectDetail);
  if (other !== null) return other;
  notes.add(...detailNote([spec.subject], spec.subjectDetail));
  const scope = allPlaced(select(p.holdings, spec.subject, [], matchContext(p, null), notes), "Cannot tell which holdings are in the category");
  if (!scope.ok) return scope;
  noteShorts(scope.value, notes);
  const withCash = cashBalanceIn(spec.subject) && p.cashCents !== 0n;
  const cents = total(scope.value) + (withCash ? p.cashCents : 0n);
  const judged = judge(ratio(cents, 100n), spec.limit);
  return {
    ok: true,
    status: judged.satisfied ? "PASS" : "FAIL",
    measured: judged.measured,
    basis: `${spec.subject}${withCash ? " including the cash balance" : ""}`,
    headroom: judged.headroom,
    numeratorCents: cents,
    denominatorCents: null,
    contributors: scope.value,
  };
}

/**
 * The share of an issue's outstanding securities the account owns, summed over holdings of the same
 * issue. Shares of different issues of one issuer are never added, because their outstanding amounts
 * differ and the snapshot does not carry them.
 */
function ownership(spec: SpecOf<"OWNERSHIP">, p: PortfolioSnapshot, notes: Notes): Measured | Gap {
  if (spec.limit.unit !== "PERCENT") return gap(`An ownership limit needs PERCENT, not ${spec.limit.unit}`);
  if (side(spec.limit.cmp) === "MIN") return gap("An ownership limit caps the share of any issue, so a minimum has no defined meaning");
  const other = undefinedCategory([spec.subject], null);
  if (other !== null) return other;
  const selection = select(p.holdings, spec.subject, [], matchContext(p, null), notes);
  const unknown: Unknown[] = [...selection.unknown];
  const issues = new Map<string, { share: Rational; holdings: Holding[]; labels: string[] }>();
  for (const h of selection.kept) {
    if (h.pctOfIssuerOutstanding === undefined) {
      unknown.push({ holding: h, why: "no share of the issue outstanding" });
      continue;
    }
    const entry = issues.get(h.issueId) ?? { share: ZERO, holdings: [], labels: [] };
    issues.set(h.issueId, {
      share: add(entry.share, decimal(h.pctOfIssuerOutstanding)),
      holdings: [...entry.holdings, h],
      labels: [...entry.labels, `${h.issueId} (${h.issuerName})`],
    });
  }
  const ranked = [...issues]
    .map(([issueId, e]) => ({ issueId, share: e.share, holdings: e.holdings, label: [...e.labels].sort(byText)[0] ?? issueId }))
    .sort((a, b) => compare(b.share, a.share) || byText(a.issueId, b.issueId));
  const threshold = decimal(spec.limit.value);
  const failing = ranked.filter((g) => !satisfies(compare(g.share, threshold), spec.limit.cmp));
  if (failing.length === 0 && unknown.length > 0) {
    return gap(`Cannot measure ownership for every holding in ${spec.subject}: ${describeUnknown(unknown)}`, unknown.map((u) => u.holding));
  }
  if (unknown.length > 0) notes.add(notTested(unknown));
  const largest = ranked[0];
  if (largest === undefined) {
    return { ok: true, status: "PASS", measured: "none", basis: `No holdings in ${spec.subject}`, headroom: null, numeratorCents: null, denominatorCents: null, contributors: [] };
  }
  const judged = judge(largest.share, spec.limit);
  return {
    ok: true,
    status: failing.length > 0 ? "FAIL" : "PASS",
    measured: judged.measured,
    basis: `Largest share of one issue outstanding: ${largest.label}`,
    headroom: judged.headroom,
    numeratorCents: null,
    denominatorCents: null,
    contributors: failing.length > 0 ? failing.flatMap((g) => g.holdings) : largest.holdings,
  };
}
