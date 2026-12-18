// Rows of the runs table: one run's headline metrics for the whole corpus or one split.

import type { RunHeadline, Split } from "../data/files.ts";

export type RunScope = "overall" | Split;

/** Every column of the runs table; null where the scorer does not report the figure for this scope. */
export interface RunRow {
  readonly run: string;
  readonly documents: number | null;
  readonly detectionRecall: number | null;
  readonly detectionPrecision: number | null;
  readonly keyRecall: number | null;
  readonly strictRecall: number | null;
  readonly strictPrecision: number | null;
  readonly effectiveDate: number | null;
  readonly guidelineEffect: number | null;
  readonly asOfExact: number | null;
  readonly asOfRuleRecall: number | null;
  readonly asOfRulePrecision: number | null;
  readonly totalUsd: number | null;
  readonly perDocumentUsd: number | null;
  readonly medianLatencyMs: number | null;
}

export function runRow(run: RunHeadline, scope: RunScope): RunRow {
  if (scope === "overall") {
    return {
      run: run.run,
      documents: run.documents,
      detectionRecall: run.detection.recall,
      detectionPrecision: run.detection.precision,
      keyRecall: run.detection.keyRecall,
      strictRecall: run.strict.recall,
      strictPrecision: run.strict.precision,
      effectiveDate: run.documentFacts?.effectiveFrom ?? null,
      guidelineEffect: run.documentFacts?.guidelineEffect ?? null,
      asOfExact: run.asOf?.exact ?? null,
      asOfRuleRecall: run.asOf?.ruleRecall ?? null,
      asOfRulePrecision: run.asOf?.rulePrecision ?? null,
      totalUsd: run.cost.totalUsd,
      perDocumentUsd: run.cost.perDocumentUsd,
      medianLatencyMs: run.cost.medianLatencyMs,
    };
  }
  const split = run.splits?.[scope];
  return {
    run: run.run,
    documents: split?.documents ?? null,
    detectionRecall: split?.detection.recall ?? null,
    detectionPrecision: split?.detection.precision ?? null,
    keyRecall: null,
    strictRecall: split?.strict.recall ?? null,
    strictPrecision: split?.strict.precision ?? null,
    effectiveDate: split?.effectiveFrom ?? null,
    guidelineEffect: null,
    asOfExact: split?.asOf.exact ?? null,
    asOfRuleRecall: split?.asOf.ruleRecall ?? null,
    asOfRulePrecision: split?.asOf.rulePrecision ?? null,
    totalUsd: null,
    perDocumentUsd: null,
    medianLatencyMs: null,
  };
}

export interface RunName {
  readonly model: string;
  readonly prompt: string | null;
  readonly sample: number | null;
}

/** "claude-sonnet-5-5.v4.s2" as model, prompt version and repeat sample. */
export function parseRunName(run: string): RunName {
  const match = /^(.+?)\.(v\d+[\w-]*)(?:\.s(\d+))?$/.exec(run);
  if (match === null) return { model: run, prompt: null, sample: null };
  return { model: match[1] ?? run, prompt: match[2] ?? null, sample: match[3] === undefined ? null : Number(match[3]) };
}

/** Where a run sits in the story: the excerpt baseline, the prompt versions, the final run and its samples, the ablation, other models. */
export function runRank(run: string): number {
  const name = parseRunName(run);
  const version = Number(/^v(\d+)/.exec(name.prompt ?? "")?.[1] ?? 99);
  const locator = (name.prompt ?? "").includes("locator");
  if (!name.model.includes("sonnet")) return 1000 + version;
  if (locator) return version * 10 + (version <= 1 ? -1 : 9);
  return version * 10 + (name.sample ?? 0);
}

/** A short note for runs that are not a plain prompt version. */
export function runNote(run: string): string | null {
  const name = parseRunName(run);
  if (!name.model.includes("sonnet")) return "Model comparison";
  if ((name.prompt ?? "").includes("locator")) return name.prompt?.startsWith("v1") === true ? "Baseline, 60K excerpt" : "Ablation, 60K excerpt";
  return null;
}
