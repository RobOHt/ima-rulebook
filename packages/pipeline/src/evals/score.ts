// Score one model's extraction against the answer key.
//
// Usage: npx tsx packages/pipeline/src/evals/score.ts --model claude-sonnet-5-5 [--docs SJ-01,...]
// Writes evals/results/<model>.json and prints a summary.
//
// Three questions, following Ode's extraction evals: did it find each restriction (detection), did it
// get every slot right (strict), and does the compiled rulebook give the right answer on a given date
// (as of accuracy, the posting's own test). Deterministic checks only; no model judges anything here.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  addDays,
  compile,
  fold,
  ground,
  rulebookAsOf,
  side,
  type CompileDocument,
  type RuleSpec,
  type RuleVersion,
  type Span,
  type StatedRule,
} from "@ima/core";
import { canonicalizeScopes } from "../build/accounts.ts";
import { loadAgreements } from "../build/agreements.ts";
import type { ExtractionRecord } from "../extract/run.ts";
import type { IngestedDocument } from "../ingest/run.ts";
import type { ValidatedDocument } from "../validate/validate.ts";
import { GoldFile, type GoldDocument, type GoldRule } from "./gold-schema.ts";
import { SPLIT } from "./split.ts";

const ROOT = join(import.meta.dirname, "../../../..");
const TODAY = "2026-12-17";

// ---------- rule facts used for matching ----------

const limitOf = (spec: RuleSpec): { cmp: string; value: string; unit: string } | null => ("limit" in spec ? spec.limit : null);
const subjectOf = (spec: RuleSpec): string => {
  switch (spec.kind) {
    case "CONCENTRATION":
    case "TOP_N_CONCENTRATION":
    case "MIN_DISTINCT":
      return spec.groupBy;
    case "BUCKET":
    case "ABSOLUTE_AMOUNT":
    case "OWNERSHIP":
      return spec.subject;
    case "ELIGIBILITY":
      return `${spec.mode}:${[...spec.subjects].sort().join("+")}`;
    case "RATING_FLOOR":
      return `${spec.appliesTo}:${spec.minimum}`;
    case "AVERAGE_QUALITY":
      return spec.minimum;
    case "PORTFOLIO_METRIC":
      return spec.metric;
    case "LEVERAGE":
      return spec.measure;
    case "QUALITATIVE":
      return "";
    default: {
      const unreachable: never = spec;
      return String(unreachable);
    }
  }
};
const denominatorOf = (spec: RuleSpec): string | null => ("denominator" in spec ? spec.denominator : null);
const sameNumber = (a: string, b: string): boolean => Math.abs(Number(a) - Number(b)) < 1e-9;

/** A limit with MULTIPLE expressed as PERCENT (0.7 times surplus is 70% of surplus), so equal limits compare equal. */
function normalizedLimit(spec: RuleSpec): { cmp: string; value: number; unit: string } | null {
  const limit = limitOf(spec);
  if (limit === null) return null;
  return limit.unit === "MULTIPLE"
    ? { cmp: limit.cmp, value: Math.round(Number(limit.value) * 100 * 1e6) / 1e6, unit: "PERCENT" }
    : { cmp: limit.cmp, value: Number(limit.value), unit: limit.unit };
}

/** A rule's terms without free text, for comparing rulebooks whose keys may differ in slugs or suffixes. */
export function signature(spec: RuleSpec): string {
  const limit = normalizedLimit(spec);
  const bound = limit === null ? "" : `${side(limit.cmp as "LT")}:${limit.cmp}:${limit.value}:${limit.unit}`;
  return `${spec.kind}|${subjectOf(spec)}|${bound}`;
}

/** A quote that ends in a colon introduces a list; for pairing, it reaches over the list that follows. */
const LEAD_IN_REACH = 600;
function reach(span: Span): Span {
  return span.exact.trimEnd().endsWith(":") ? { ...span, end: span.end + LEAD_IN_REACH } : span;
}

function overlap(a: Span, b: Span): number {
  const x = reach(a);
  const y = reach(b);
  const inter = Math.max(0, Math.min(x.end, y.end) - Math.max(x.start, y.start));
  return inter / Math.max(1, Math.min(a.end - a.start, b.end - b.start));
}

/** Account scopes compared loosely: case, punctuation and legal suffixes do not matter. */
function sameScope(a: string | null, b: string | null): boolean {
  const norm = (s: string | null): string =>
    (s ?? "").toLowerCase().replace(/\b(ltd|limited|llc|l\.?l\.?c|inc|l\.?p|lp|company|co)\b\.?/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const x = norm(a);
  const y = norm(b);
  return x === y || (x.length > 0 && y.length > 0 && (x.includes(y) || y.includes(x)));
}

interface GoldWithSpan extends GoldRule {
  readonly span: Span;
}

interface Pair {
  readonly gold: GoldWithSpan;
  readonly found: StatedRule;
  readonly strict: boolean;
  readonly slots: Record<string, boolean | null>;
}

function slotsOf(gold: GoldWithSpan, found: StatedRule): Record<string, boolean | null> {
  const gl = normalizedLimit(gold.spec);
  const fl = normalizedLimit(found.spec);
  const gd = denominatorOf(gold.spec);
  const fd = denominatorOf(found.spec);
  return {
    kind: gold.spec.kind === found.spec.kind,
    subject: gold.spec.kind === found.spec.kind ? subjectOf(gold.spec) === subjectOf(found.spec) : false,
    value: gl === null ? null : fl !== null && Math.abs(gl.value - fl.value) < 1e-9,
    cmp: gl === null ? null : fl !== null && gl.cmp === fl.cmp,
    unit: gl === null ? null : fl !== null && gl.unit === fl.unit,
    denominator: gd === null || gd === "UNSTATED" ? null : fd === gd,
    timing: gold.timing === "UNSTATED" ? null : found.timing === gold.timing,
    scope: sameScope(gold.accountScope, found.accountScope),
    key: gold.key.replace(/#\d+$/, "") === found.key.replace(/#\d+$/, ""),
  };
}

/**
 * Pair extracted rules with key rules in two passes. First by place in the text: candidates whose
 * quotes overlap (a lead in quote reaches over its list), scored by agreement of key, kind, number
 * and subject. Then, among rules still unpaired, by key alone, so that a generic key such as
 * ELIGIBILITY/ALLOW_ONLY can never pull a rule away from the clause it actually quotes.
 */
function matchDocument(gold: readonly GoldWithSpan[], found: readonly StatedRule[]): { pairs: Pair[]; missed: GoldWithSpan[]; extra: StatedRule[] } {
  const usedG = new Set<number>();
  const usedF = new Set<number>();
  const pairs: Pair[] = [];

  const assign = (byPlace: boolean): void => {
    const candidates: Array<{ g: number; f: number; score: number }> = [];
    gold.forEach((g, gi) => {
      if (usedG.has(gi)) return;
      found.forEach((f, fi) => {
        if (usedF.has(fi)) return;
        const sameKey = g.key.replace(/#\d+$/, "") === f.key.replace(/#\d+$/, "");
        const lap = overlap(g.span, f.span);
        if (byPlace ? lap === 0 : !sameKey) return;
        const gl = normalizedLimit(g.spec);
        const fl = normalizedLimit(f.spec);
        const sameValue = gl !== null && fl !== null && Math.abs(gl.value - fl.value) < 1e-9;
        const sameKind = g.spec.kind === f.spec.kind;
        // A shared quote alone is not enough when both rules carry numbers that disagree and kinds differ.
        if (!sameKey && !sameKind && gl !== null && fl !== null && !sameValue) return;
        const score = (sameKey ? 4 : 0) + (sameKind ? 3 : 0) + (sameValue ? 2 : 0) + (subjectOf(g.spec) === subjectOf(f.spec) ? 1 : 0) + (sameScope(g.accountScope, f.accountScope) ? 0.5 : 0) + lap;
        candidates.push({ g: gi, f: fi, score });
      });
    });
    candidates.sort((a, b) => b.score - a.score);
    for (const c of candidates) {
      if (usedG.has(c.g) || usedF.has(c.f)) continue;
      usedG.add(c.g);
      usedF.add(c.f);
      const g = gold[c.g] as GoldWithSpan;
      const f = found[c.f] as StatedRule;
      const slots = slotsOf(g, f);
      const strict = slots.kind === true && slots.subject === true && slots.value !== false && slots.cmp !== false && slots.unit !== false;
      pairs.push({ gold: g, found: f, strict, slots });
    }
  };
  assign(true);
  assign(false);
  return {
    pairs,
    missed: gold.filter((_, i) => !usedG.has(i)),
    extra: found.filter((_, i) => !usedF.has(i)),
  };
}

// ---------- as of comparison ----------

function bookSignatures(book: readonly RuleVersion[]): string[] {
  return book.filter((v) => v.spec.kind !== "QUALITATIVE").map((v) => signature(v.spec)).sort();
}

function multisetDiff(a: readonly string[], b: readonly string[]): { onlyA: string[]; onlyB: string[] } {
  const counts = new Map<string, number>();
  for (const x of a) counts.set(x, (counts.get(x) ?? 0) + 1);
  const onlyB: string[] = [];
  for (const x of b) {
    const n = counts.get(x) ?? 0;
    if (n > 0) counts.set(x, n - 1);
    else onlyB.push(x);
  }
  const onlyA = [...counts].flatMap(([x, n]) => Array.from({ length: n }, () => x));
  return { onlyA, onlyB };
}

// ---------- splits and aggregates ----------



interface DocumentScore {
  agreementId: string;
  gold: { effectiveFrom: string | null; rules: number };
  found: { effectiveFrom: string | null; rules: number };
  matched: Array<{ strict: boolean }>;
}

/** Of the rules the key says are in force at each probe, how many the compiled extraction has, and the reverse. */
function ruleLevel(ps: ReadonlyArray<{ goldCount: number; foundCount: number; missing: string[] }>): { ruleRecall: number | null; rulePrecision: number | null } {
  const gold = ps.reduce((n, p) => n + p.goldCount, 0);
  const found = ps.reduce((n, p) => n + p.foundCount, 0);
  const right = ps.reduce((n, p) => n + (p.goldCount - p.missing.length), 0);
  return { ruleRecall: rate(right, gold), rulePrecision: rate(right, found) };
}

// ---------- main ----------

const rate = (num: number, den: number): number | null => (den === 0 ? null : Math.round((num / den) * 1000) / 1000);
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : (s[Math.floor((s.length - 1) / 2)] as number);
};

function main(): void {
  const { values } = parseArgs({ options: { run: { type: "string", default: "claude-sonnet-5-5.v2" }, docs: { type: "string" } } });
  const model = values.run; // a run id: <model>.<prompt version>
  const only = values.docs === undefined ? null : new Set(values.docs.split(","));
  const ingested = JSON.parse(readFileSync(join(ROOT, "data/documents.json"), "utf8")) as IngestedDocument[];
  const meta = new Map(ingested.map((d) => [d.docId, d]));
  const agreements = loadAgreements();
  const agreementOf = new Map(agreements.flatMap((a) => a.documents.map((id) => [id, a.id] as const)));

  const goldDocs = new Map<string, GoldDocument>();
  for (const file of readdirSync(join(ROOT, "evals/gold")).filter((f) => f.endsWith(".json"))) {
    for (const doc of GoldFile.parse(JSON.parse(readFileSync(join(ROOT, "evals/gold", file), "utf8"))).documents) goldDocs.set(doc.docId, doc);
  }

  const perDocument: unknown[] = [];
  const allPairs: Pair[] = [];
  const allMissed: GoldWithSpan[] = [];
  const allExtra: StatedRule[] = [];
  const goldStated: StatedRule[] = [];
  const goldCompileDocs: CompileDocument[] = [];
  const foundStated: StatedRule[] = [];
  const foundCompileDocs: CompileDocument[] = [];
  let effectiveRight = 0;
  let effectRight = 0;
  let docsScored = 0;
  let disqualified = 0;
  let kept = 0;
  let locatorTotal = 0;
  let locatorInside = 0;
  const costs: number[] = [];
  const latencies: number[] = [];

  for (const [docId, gold] of [...goldDocs].sort(([a], [b]) => a.localeCompare(b))) {
    if (only !== null && !only.has(docId)) continue;
    const info = meta.get(docId);
    const agreementId = agreementOf.get(docId);
    if (info === undefined || agreementId === undefined) throw new Error(`no metadata or agreement for ${docId}`);
    const text = readFileSync(join(ROOT, info.textPath), "utf8");
    const folded = fold(text);
    const raw = JSON.parse(readFileSync(join(ROOT, "data/validated", model, `${docId}.json`), "utf8")) as ValidatedDocument;
    const agreement = agreements.find((a) => a.id === agreementId);
    if (agreement === undefined) throw new Error(`${docId} has no agreement`);
    // Score the system as it ships: extracted scopes resolve against the account list before keys are compared.
    const validated: ValidatedDocument = { ...raw, rules: canonicalizeScopes(agreement, raw.rules) };
    const record = JSON.parse(readFileSync(join(ROOT, "data/extractions", model, `${docId}.json`), "utf8")) as ExtractionRecord;

    const goldRules: GoldWithSpan[] = gold.rules.map((r) => {
      const hit = ground(text, r.quote, 0, folded);
      if (hit === null) throw new Error(`${docId}: gold quote not found, run check-gold`);
      return { ...r, span: { docId, start: hit.start, end: hit.end, exact: text.slice(hit.start, hit.end) } };
    });
    const { pairs, missed, extra } = matchDocument(goldRules, validated.rules);
    allPairs.push(...pairs);
    allMissed.push(...missed);
    allExtra.push(...extra);

    docsScored++;
    if (gold.effectiveFrom === validated.effectiveFrom) effectiveRight++;
    if (gold.guidelineEffect === validated.guidelineEffect) effectRight++;
    disqualified += validated.disqualified.length;
    kept += validated.rules.length;
    costs.push(record.costUsd);
    latencies.push(record.durationMs);
    if (!record.whole) {
      for (const g of goldRules) {
        locatorTotal++;
        if (record.ranges.some(([s, e]) => g.span.start >= s && g.span.end <= e)) locatorInside++;
      }
    }

    goldStated.push(...goldRules.map((g): StatedRule => ({ docId, key: g.key, accountScope: g.accountScope, title: g.title, spec: g.spec, timing: g.timing, span: g.span, thresholdSpan: null, flags: [] })));
    goldCompileDocs.push({ id: docId, agreementId, effectiveFrom: gold.effectiveFrom, effectiveTo: gold.effectiveTo, filedOn: info.filedOn, effect: gold.guidelineEffect });
    foundStated.push(...validated.rules);
    foundCompileDocs.push({ id: docId, agreementId, effectiveFrom: validated.effectiveFrom, effectiveTo: validated.effectiveTo, filedOn: info.filedOn, effect: validated.guidelineEffect });

    perDocument.push({
      docId,
      agreementId,
      gold: { effectiveFrom: gold.effectiveFrom, guidelineEffect: gold.guidelineEffect, rules: goldRules.length },
      found: { effectiveFrom: validated.effectiveFrom, guidelineEffect: validated.guidelineEffect, rules: validated.rules.length, disqualified: validated.disqualified.length },
      matched: pairs.map((p) => ({ goldKey: p.gold.key, foundKey: p.found.key, strict: p.strict, slots: p.slots, goldSpan: [p.gold.span.start, p.gold.span.end], foundSpan: [p.found.span.start, p.found.span.end] })),
      missed: missed.map((g) => ({ key: g.key, kind: g.spec.kind, importance: g.importance, title: g.title, span: [g.span.start, g.span.end] })),
      extra: extra.map((f) => ({ key: f.key, kind: f.spec.kind, title: f.title, span: [f.span.start, f.span.end] })),
      costUsd: record.costUsd,
      durationMs: record.durationMs,
      whole: record.whole,
    });
  }

  // Detection and strict precision and recall.
  const goldTotal = allPairs.length + allMissed.length;
  const foundTotal = allPairs.length + allExtra.length;
  const strictPairs = allPairs.filter((p) => p.strict).length;
  const keyGold = [...allPairs.map((p) => p.gold), ...allMissed].filter((g) => g.importance === "KEY");
  const keyFound = allPairs.filter((p) => p.gold.importance === "KEY");
  const kinds = [...new Set([...allPairs.map((p) => p.gold.spec.kind), ...allMissed.map((g) => g.spec.kind), ...allExtra.map((f) => f.spec.kind)])].sort();
  const byKind = Object.fromEntries(
    kinds.map((kind) => {
      const tp = allPairs.filter((p) => p.gold.spec.kind === kind).length;
      const fn = allMissed.filter((g) => g.spec.kind === kind).length;
      const tpFound = allPairs.filter((p) => p.found.spec.kind === kind).length;
      const fp = allExtra.filter((f) => f.spec.kind === kind).length;
      const strict = allPairs.filter((p) => p.gold.spec.kind === kind && p.strict).length;
      return [kind, { gold: tp + fn, recall: rate(tp, tp + fn), precision: rate(tpFound, tpFound + fp), strictRecall: rate(strict, tp + fn) }];
    }),
  );
  const slotNames = ["kind", "subject", "value", "cmp", "unit", "denominator", "timing", "scope", "key"];
  const slots = Object.fromEntries(
    slotNames.map((name) => {
      const applicable = allPairs.map((p) => p.slots[name]).filter((v): v is boolean => v !== null && v !== undefined);
      return [name, { accuracy: rate(applicable.filter(Boolean).length, applicable.length), n: applicable.length }];
    }),
  );

  // As of accuracy on the compiled rulebooks.
  const goldBook = compile(goldCompileDocs, goldStated).versions;
  const foundBook = compile(foundCompileDocs, foundStated).versions;
  const probes: Array<{ agreementId: string; date: string; knownAt: string | null; exact: boolean; goldCount: number; foundCount: number; missing: string[]; extra: string[] }> = [];
  for (const agreement of agreements) {
    const docs = goldCompileDocs.filter((d) => d.agreementId === agreement.id && d.effectiveFrom !== null);
    if (docs.length === 0) continue;
    const dates = new Set<string>([TODAY]);
    const effective = [...new Set(docs.map((d) => d.effectiveFrom as string))].sort();
    effective.forEach((date, i) => {
      dates.add(date);
      dates.add(addDays(date, -1));
      const next = effective[i + 1];
      if (next !== undefined) {
        const mid = new Date((Date.parse(`${date}T00:00:00Z`) + Date.parse(`${next}T00:00:00Z`)) / 2).toISOString().slice(0, 10);
        dates.add(mid);
      }
    });
    for (const date of [...dates].sort()) {
      const g = bookSignatures(rulebookAsOf(goldBook, agreement.id, date));
      const f = bookSignatures(rulebookAsOf(foundBook, agreement.id, date));
      const { onlyA, onlyB } = multisetDiff(g, f);
      probes.push({ agreementId: agreement.id, date, knownAt: null, exact: onlyA.length === 0 && onlyB.length === 0, goldCount: g.length, foundCount: f.length, missing: onlyA, extra: onlyB });
    }
    // Retroactive instruments: ask about a date they cover as the record stood just before and after filing.
    for (const d of docs.filter((d) => (d.effectiveFrom as string) < d.filedOn)) {
      const date = d.effectiveFrom as string;
      for (const knownAt of [addDays(d.filedOn, -1), d.filedOn]) {
        const g = bookSignatures(rulebookAsOf(goldBook, agreement.id, date, knownAt));
        const f = bookSignatures(rulebookAsOf(foundBook, agreement.id, date, knownAt));
        const { onlyA, onlyB } = multisetDiff(g, f);
        probes.push({ agreementId: agreement.id, date, knownAt, exact: onlyA.length === 0 && onlyB.length === 0, goldCount: g.length, foundCount: f.length, missing: onlyA, extra: onlyB });
      }
    }
  }
  const asOf = {
    probes: probes.length,
    exact: rate(probes.filter((p) => p.exact).length, probes.length),
    knownAtProbes: probes.filter((p) => p.knownAt !== null).length,
    knownAtExact: rate(probes.filter((p) => p.knownAt !== null && p.exact).length, probes.filter((p) => p.knownAt !== null).length),
    ...ruleLevel(probes),
    byAgreement: Object.fromEntries(
      agreements.map((a) => {
        const ps = probes.filter((p) => p.agreementId === a.id);
        return [a.id, { probes: ps.length, exact: rate(ps.filter((p) => p.exact).length, ps.length) }];
      }),
    ),
  };

  const splits = Object.fromEntries(
    (["dev", "holdout"] as const).map((split) => {
      const docs = (perDocument as DocumentScore[]).filter((d) => SPLIT[d.agreementId] === split);
      const ps = probes.filter((p) => SPLIT[p.agreementId] === split);
      const matched = docs.reduce((n, d) => n + d.matched.length, 0);
      const strictN = docs.reduce((n, d) => n + d.matched.filter((m) => m.strict).length, 0);
      const goldN = docs.reduce((n, d) => n + d.gold.rules, 0);
      const foundN = docs.reduce((n, d) => n + d.found.rules, 0);
      return [split, {
        agreements: Object.entries(SPLIT).filter(([, v]) => v === split).map(([k]) => k),
        documents: docs.length,
        detection: { recall: rate(matched, goldN), precision: rate(matched, foundN) },
        strict: { recall: rate(strictN, goldN), precision: rate(strictN, foundN) },
        effectiveFrom: rate(docs.filter((d) => d.gold.effectiveFrom === d.found.effectiveFrom).length, docs.length),
        asOf: { probes: ps.length, exact: rate(ps.filter((p) => p.exact).length, ps.length), ...ruleLevel(ps) },
      }];
    }),
  );

  const totalCost = costs.reduce((s, c) => s + c, 0);
  const result = {
    model,
    scoredAt: new Date().toISOString(),
    documents: docsScored,
    detection: { gold: goldTotal, found: foundTotal, matched: allPairs.length, recall: rate(allPairs.length, goldTotal), precision: rate(allPairs.length, foundTotal), keyRecall: rate(keyFound.length, keyGold.length) },
    strict: { recall: rate(strictPairs, goldTotal), precision: rate(strictPairs, foundTotal) },
    byKind,
    slots,
    documentFacts: { effectiveFrom: rate(effectiveRight, docsScored), guidelineEffect: rate(effectRight, docsScored) },
    grounding: { kept, disqualified, disqualificationRate: rate(disqualified, kept + disqualified) },
    locator: { goldQuotesInLongDocs: locatorTotal, insideExcerpt: rate(locatorInside, locatorTotal) },
    cost: { totalUsd: Math.round(totalCost * 10000) / 10000, perDocumentUsd: Math.round((totalCost / Math.max(1, docsScored)) * 10000) / 10000, medianLatencyMs: median(latencies) },
    asOf,
    splits,
    perDocument,
    probes,
  };
  mkdirSync(join(ROOT, "evals/results"), { recursive: true });
  writeFileSync(join(ROOT, "evals/results", `${model}.json`), `${JSON.stringify(result, null, 1)}\n`, "utf8");

  const pct = (x: number | null): string => (x === null ? "  n/a" : `${(x * 100).toFixed(1)}%`.padStart(6));
  console.log(`${model}: ${docsScored} documents, ${goldTotal} gold rules, ${foundTotal} extracted`);
  console.log(`detection recall ${pct(result.detection.recall)}  precision ${pct(result.detection.precision)}  KEY recall ${pct(result.detection.keyRecall)}`);
  console.log(`strict    recall ${pct(result.strict.recall)}  precision ${pct(result.strict.precision)}`);
  console.log(`slots     ${slotNames.map((n) => `${n} ${pct((slots as Record<string, { accuracy: number | null }>)[n]?.accuracy ?? null)}`).join("  ")}`);
  console.log(`documents effective date ${pct(result.documentFacts.effectiveFrom)}  guideline effect ${pct(result.documentFacts.guidelineEffect)}`);
  console.log(`grounding disqualified ${disqualified}/${kept + disqualified}  locator recall ${pct(result.locator.insideExcerpt)} (${locatorTotal} gold quotes in long documents)`);
  console.log(`as of     ${probes.length} probes exact ${pct(asOf.exact)}  known-at probes ${asOf.knownAtProbes} exact ${pct(asOf.knownAtExact)}`);
  console.log(`          rules right at probe dates: recall ${pct(asOf.ruleRecall)} precision ${pct(asOf.rulePrecision)}`);
  for (const [name, v] of Object.entries(splits)) console.log(`split ${name.padEnd(8)} ${v.documents} docs  detection R${pct(v.detection.recall)} P${pct(v.detection.precision)}  strict R${pct(v.strict.recall)} P${pct(v.strict.precision)}  eff ${pct(v.effectiveFrom)}  as of exact ${pct(v.asOf.exact)} rule R${pct(v.asOf.ruleRecall)} P${pct(v.asOf.rulePrecision)}`);
  for (const [id, v] of Object.entries(asOf.byAgreement)) console.log(`          ${id.padEnd(34)} ${String(v.probes).padStart(3)} probes exact ${pct(v.exact)}`);
  console.log(`by kind   ${Object.entries(byKind).map(([k, v]) => `${k} R${pct(v.recall)} P${pct(v.precision)} (${v.gold})`).join("\n          ")}`);
  console.log(`cost      $${result.cost.totalUsd} total, $${result.cost.perDocumentUsd} per document, median ${(result.cost.medianLatencyMs / 1000).toFixed(1)} s`);
}

main();
