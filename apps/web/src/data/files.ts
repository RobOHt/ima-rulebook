// The shapes of the files under public/data, written by packages/pipeline/src/export/run.ts (and
// export/holdings.ts for holdings). Each decoder is the single place the app learns a file's shape.

import { DocumentKind, GuidelineEffect, Provision, RuleSpec, RuleVersion, Span, StatedRule, Timing } from "@ima/core";
import { arr, bool, fromZod, isoDate, literal, nullable, num, obj, oneOf, optional, record, str, tuple2, unknownValue, type Decoded } from "./decode.ts";

export const SPLITS = ["dev", "holdout"] as const;
export type Split = (typeof SPLITS)[number];

const account = obj({ scope: str, aliases: arr(str) });

const agreementShape = {
  id: str,
  relationship: str,
  title: str,
  documents: arr(str),
  reason: str,
  accounts: arr(account),
};

export const AgreementCore = obj(agreementShape);
export type AgreementCore = Decoded<typeof agreementShape>;

const agreementSummaryShape = {
  ...agreementShape,
  split: nullable(oneOf(SPLITS)),
  firstEffective: nullable(isoDate),
  lastEffective: nullable(isoDate),
  versionCount: num,
};
export const AgreementSummary = obj(agreementSummaryShape);
export type AgreementSummary = Decoded<typeof agreementSummaryShape>;

const documentShape = {
  docId: str,
  agreementId: str,
  title: str,
  kind: fromZod(DocumentKind),
  effectiveFrom: nullable(isoDate),
  effectiveTo: nullable(isoDate),
  datedAsOf: nullable(isoDate),
  filedOn: isoDate,
  effect: fromZod(GuidelineEffect),
  priorInstruments: nullable(str),
  secFilingUrl: str,
  secExhibitUrl: str,
  sha256: str,
  textSha256: str,
  textChars: num,
  ruleCount: num,
  goldEffectiveFrom: nullable(isoDate),
  goldEffect: nullable(fromZod(GuidelineEffect)),
  costUsd: num,
  durationMs: num,
  extracted: obj({ guidelineEffect: fromZod(GuidelineEffect), effectiveFrom: nullable(isoDate), effectiveTo: nullable(isoDate) }),
  reviews: arr(obj({ id: str, reviewer: str, reviewedOn: isoDate, reason: str, change: unknownValue, span: fromZod(Span) })),
};
export const DocumentMeta = obj(documentShape);
export type DocumentMeta = Decoded<typeof documentShape>;
export type ReviewNote = DocumentMeta["reviews"][number];

// ---------- Eval runs ----------

const rate = nullable(num);

const splitMetricsShape = {
  agreements: arr(str),
  documents: num,
  detection: obj({ recall: rate, precision: rate }),
  strict: obj({ recall: rate, precision: rate }),
  effectiveFrom: rate,
  asOf: obj({ probes: num, exact: rate, ruleRecall: rate, rulePrecision: rate }),
};
export type SplitMetrics = Decoded<typeof splitMetricsShape>;

const runShape = {
  run: str,
  model: optional(str),
  scoredAt: optional(str),
  documents: num,
  detection: obj({ gold: num, found: num, matched: num, recall: rate, precision: rate, keyRecall: rate }),
  strict: obj({ recall: rate, precision: rate }),
  byKind: optional(record(obj({ gold: num, recall: rate, precision: rate, strictRecall: rate }))),
  slots: optional(record(obj({ accuracy: rate, n: num }))),
  documentFacts: optional(obj({ effectiveFrom: rate, guidelineEffect: rate })),
  grounding: optional(obj({ kept: num, disqualified: num, disqualificationRate: rate })),
  cost: obj({ totalUsd: num, perDocumentUsd: num, medianLatencyMs: num }),
  asOf: optional(
    obj({
      probes: num,
      exact: rate,
      knownAtProbes: num,
      knownAtExact: rate,
      ruleRecall: rate,
      rulePrecision: rate,
      byAgreement: record(obj({ probes: num, exact: rate })),
    }),
  ),
  splits: optional(record(obj(splitMetricsShape))),
};
export const RunHeadline = obj(runShape);
export type RunHeadline = Decoded<typeof runShape>;

// ---------- index.json ----------

export const IndexFile = obj({
  generatedAt: str,
  finalRun: str,
  agreements: arr(AgreementSummary),
  documents: arr(DocumentMeta),
  skipped: arr(obj({ docId: str, reason: str })),
  runs: arr(RunHeadline),
});
export type IndexFile = ReturnType<typeof IndexFile>;

// ---------- rulebook/<agreementId>.json ----------

export const RulebookFile = obj({
  agreement: AgreementCore,
  documents: arr(DocumentMeta),
  versions: fromZod(RuleVersion.array()),
  provisions: record(fromZod(Provision.array())),
});
export type RulebookFile = ReturnType<typeof RulebookFile>;

// ---------- docs/<docId>.json ----------

const goldRuleShape = {
  key: str,
  title: str,
  accountScope: nullable(str),
  spec: fromZod(RuleSpec),
  timing: fromZod(Timing),
  importance: oneOf(["KEY", "MINOR"] as const),
  notes: nullable(str),
  span: nullable(fromZod(Span)),
};
export type GoldRule = Decoded<typeof goldRuleShape>;

export const DocFile = obj({
  ...documentShape,
  text: str,
  effectSpan: nullable(fromZod(Span)),
  rules: fromZod(StatedRule.array()),
  provisions: fromZod(Provision.array()),
  disqualified: arr(obj({ title: str, kind: str, reason: str, detail: optional(str) })),
  flags: arr(str),
  gold: nullable(
    obj({
      effectiveFrom: nullable(isoDate),
      effectiveTo: nullable(isoDate),
      guidelineEffect: fromZod(GuidelineEffect),
      notes: nullable(str),
      rules: arr(obj(goldRuleShape)),
    }),
  ),
});
export type DocFile = ReturnType<typeof DocFile>;

// ---------- evals.json ----------

const spanPair = tuple2(num, num);

const perDocumentShape = {
  docId: str,
  agreementId: str,
  gold: obj({ effectiveFrom: nullable(str), guidelineEffect: str, rules: num }),
  found: obj({ effectiveFrom: nullable(str), guidelineEffect: str, rules: num, disqualified: num }),
  matched: arr(obj({ goldKey: str, foundKey: str, strict: bool, slots: record(nullable(bool)), goldSpan: spanPair, foundSpan: spanPair })),
  missed: arr(obj({ key: str, kind: str, importance: oneOf(["KEY", "MINOR"] as const), title: str, span: spanPair })),
  extra: arr(obj({ key: str, kind: str, title: str, span: spanPair })),
  costUsd: num,
  durationMs: num,
};
export type PerDocument = Decoded<typeof perDocumentShape>;

const probeShape = {
  agreementId: str,
  date: isoDate,
  knownAt: nullable(isoDate),
  exact: bool,
  goldCount: num,
  foundCount: num,
  missing: arr(str),
  extra: arr(str),
};
export type Probe = Decoded<typeof probeShape>;

export const EvalsFile = obj({
  finalRun: str,
  runs: arr(RunHeadline),
  perDocument: arr(obj(perDocumentShape)),
  probes: arr(obj(probeShape)),
  keyAuditMarkdown: str,
});
export type EvalsFile = ReturnType<typeof EvalsFile>;

// ---------- holdings/<agreementId>.json (synthetic) ----------

const scenarioShape = {
  asOf: isoDate,
  /** The account the snapshot covers; null for the whole mandate. */
  account: nullable(str),
  title: str,
  story: str,
};
export type Scenario = Decoded<typeof scenarioShape>;

export const HoldingsFile = obj({
  agreementId: str,
  synthetic: literal(true),
  note: str,
  // Each snapshot is validated by parsePortfolio from @ima/core when it is used.
  snapshots: arr(unknownValue),
  // scenarios[i] says what snapshots[i] is meant to show and which account it covers.
  scenarios: optional(arr(obj(scenarioShape))),
});
export type HoldingsFile = ReturnType<typeof HoldingsFile>;
