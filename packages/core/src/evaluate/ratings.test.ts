import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { RatingPolicy, RatingSymbol } from "../rulebook/schema.ts";
import { UNSTATED_COMBINE, effectiveRating, type AgencyRatings, type MoodysSymbol } from "./ratings.ts";

// The long term scales, best first, typed out from the agencies' tables in research/domain-notes.md
// section 3.2, so the tests rank results without the module's own notch tables. D is left out
// because Moody's has none.
const SP_FITCH: readonly RatingSymbol[] = [
  "AAA", "AA+", "AA", "AA-", "A+", "A", "A-", "BBB+", "BBB", "BBB-",
  "BB+", "BB", "BB-", "B+", "B", "B-", "CCC+", "CCC", "CCC-", "CC", "C",
];
const MOODYS: readonly MoodysSymbol[] = [
  "Aaa", "Aa1", "Aa2", "Aa3", "A1", "A2", "A3", "Baa1", "Baa2", "Baa3",
  "Ba1", "Ba2", "Ba3", "B1", "B2", "B3", "Caa1", "Caa2", "Caa3", "Ca", "C",
];
type Combine = RatingPolicy["combine"];
const CONVENTIONS: readonly Combine[] = ["LOWEST", "HIGHEST", "MIDDLE_OF_THREE", "SECOND_LOWEST", "SECOND_HIGHEST", "UNSTATED"];

/** Ladder positions given by S&P, Moody's and Fitch; undefined where the agency does not rate. */
type Positions = readonly [number | undefined, number | undefined, number | undefined];

const ratingsAt = ([sp, moodys, fitch]: Positions): AgencyRatings => ({
  sp: sp === undefined ? undefined : SP_FITCH[sp],
  moodys: moodys === undefined ? undefined : MOODYS[moodys],
  fitch: fitch === undefined ? undefined : SP_FITCH[fitch],
});

/** The ladder position of the rating a convention picks; larger is worse. */
function rank(ratings: AgencyRatings, combine: Combine): number {
  const result = effectiveRating(ratings, { combine, unrated: "EXCLUDED" });
  if (result.status !== "RATED") throw new Error("expected a rated holding");
  return SP_FITCH.indexOf(result.symbol);
}

const reorderings = ([a, b, c]: Positions): Positions[] => [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];

describe("split rating conventions", () => {
  // Invariant: the conventions are ordered (LOWEST is never better than any convention and HIGHEST
  // never worse, so LOWEST, then MIDDLE_OF_THREE, then HIGHEST), which agency gave which rating never
  // matters, and three agencies that agree give that rating under every convention. Oracle: these
  // laws (domain notes 8.2) ranked on an independent ladder of symbols. Defects caught: a Moody's
  // table one notch off (agreement would then read as a split), a sort in the wrong direction, or a
  // convention that reads one agency first.
  it("obey the ordering, symmetry and agreement laws", async () => {
    const position = fc.option(fc.integer({ min: 0, max: SP_FITCH.length - 1 }), { nil: undefined });
    const rated = fc.tuple(position, position, position).filter((p) => p.some((n) => n !== undefined));
    await fc.assert(
      fc.property(rated, (positions) => {
        const lowest = rank(ratingsAt(positions), "LOWEST");
        const highest = rank(ratingsAt(positions), "HIGHEST");
        for (const combine of CONVENTIONS) {
          const picked = rank(ratingsAt(positions), combine);
          expect(lowest).toBeGreaterThanOrEqual(picked);
          expect(highest).toBeLessThanOrEqual(picked);
          for (const order of reorderings(positions)) expect(rank(ratingsAt(order), combine)).toBe(picked);
        }
      }),
      { numRuns: 500 },
    );
    for (let n = 0; n < SP_FITCH.length; n++) {
      for (const combine of CONVENTIONS) expect(rank(ratingsAt([n, n, n]), combine)).toBe(n);
    }
  });

  // Invariant: each convention picks the rating its published definition gives, and an unstated
  // convention takes the lowest and says so. Oracle: the table in domain notes 3.4 (ICE's two worked
  // examples plus two computed rows); its "middle, else lower" column is also the Athene definition of
  // SECOND_LOWEST (two ratings, the lower), and its "second best" column is CRR Article 138, the
  // SECOND_HIGHEST rule. Defects caught: middle of three taking the higher of two ratings, second
  // lowest read literally as the better of two, or an unstated convention applied silently.
  it("match the published table of split rating outcomes", () => {
    const rows: ReadonlyArray<readonly [AgencyRatings, RatingSymbol, RatingSymbol, RatingSymbol, RatingSymbol]> = [
      // ratings, then lowest, highest, middle else lower, second best
      [{ moodys: "Ba1", sp: "BBB", fitch: "BBB-" }, "BB+", "BBB", "BBB-", "BBB-"],
      [{ moodys: "Ba1", sp: "BBB-", fitch: "BB+" }, "BB+", "BBB-", "BB+", "BB+"],
      [{ moodys: "A1", sp: "A", fitch: "BB" }, "BB", "A+", "A", "A"],
      [{ moodys: "Ba1", sp: "BBB-" }, "BB+", "BBB-", "BB+", "BB+"],
    ];
    for (const [ratings, lowest, highest, middle, secondBest] of rows) {
      const pick = (combine: Combine) => effectiveRating(ratings, { combine, unrated: "EXCLUDED" });
      expect(CONVENTIONS.map((combine) => {
        const result = pick(combine);
        return result.status === "RATED" ? result.symbol : result.status;
      })).toEqual([lowest, highest, middle, middle, secondBest, lowest]);
      expect(pick("UNSTATED")).toMatchObject({ assumptions: [UNSTATED_COMBINE] });
    }
  });
});
