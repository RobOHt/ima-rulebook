// The answer key format. One file per relationship under evals/gold/.
//
// The key is written from the source texts (data/text) with the corpus manifest as a draft. It was
// never derived from the extractor's output, so the extractor can be scored against it.

import { z } from "zod";
import { DocumentKind, GuidelineEffect, RuleSpec, Timing } from "@ima/core";

export const GoldRule = z.object({
  key: z.string(), // must equal ruleKey(spec, accountScope, title); the checker recomputes it
  title: z.string(),
  accountScope: z.string().nullable(),
  spec: RuleSpec,
  timing: Timing,
  quote: z.string(), // verbatim from data/text/<docId>.txt
  thresholdQuote: z.string().nullable(), // verbatim, contains the number for rules with a limit
  importance: z.enum(["KEY", "MINOR"]), // KEY: what a compliance reviewer would check first
  notes: z.string().nullable(),
});
export type GoldRule = z.infer<typeof GoldRule>;

export const GoldDocument = z.object({
  docId: z.string(),
  kind: DocumentKind,
  effectiveFrom: z.string().nullable(), // YYYY-MM-DD, or null when the text gives no usable date
  effectiveTo: z.string().nullable(), // last day the instrument's own terms apply, inclusive
  guidelineEffect: GuidelineEffect,
  effectiveQuote: z.string().nullable(), // verbatim words that state the effective date
  rules: z.array(GoldRule),
  notes: z.string().nullable(),
});
export type GoldDocument = z.infer<typeof GoldDocument>;

export const GoldFile = z.object({
  relationship: z.string(),
  documents: z.array(GoldDocument),
  auditLog: z.array(
    z.object({
      docId: z.string(),
      change: z.string(), // what differs from the manifest draft, and why
    }),
  ),
});
export type GoldFile = z.infer<typeof GoldFile>;
