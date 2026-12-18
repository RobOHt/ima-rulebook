// The shape the model is asked to return. It is deliberately flat, with every field required and
// null where it does not apply, because that is the form structured output handles most reliably.
// Nothing here is trusted: validate.ts converts each candidate into the canonical RuleSpec, and a
// candidate whose quote cannot be found in the document is disqualified.

import { z } from "zod";
import {
  Comparator,
  Denominator,
  DocumentKind,
  GroupBy,
  GuidelineEffect,
  LimitUnit,
  RatingSymbol,
  Subject,
  Timing,
} from "@ima/core";

const RuleKindName = z.enum([
  "CONCENTRATION",
  "BUCKET",
  "TOP_N_CONCENTRATION",
  "MIN_DISTINCT",
  "ELIGIBILITY",
  "RATING_FLOOR",
  "AVERAGE_QUALITY",
  "PORTFOLIO_METRIC",
  "LEVERAGE",
  "ABSOLUTE_AMOUNT",
  "OWNERSHIP",
  "QUALITATIVE",
]);

export const LlmRule = z.object({
  title: z.string(),
  kind: RuleKindName,
  accountScope: z.string().nullable(),
  subject: Subject.nullable(),
  subjects: z.array(Subject),
  subjectDetail: z.string().nullable(),
  groupBy: GroupBy.nullable(),
  universe: Subject.nullable(),
  exempt: z.array(Subject),
  n: z.number().int().nullable(),
  denominator: Denominator.nullable(),
  denominatorDetail: z.string().nullable(),
  cmp: Comparator.nullable(),
  value: z.string().nullable(),
  unit: LimitUnit.nullable(),
  approvalAbove: z.string().nullable(),
  eligibilityMode: z.enum(["PROHIBIT", "ALLOW_ONLY"]).nullable(),
  ratingMinimum: RatingSymbol.nullable(),
  ratingCombine: z.enum(["LOWEST", "HIGHEST", "MIDDLE_OF_THREE", "SECOND_LOWEST", "SECOND_HIGHEST", "UNSTATED"]).nullable(),
  ratingUnrated: z.enum(["UNSTATED", "MANAGER_EQUIVALENT", "TREAT_AS_FAILING", "EXCLUDED"]).nullable(),
  averageMethod: z.enum(["LINEAR_NOTCH", "WARF", "UNSTATED"]).nullable(),
  metric: z.enum(["AVERAGE_DURATION", "AVERAGE_MATURITY", "MAXIMUM_MATURITY"]).nullable(),
  leverageMeasure: z.enum(["GROSS_EXPOSURE", "NET_EXPOSURE", "LONG_EXPOSURE", "SHORT_EXPOSURE", "BORROWINGS"]).nullable(),
  windowMaxDays: z.number().int().nullable(),
  windowOutOfDays: z.number().int().nullable(),
  windowDayType: z.enum(["TRADING", "BUSINESS", "CALENDAR", "UNSTATED"]).nullable(),
  statement: z.string().nullable(),
  timing: Timing,
  quote: z.string(),
  thresholdQuote: z.string().nullable(),
  ambiguity: z.string().nullable(),
});
export type LlmRule = z.infer<typeof LlmRule>;

export const LlmProvision = z.object({
  kind: z.enum(["CURE", "NOTIFY", "REPORT", "APPROVAL", "PASSIVE_BREACH_EXCLUSION", "MEASUREMENT_BASIS", "EXCEPTION_PROCESS"]),
  appliesTo: z.string(),
  days: z.number().int().nullable(),
  dayType: z.enum(["BUSINESS", "CALENDAR", "TRADING", "UNSTATED"]).nullable(),
  anchor: z.enum(["OCCURRENCE", "DISCOVERY", "NOTICE", "UNSTATED"]).nullable(),
  statement: z.string(),
  quote: z.string(),
});
export type LlmProvision = z.infer<typeof LlmProvision>;

export const LlmDocument = z.object({
  kind: DocumentKind,
  title: z.string(),
  datedAsOf: z.string().nullable(),
  effectiveFrom: z.string().nullable(),
  effectiveQuote: z.string().nullable(),
  effectiveTo: z.string().nullable(),
  effectiveToQuote: z.string().nullable(),
  guidelineEffect: GuidelineEffect,
  guidelineEffectQuote: z.string().nullable(),
  priorInstruments: z.string().nullable(),
});
export type LlmDocument = z.infer<typeof LlmDocument>;

export const LlmExtraction = z.object({
  document: LlmDocument,
  rules: z.array(LlmRule),
  provisions: z.array(LlmProvision),
});
export type LlmExtraction = z.infer<typeof LlmExtraction>;

/** JSON Schema for --json-schema, without the $schema header the CLI does not need. */
export function extractionJsonSchema(): string {
  const schema = z.toJSONSchema(LlmExtraction) as Record<string, unknown>;
  delete schema.$schema;
  return JSON.stringify(schema);
}
