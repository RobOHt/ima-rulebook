// Validation: the boundary where untrusted model output becomes trusted rulebook input.
//
// A candidate survives only if (1) its quote is found in the document's normalized text, (2) it
// converts into a complete canonical RuleSpec, and (3) its number, when it has one, appears in the
// words it quotes. Survivors become StatedRules with spans; everything else is kept with the reason
// it was disqualified, because the disqualification rate is reported as an upper bound on how often
// the extractor makes things up.

import {
  IsoDate,
  RuleSpec,
  fold,
  ground,
  ruleKey,
  type DocumentKind,
  type GuidelineEffect,
  type Provision,
  type Span,
  type StatedRule,
  type Timing,
} from "@ima/core";
import { LlmExtraction, type LlmRule } from "../extract/llm-schema.ts";

export type DisqualificationReason = "QUOTE_NOT_FOUND" | "INCOMPLETE_SPEC" | "NUMBER_NOT_IN_QUOTE";

export interface Disqualified {
  readonly title: string;
  readonly kind: string;
  readonly reason: DisqualificationReason;
  readonly detail: string;
  readonly candidate: LlmRule;
}

export interface ValidatedDocument {
  readonly docId: string;
  readonly kind: DocumentKind;
  readonly title: string;
  readonly datedAsOf: string | null;
  readonly effectiveFrom: string | null;
  readonly effectiveTo: string | null;
  readonly effectSpan: Span | null;
  readonly guidelineEffect: GuidelineEffect;
  readonly priorInstruments: string | null;
  readonly rules: StatedRule[];
  readonly provisions: Provision[];
  readonly disqualified: Disqualified[];
  readonly flags: string[];
}

export function validateExtraction(docId: string, text: string, raw: unknown): ValidatedDocument {
  const extraction = LlmExtraction.parse(raw);
  const folded = fold(text);
  const flags: string[] = [];

  const doc = extraction.document;
  const effectiveFrom = parseIsoDate(doc.effectiveFrom);
  const effectiveTo = parseIsoDate(doc.effectiveTo);
  if (doc.effectiveFrom !== null && effectiveFrom === null) flags.push(`EFFECTIVE_FROM_UNPARSEABLE:${doc.effectiveFrom}`);
  if (effectiveFrom === null) flags.push("EFFECTIVE_FROM_MISSING");
  const effectSpan = doc.effectiveQuote === null ? null : toSpan(docId, text, doc.effectiveQuote, folded);
  if (doc.effectiveQuote !== null && effectSpan === null) flags.push("EFFECTIVE_QUOTE_NOT_FOUND");

  const rules: StatedRule[] = [];
  const disqualified: Disqualified[] = [];
  const seen = new Set<string>();

  for (const candidate of extraction.rules) {
    const span = toSpan(docId, text, candidate.quote, folded);
    if (span === null) {
      disqualified.push({ title: candidate.title, kind: candidate.kind, reason: "QUOTE_NOT_FOUND", detail: candidate.quote.slice(0, 160), candidate });
      continue;
    }
    const built = buildSpec(candidate);
    if (!built.ok) {
      disqualified.push({ title: candidate.title, kind: candidate.kind, reason: "INCOMPLETE_SPEC", detail: built.error, candidate });
      continue;
    }
    const value = "limit" in built.spec ? built.spec.limit.value : null;
    const thresholdSpan = candidate.thresholdQuote === null ? null : toSpan(docId, text, candidate.thresholdQuote, folded, span.start);
    const ruleFlags: string[] = [...built.flags];
    if (candidate.thresholdQuote !== null && thresholdSpan === null) ruleFlags.push("THRESHOLD_QUOTE_NOT_FOUND");
    if (value !== null) {
      const evidence = `${thresholdSpan?.exact ?? ""} ${span.exact}`;
      if (!mentionsNumber(evidence, value)) {
        disqualified.push({ title: candidate.title, kind: candidate.kind, reason: "NUMBER_NOT_IN_QUOTE", detail: `value ${value} not in quoted words`, candidate });
        continue;
      }
    }
    if (candidate.ambiguity !== null) ruleFlags.push("AMBIGUITY_NOTED");
    for (const spec of splitProhibitions(built.spec)) {
      let key = ruleKey(spec, candidate.accountScope, candidate.title);
      const fingerprint = `${key}|${JSON.stringify(spec)}|${candidate.timing}`;
      if (seen.has(fingerprint)) continue; // the same restriction stated twice in one document
      seen.add(fingerprint);
      // Two different restrictions on one key in one document must both survive, visibly.
      const flagsForRule = [...ruleFlags];
      if (rules.some((r) => r.key === key)) {
        let n = 2;
        while (rules.some((r) => r.key === `${key}#${n}`)) n++;
        key = `${key}#${n}`;
        flagsForRule.push("DUPLICATE_KEY");
      }
      rules.push({
        docId,
        key,
        accountScope: candidate.accountScope,
        title: candidate.title,
        spec,
        timing: candidate.timing as Timing,
        span,
        thresholdSpan,
        flags: flagsForRule,
      });
    }
  }

  const provisions: Provision[] = [];
  for (const p of extraction.provisions) {
    const span = toSpan(docId, text, p.quote, folded);
    if (span === null) {
      flags.push(`PROVISION_QUOTE_NOT_FOUND:${p.kind}`);
      continue;
    }
    provisions.push({
      kind: p.kind,
      appliesTo: p.appliesTo,
      days: p.days !== null && p.days > 0 ? p.days : null,
      dayType: p.dayType,
      anchor: p.anchor,
      statement: p.statement,
      span,
    });
  }

  return {
    docId,
    kind: doc.kind,
    title: doc.title,
    datedAsOf: parseIsoDate(doc.datedAsOf),
    effectiveFrom,
    effectiveTo,
    effectSpan,
    guidelineEffect: doc.guidelineEffect,
    priorInstruments: doc.priorInstruments,
    rules,
    provisions,
    disqualified,
    flags,
  };
}

function parseIsoDate(value: string | null): string | null {
  if (value === null) return null;
  const parsed = IsoDate.safeParse(value.trim());
  if (!parsed.success) return null;
  const date = new Date(`${parsed.data}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== parsed.data ? null : parsed.data;
}

function toSpan(docId: string, text: string, quote: string, folded: ReturnType<typeof fold>, near = 0): Span | null {
  const hit = ground(text, quote, near, folded);
  if (hit === null) return null;
  return { docId, start: hit.start, end: hit.end, exact: text.slice(hit.start, hit.end) };
}

/** "No preferred or common equity" becomes one prohibition per category, sharing its quote. */
function splitProhibitions(spec: RuleSpec): RuleSpec[] {
  if (spec.kind !== "ELIGIBILITY" || spec.mode !== "PROHIBIT" || spec.subjects.length < 2) return [spec];
  return spec.subjects.map((subject) => ({ ...spec, subjects: [subject], subjectDetail: subject === "OTHER" ? spec.subjectDetail : null }));
}

// ---------- canonical specification ----------

type Built = { ok: true; spec: RuleSpec; flags: string[] } | { ok: false; error: string };

function normalizeNumber(raw: string | null): string | null {
  if (raw === null) return null;
  const cleaned = raw.replace(/[%$,\s]/g, "").replace(/x$/i, "");
  return /^\d+(\.\d+)?$/.test(cleaned) ? cleaned.replace(/^0+(?=\d)/, "") : null;
}

function buildSpec(c: LlmRule): Built {
  const flags: string[] = [];
  const value = normalizeNumber(c.value);
  const limit = value !== null && c.cmp !== null && c.unit !== null ? { cmp: c.cmp, value, unit: c.unit } : null;
  const needLimit = (): string | null => (limit === null ? `missing limit (cmp ${String(c.cmp)}, value ${String(c.value)}, unit ${String(c.unit)})` : null);

  let approvalAbove = normalizeNumber(c.approvalAbove);
  if (approvalAbove !== null && limit !== null && limit.unit === "PERCENT" && Number(approvalAbove) < 1 && Number(limit.value) >= 1) {
    approvalAbove = String(Math.round(Number(approvalAbove) * 10_000) / 100);
    flags.push("APPROVAL_LEVEL_RESCALED");
  }

  const candidate: unknown = (() => {
    switch (c.kind) {
      case "CONCENTRATION":
        return {
          kind: c.kind, groupBy: c.groupBy, universe: c.universe ?? "ALL_INVESTMENTS", exempt: c.exempt,
          denominator: c.denominator ?? "UNSTATED", denominatorDetail: c.denominatorDetail, limit, approvalAbove,
        };
      case "BUCKET":
        return { kind: c.kind, subject: c.subject, subjectDetail: c.subjectDetail, denominator: c.denominator ?? "UNSTATED", denominatorDetail: c.denominatorDetail, limit };
      case "TOP_N_CONCENTRATION":
        return { kind: c.kind, groupBy: c.groupBy, n: c.n, denominator: c.denominator ?? "UNSTATED", denominatorDetail: c.denominatorDetail, limit };
      case "MIN_DISTINCT":
        return { kind: c.kind, groupBy: c.groupBy, limit };
      case "ELIGIBILITY":
        return { kind: c.kind, mode: c.eligibilityMode, subjects: c.subjects.length > 0 ? c.subjects : c.subject === null ? [] : [c.subject], subjectDetail: c.subjectDetail };
      case "RATING_FLOOR":
        return { kind: c.kind, appliesTo: c.subject ?? c.universe ?? "ALL_INVESTMENTS", minimum: c.ratingMinimum, policy: { combine: c.ratingCombine ?? "UNSTATED", unrated: c.ratingUnrated ?? "UNSTATED" } };
      case "AVERAGE_QUALITY":
        return { kind: c.kind, minimum: c.ratingMinimum, method: c.averageMethod ?? "UNSTATED", policy: { combine: c.ratingCombine ?? "UNSTATED", unrated: c.ratingUnrated ?? "UNSTATED" } };
      case "PORTFOLIO_METRIC":
        return { kind: c.kind, metric: c.metric, universe: c.universe ?? c.subject ?? "ALL_INVESTMENTS", limit };
      case "LEVERAGE":
        return {
          kind: c.kind, measure: c.leverageMeasure, denominator: c.denominator ?? "UNSTATED", denominatorDetail: c.denominatorDetail, limit,
          window: c.windowMaxDays === null ? null : { maxDays: c.windowMaxDays, outOfDays: c.windowOutOfDays ?? c.windowMaxDays, dayType: c.windowDayType ?? "UNSTATED" },
        };
      case "ABSOLUTE_AMOUNT":
        return { kind: c.kind, subject: c.subject, subjectDetail: c.subjectDetail, limit };
      case "OWNERSHIP":
        return { kind: c.kind, subject: c.subject, limit };
      case "QUALITATIVE":
        return { kind: c.kind, statement: c.statement ?? c.title };
      default: {
        const unreachable: never = c.kind;
        return { kind: unreachable };
      }
    }
  })();

  const limited = ["CONCENTRATION", "BUCKET", "TOP_N_CONCENTRATION", "MIN_DISTINCT", "PORTFOLIO_METRIC", "LEVERAGE", "ABSOLUTE_AMOUNT", "OWNERSHIP"];
  if (limited.includes(c.kind)) {
    const missing = needLimit();
    if (missing !== null) return { ok: false, error: missing };
  }
  const parsed = RuleSpec.safeParse(candidate);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  return { ok: true, spec: parsed.data, flags };
}

// ---------- number evidence ----------

const UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function words(n: number): string[] {
  if (!Number.isInteger(n) || n < 0) return [];
  if (n < 20) return [UNITS[n] ?? ""];
  if (n < 100) {
    const tens = TENS[Math.floor(n / 10)] ?? "";
    const unit = n % 10;
    return unit === 0 ? [tens] : [`${tens}-${UNITS[unit]}`, `${tens} ${UNITS[unit]}`];
  }
  if (n === 100) return ["one hundred", "hundred"];
  return [];
}

const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/**
 * Whether `text` states the decimal `value` in a common written form: as digits (ignoring commas,
 * trailing zeros and table cell separators, so "10 | %" and "0.60" count), scaled by "million",
 * as a fraction of one written as a percentage or the reverse ("0.60" for 60), or in words.
 */
export function mentionsNumber(text: string, value: string): boolean {
  const haystack = text.toLowerCase().replace(/\s*\|\s*/g, " ").replace(/(\d),(?=\d{3}\b)/g, "$1");
  const target = Number(value);
  if (!Number.isFinite(target)) return false;

  for (const match of haystack.matchAll(/(\d+(?:\.\d+)?)(\s*million)?/g)) {
    const base = Number(match[1]);
    const found = match[2] === undefined ? base : base * 1_000_000;
    if (close(found, target) || close(found * 100, target) || close(found, target * 100)) return true;
  }

  const forms: string[] = [];
  if (Number.isInteger(target)) forms.push(...words(target));
  if (!Number.isInteger(target) && target > 1 && target - Math.floor(target) === 0.5) {
    const whole = words(Math.floor(target))[0];
    if (whole !== undefined) forms.push(`${whole} and one-half`, `${whole} and one half`, `${whole} and a half`);
  }
  return forms.some((form) => form.length > 0 && new RegExp(`\\b${form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(haystack));
}
