// Credit rating scales and split rating conventions.
//
// One notch order serves all three agencies. Notch 1 is AAA (Aaa), each modifier step is one notch,
// notch 10 is BBB- (Baa3), the lowest investment grade notch, and notch 22 is D. Moody's long term
// scale ends at C, which sits at notch 21 beside S&P and Fitch C, and has no D. The order follows the
// ICE numeric scale in research/domain-notes.md section 3.2. A smaller notch is a better rating.

import { z } from "zod";
import { RatingSymbol, type RatingPolicy } from "../rulebook/schema.ts";

export const MoodysSymbol = z.enum([
  "Aaa", "Aa1", "Aa2", "Aa3", "A1", "A2", "A3", "Baa1", "Baa2", "Baa3",
  "Ba1", "Ba2", "Ba3", "B1", "B2", "B3", "Caa1", "Caa2", "Caa3", "Ca", "C",
]);
export type MoodysSymbol = z.infer<typeof MoodysSymbol>;

/** Long term ratings by agency. An absent agency has not rated the holding; "NR" is never a value. */
export const AgencyRatings = z.strictObject({
  sp: RatingSymbol.optional(),
  moodys: MoodysSymbol.optional(),
  fitch: RatingSymbol.optional(),
});
export type AgencyRatings = z.infer<typeof AgencyRatings>;

// S&P and Fitch share their long term symbols.
const SP_FITCH_NOTCH: Readonly<Record<RatingSymbol, number>> = {
  AAA: 1, "AA+": 2, AA: 3, "AA-": 4, "A+": 5, A: 6, "A-": 7, "BBB+": 8, "BBB": 9, "BBB-": 10,
  "BB+": 11, BB: 12, "BB-": 13, "B+": 14, B: 15, "B-": 16, "CCC+": 17, CCC: 18, "CCC-": 19, CC: 20, C: 21, D: 22,
};

const MOODYS_NOTCH: Readonly<Record<MoodysSymbol, number>> = {
  Aaa: 1, Aa1: 2, Aa2: 3, Aa3: 4, A1: 5, A2: 6, A3: 7, Baa1: 8, Baa2: 9, Baa3: 10,
  Ba1: 11, Ba2: 12, Ba3: 13, B1: 14, B2: 15, B3: 16, Caa1: 17, Caa2: 18, Caa3: 19, Ca: 20, C: 21,
};

export const LOWEST_INVESTMENT_GRADE_NOTCH = 10;

const SYMBOL_BY_NOTCH: ReadonlyMap<number, RatingSymbol> = new Map(
  RatingSymbol.options.map((symbol) => [SP_FITCH_NOTCH[symbol], symbol]),
);

export function notchOf(symbol: RatingSymbol): number {
  return SP_FITCH_NOTCH[symbol];
}

/** The S&P style symbol for a notch, for display. */
export function symbolOf(notch: number): RatingSymbol {
  const symbol = SYMBOL_BY_NOTCH.get(notch);
  if (symbol === undefined) throw new Error(`no rating at notch ${notch}`);
  return symbol;
}

/** The notches the agencies assign, in a fixed agency order; empty when no agency rates the holding. */
export function agencyNotches(ratings: AgencyRatings): number[] {
  const notches: number[] = [];
  if (ratings.sp !== undefined) notches.push(SP_FITCH_NOTCH[ratings.sp]);
  if (ratings.moodys !== undefined) notches.push(MOODYS_NOTCH[ratings.moodys]);
  if (ratings.fitch !== undefined) notches.push(SP_FITCH_NOTCH[ratings.fitch]);
  return notches;
}

export const UNSTATED_COMBINE = "The split rating convention is unstated; split ratings were combined by taking the lowest";

/**
 * One notch from the agencies' notches under a split rating convention (domain notes 3.4).
 *
 * With at most three agencies, three conventions agree. MIDDLE_OF_THREE is the Bloomberg rule
 * (middle of three, the lower of two, the one if single). SECOND_LOWEST follows the Athene and Apollo
 * definition of Investment Grade (one rating, that one; two, the lower; three or more, the second
 * lowest). SECOND_HIGHEST is the CRR Article 138 rule (with two assessments the higher risk weight,
 * that is the lower rating; with more, the second best).
 */
export function combineNotches(notches: readonly number[], combine: RatingPolicy["combine"]): { notch: number; assumptions: string[] } {
  const sorted = [...notches].sort((a, b) => a - b); // best first
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  if (best === undefined || worst === undefined) throw new Error("no ratings to combine");
  const at = (index: number): number => sorted[index] ?? worst;
  switch (combine) {
    case "LOWEST":
      return { notch: worst, assumptions: [] };
    case "HIGHEST":
      return { notch: best, assumptions: [] };
    case "MIDDLE_OF_THREE":
      return { notch: sorted.length >= 3 ? at(1) : worst, assumptions: [] };
    case "SECOND_LOWEST":
      return { notch: sorted.length >= 3 ? at(sorted.length - 2) : worst, assumptions: [] };
    case "SECOND_HIGHEST":
      return { notch: sorted.length >= 2 ? at(1) : best, assumptions: [] };
    case "UNSTATED":
      return { notch: worst, assumptions: best === worst ? [] : [UNSTATED_COMBINE] };
    default: {
      const unreachable: never = combine;
      throw new Error(`unknown split rating convention ${String(unreachable)}`);
    }
  }
}

export type EffectiveRating =
  | { readonly status: "RATED"; readonly notch: number; readonly symbol: RatingSymbol; readonly assumptions: readonly string[] }
  | { readonly status: "UNRATED_FAILS" } // the policy treats an unrated holding as failing
  | { readonly status: "UNRATED_EXCLUDED" } // the policy leaves unrated holdings out of the test
  | { readonly status: "UNRATED_UNKNOWN"; readonly reason: string }; // the policy needs a figure the snapshot lacks, or says nothing

/** The rating a policy assigns to a holding, or how the policy treats it when no agency rates it. */
export function effectiveRating(ratings: AgencyRatings, policy: RatingPolicy): EffectiveRating {
  const notches = agencyNotches(ratings);
  if (notches.length === 0) {
    switch (policy.unrated) {
      case "TREAT_AS_FAILING":
        return { status: "UNRATED_FAILS" };
      case "EXCLUDED":
        return { status: "UNRATED_EXCLUDED" };
      case "MANAGER_EQUIVALENT":
        return { status: "UNRATED_UNKNOWN", reason: "unrated, and the manager equivalent rating the policy relies on is not in the snapshot" };
      case "UNSTATED":
        return { status: "UNRATED_UNKNOWN", reason: "unrated, and the rule does not say how unrated holdings count" };
      default: {
        const unreachable: never = policy.unrated;
        throw new Error(`unknown unrated treatment ${String(unreachable)}`);
      }
    }
  }
  const { notch, assumptions } = combineNotches(notches, policy.combine);
  return { status: "RATED", notch, symbol: symbolOf(notch), assumptions };
}
