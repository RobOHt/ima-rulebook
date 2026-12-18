// Reviewer corrections on top of the extraction (corpus/reviews.json).
//
// The model proposes, the code checks, a person approves or corrects. A review changes document
// facts (how an instrument changes the guidelines, its dates) or terms of one rule, always citing the
// words of the filing that justify it. Applying a review whose quote is not in the document, or whose
// target rule no longer exists, is an error: a review must never apply silently to the wrong thing or
// disappear when the extraction is rerun.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { Denominator, GuidelineEffect, IsoDate, Timing, fold, ground, type Span, type StatedRule } from "@ima/core";

const ROOT = join(import.meta.dirname, "../../../..");

export const Review = z.object({
  id: z.string().regex(/^R-\d{3}$/),
  docId: z.string(),
  reviewer: z.string().min(1),
  reviewedOn: IsoDate,
  change: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("DOCUMENT"),
      set: z.object({ guidelineEffect: GuidelineEffect.optional(), effectiveFrom: IsoDate.optional(), effectiveTo: IsoDate.nullable().optional() }).strict(),
    }),
    z.object({
      type: z.literal("RULE"),
      ruleKey: z.string(),
      set: z.object({ denominator: Denominator.optional(), timing: Timing.optional() }).strict(),
    }),
  ]),
  quote: z.string().min(1),
  reason: z.string().min(1),
});
export type Review = z.infer<typeof Review>;

export interface AppliedReview {
  readonly id: string;
  readonly reviewer: string;
  readonly reviewedOn: string;
  readonly reason: string;
  readonly change: Review["change"];
  readonly span: Span;
}

export interface DocumentFacts {
  guidelineEffect: GuidelineEffect;
  effectiveFrom: string | null;
  effectiveTo: string | null;
}

export function loadReviews(): Review[] {
  const file = JSON.parse(readFileSync(join(ROOT, "corpus/reviews.json"), "utf8")) as { reviews: unknown[] };
  return z.array(Review).parse(file.reviews);
}

/** Apply every review of one document; throws when a quote or a target rule is missing. */
export function applyReviews(
  docId: string,
  text: string,
  facts: DocumentFacts,
  rules: readonly StatedRule[],
  reviews: readonly Review[],
): { facts: DocumentFacts; rules: StatedRule[]; applied: AppliedReview[] } {
  const folded = fold(text);
  let nextFacts = { ...facts };
  let nextRules = [...rules];
  const applied: AppliedReview[] = [];
  for (const review of reviews.filter((r) => r.docId === docId)) {
    const hit = ground(text, review.quote, 0, folded);
    if (hit === null) throw new Error(`${review.id}: quote not found in ${docId}: "${review.quote}"`);
    const span: Span = { docId, start: hit.start, end: hit.end, exact: text.slice(hit.start, hit.end) };
    const change = review.change;
    switch (change.type) {
      case "DOCUMENT":
        nextFacts = {
          guidelineEffect: change.set.guidelineEffect ?? nextFacts.guidelineEffect,
          effectiveFrom: change.set.effectiveFrom ?? nextFacts.effectiveFrom,
          effectiveTo: change.set.effectiveTo === undefined ? nextFacts.effectiveTo : change.set.effectiveTo,
        };
        break;
      case "RULE": {
        const index = nextRules.findIndex((r) => r.key === change.ruleKey);
        if (index === -1) throw new Error(`${review.id}: no rule ${change.ruleKey} in ${docId}`);
        const rule = nextRules[index] as StatedRule;
        const spec = change.set.denominator !== undefined && "denominator" in rule.spec ? { ...rule.spec, denominator: change.set.denominator } : rule.spec;
        nextRules[index] = { ...rule, spec, timing: change.set.timing ?? rule.timing, flags: [...rule.flags, `REVIEWED:${review.id}`] };
        break;
      }
      default: {
        const unreachable: never = change;
        throw new Error(`unknown review change ${JSON.stringify(unreachable)}`);
      }
    }
    applied.push({ id: review.id, reviewer: review.reviewer, reviewedOn: review.reviewedOn, reason: review.reason, change, span });
  }
  return { facts: nextFacts, rules: nextRules, applied };
}
