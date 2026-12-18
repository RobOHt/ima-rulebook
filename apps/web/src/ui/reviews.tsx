import { BadgeCheck } from "lucide-react";
import type { Span } from "@ima/core";
import type { ReviewNote } from "../data/files.ts";
import { longDate } from "../lib/dates.ts";

/**
 * What a review changed, in words. The change object comes from corpus/reviews.json through the export.
 * A rule correction names the rule by its title when the page lists several rules, and says "the rule"
 * when the note sits beside the rule it changed.
 */
export function reviewChangeText(change: unknown, ruleTitles?: ReadonlyMap<string, string>): string {
  if (typeof change !== "object" || change === null) return "";
  const c = change as { type?: string; ruleKey?: string; set?: Record<string, unknown> };
  const set = c.set ?? {};
  const title = c.ruleKey === undefined ? undefined : ruleTitles?.get(c.ruleKey);
  const rule = title === undefined ? "the rule" : `the rule “${title}”`;
  const effect: Record<string, string> = {
    REPLACES_ALL: "replaces every earlier guideline",
    AMENDS_LISTED: "amends only the restrictions it states",
    ADDS_TEMPORARY: "adds restrictions for a stated period",
    NO_GUIDELINE_CHANGE: "changes no guideline",
  };
  const parts: string[] = [];
  if (typeof set.guidelineEffect === "string") parts.push(`the instrument ${effect[set.guidelineEffect] ?? set.guidelineEffect.toLowerCase()}`);
  if (typeof set.effectiveFrom === "string") parts.push(`it takes effect on ${longDate(set.effectiveFrom)}`);
  if (typeof set.effectiveTo === "string") parts.push(`its terms end on ${longDate(set.effectiveTo)}`);
  if (typeof set.denominator === "string") parts.push(`${rule} is measured against ${set.denominator === "ACCOUNT_VALUE" ? "account value" : set.denominator.toLowerCase().replace(/_/g, " ")}`);
  if (typeof set.timing === "string") parts.push(`${rule} is tested ${set.timing === "AT_PURCHASE" ? "at purchase" : set.timing === "CONTINUOUS" ? "at all times" : "with unstated timing"}`);
  if (parts.length === 0) return "";
  const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `Corrected so that ${joined}.`;
}

/** Reviewer corrections: who, when, what changed, why, and the words of the filing that justify it. */
export function ReviewNotes({ reviews, onQuote, ruleTitles }: { reviews: readonly ReviewNote[]; onQuote?: (span: Span) => void; ruleTitles?: ReadonlyMap<string, string> }) {
  if (reviews.length === 0) return null;
  return (
    <section aria-label="Reviewer corrections" className="mt-4 space-y-3">
      {reviews.map((review) => (
        <div key={review.id} className="rounded-md border border-sky-200 bg-sky-50/70 px-3 py-2.5 text-sm text-stone-800">
          <div className="flex items-center gap-1.5 text-xs font-medium text-sky-900">
            <BadgeCheck aria-hidden className="size-3.5" />
            Reviewed by {review.reviewer} on {longDate(review.reviewedOn)} ({review.id})
          </div>
          {reviewChangeText(review.change, ruleTitles) !== "" && <p className="mt-1.5 text-stone-900">{reviewChangeText(review.change, ruleTitles)}</p>}
          <p className="mt-1 text-stone-700">{review.reason}</p>
          <button
            type="button"
            disabled={onQuote === undefined}
            onClick={() => onQuote?.(review.span)}
            className="mt-1.5 block text-left font-clause text-[13.5px] leading-6 text-stone-700 enabled:hover:text-teal-900"
          >
            <span className="rounded-sm bg-amber-100 px-0.5">“{review.span.exact}”</span>
          </button>
        </div>
      ))}
    </section>
  );
}
