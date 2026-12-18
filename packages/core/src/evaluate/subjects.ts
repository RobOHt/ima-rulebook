// What each canonical Subject means for one holding.
//
// The rulebook names categories with the Subject vocabulary, and this module is the one place that
// says which holdings belong to each. Asset class decides most of them. Rating categories apply to
// long term debt, where a missing rating means the holding is unrated, and to any other holding that
// carries a rating; an equity with no rating is outside them rather than "unrated". A flag or
// attribute the feed did not send is unknown, never false, so a rule that turns on it reports
// NOT_EVALUABLE instead of guessing.

import type { RatingPolicy, Subject } from "../rulebook/schema.ts";
import type { AssetClass, Holding, PortfolioSnapshot } from "./portfolio.ts";
import { LOWEST_INVESTMENT_GRADE_NOTCH, agencyNotches, combineNotches } from "./ratings.ts";

export interface MatchContext {
  readonly baseCountry: string;
  readonly baseCurrency: string;
  readonly emergingMarketCountries: ReadonlySet<string> | null; // null when the snapshot gives no list
  readonly ratingPolicy: RatingPolicy | null; // the rule's own policy, when the rule has one
}

export function matchContext(portfolio: PortfolioSnapshot, ratingPolicy: RatingPolicy | null): MatchContext {
  return {
    baseCountry: portfolio.baseCountry,
    baseCurrency: portfolio.baseCurrency,
    emergingMarketCountries: portfolio.emergingMarketCountries === undefined ? null : new Set(portfolio.emergingMarketCountries),
    ratingPolicy,
  };
}

export type Match =
  | { readonly status: "MATCH"; readonly assumptions: readonly string[] }
  | { readonly status: "NO_MATCH"; readonly assumptions: readonly string[] }
  | { readonly status: "UNKNOWN"; readonly reason: string };

/**
 * Long term debt is rated on the long term scale and carries an NAIC designation, so for these classes
 * a missing rating means unrated and a missing designation is missing data. Cash equivalents are
 * rated on the short term scale, which this engine does not hold, and a private investment may be
 * equity or debt, so neither counts unless it carries a rating or designation of its own.
 */
const LONG_TERM_DEBT: Readonly<Record<AssetClass, boolean>> = {
  CASH_EQUIVALENT: false,
  US_TREASURY: true,
  US_AGENCY: true,
  CORPORATE_BOND: true,
  MUNICIPAL: true,
  SOVEREIGN_NON_US: true,
  STRUCTURED: true,
  CONVERTIBLE: true,
  COMMON_EQUITY: false,
  PREFERRED_EQUITY: false,
  FUND: false,
  AFFILIATED_FUND: false,
  PRIVATE: false,
  REAL_ESTATE: false,
  DERIVATIVE: false,
  COMMODITY: false,
};

export const isLongTermDebt = (assetClass: AssetClass): boolean => LONG_TERM_DEBT[assetClass];

/**
 * Whether the cash balance, which is not a holding, counts toward a subject when values are summed.
 * FIXED_INCOME includes cash because the vocabulary has FIXED_INCOME_EXCLUDING_CASH beside it, and
 * ALL_INVESTMENTS is the whole account ("the allocation shall not exceed a market value of $1bn").
 */
const CASH_BALANCE: Readonly<Record<Subject, boolean>> = {
  ALL_INVESTMENTS: true,
  CASH_AND_EQUIVALENTS: true,
  US_TREASURIES: false,
  US_GOVERNMENT_AND_AGENCY: false,
  FIXED_INCOME: true,
  FIXED_INCOME_EXCLUDING_CASH: false,
  INVESTMENT_GRADE: false,
  BELOW_INVESTMENT_GRADE: false,
  BELOW_INVESTMENT_GRADE_OR_UNRATED: false,
  UNRATED: false,
  NAIC_3_TO_6: false,
  NAIC_4_TO_6: false,
  NAIC_5_TO_6: false,
  NAIC_6: false,
  EQUITY: false,
  COMMON_EQUITY: false,
  PREFERRED_EQUITY: false,
  CONVERTIBLES: false,
  DISTRESSED_DEBT: false,
  STRUCTURED_SECURITIES: false,
  PRIVATE_OR_RESTRICTED: false,
  REAL_ESTATE: false,
  DERIVATIVES: false,
  COMMODITIES: false,
  FOREIGN_ISSUERS: false,
  NON_BASE_CURRENCY: false,
  EMERGING_MARKETS: false,
  AFFILIATED_FUNDS: false,
  INVESTMENT_FUNDS: false,
  SECTOR_FINANCIALS: false,
  SHORT_POSITIONS: false,
  ILLIQUID_INVESTMENTS: false,
  OTHER: false,
};

export const cashBalanceIn = (subject: Subject): boolean => CASH_BALANCE[subject];

/** The issuer's country, where the asset class fixes it when the feed does not say. */
export function countryOf(h: Holding): string | undefined {
  if (h.country !== undefined) return h.country;
  switch (h.assetClass) {
    case "US_TREASURY":
    case "US_AGENCY":
    case "MUNICIPAL":
      return "US";
    case "CASH_EQUIVALENT":
    case "CORPORATE_BOND":
    case "SOVEREIGN_NON_US":
    case "STRUCTURED":
    case "COMMON_EQUITY":
    case "PREFERRED_EQUITY":
    case "CONVERTIBLE":
    case "FUND":
    case "AFFILIATED_FUND":
    case "PRIVATE":
    case "REAL_ESTATE":
    case "DERIVATIVE":
    case "COMMODITY":
      return undefined;
    default: {
      const unreachable: never = h.assetClass;
      throw new Error(`unknown asset class ${String(unreachable)}`);
    }
  }
}

/** Free text classifications (sector, industry, region) compare without regard to case. */
export const labelKey = (text: string): string => text.toLowerCase();

export const NO_RATING_POLICY = "The rule states no rating policy; split ratings were combined by taking the lowest";

const yes = (assumptions: readonly string[] = []): Match => ({ status: "MATCH", assumptions });
const no = (assumptions: readonly string[] = []): Match => ({ status: "NO_MATCH", assumptions });
const when = (test: boolean, assumptions: readonly string[] = []): Match => (test ? yes(assumptions) : no(assumptions));
const unknown = (reason: string): Match => ({ status: "UNKNOWN", reason });

/** A notch (1 is AAA) or UNRATED for long term debt that no agency rates. */
type Grade = number | "UNRATED";

function byRating(h: Holding, ctx: MatchContext, test: (grade: Grade) => boolean): Match {
  const notches = agencyNotches(h.ratings);
  if (notches.length === 0) return LONG_TERM_DEBT[h.assetClass] ? when(test("UNRATED")) : no();
  const { notch, assumptions } = combineNotches(notches, ctx.ratingPolicy?.combine ?? "UNSTATED");
  return when(test(notch), ctx.ratingPolicy === null && assumptions.length > 0 ? [NO_RATING_POLICY] : assumptions);
}

function byNaic(h: Holding, lowest: number): Match {
  if (h.naic !== undefined) return when(h.naic >= lowest);
  return LONG_TERM_DEBT[h.assetClass] ? unknown("no NAIC designation") : no();
}

const IG = LOWEST_INVESTMENT_GRADE_NOTCH;

/** Whether a holding belongs to a subject, does not, or cannot be told from the snapshot. */
export function matches(h: Holding, subject: Subject, ctx: MatchContext): Match {
  const cls = h.assetClass;
  switch (subject) {
    case "ALL_INVESTMENTS":
      return yes();
    case "CASH_AND_EQUIVALENTS":
      return when(cls === "CASH_EQUIVALENT");
    case "US_TREASURIES":
      return when(cls === "US_TREASURY");
    case "US_GOVERNMENT_AND_AGENCY":
      return when(cls === "US_TREASURY" || cls === "US_AGENCY");
    case "FIXED_INCOME":
      return when(cls === "CASH_EQUIVALENT" || LONG_TERM_DEBT[cls]);
    case "FIXED_INCOME_EXCLUDING_CASH":
      return when(LONG_TERM_DEBT[cls]);
    case "INVESTMENT_GRADE":
      return byRating(h, ctx, (grade) => grade !== "UNRATED" && grade <= IG);
    case "BELOW_INVESTMENT_GRADE":
      return byRating(h, ctx, (grade) => grade !== "UNRATED" && grade > IG);
    case "BELOW_INVESTMENT_GRADE_OR_UNRATED":
      return byRating(h, ctx, (grade) => grade === "UNRATED" || grade > IG);
    case "UNRATED":
      return byRating(h, ctx, (grade) => grade === "UNRATED");
    case "NAIC_3_TO_6":
      return byNaic(h, 3);
    case "NAIC_4_TO_6":
      return byNaic(h, 4);
    case "NAIC_5_TO_6":
      return byNaic(h, 5);
    case "NAIC_6":
      return byNaic(h, 6);
    case "EQUITY":
      return when(cls === "COMMON_EQUITY" || cls === "PREFERRED_EQUITY");
    case "COMMON_EQUITY":
      return when(cls === "COMMON_EQUITY");
    case "PREFERRED_EQUITY":
      return when(cls === "PREFERRED_EQUITY");
    case "CONVERTIBLES":
      return when(cls === "CONVERTIBLE");
    case "DISTRESSED_DEBT":
      if (!LONG_TERM_DEBT[cls]) return no();
      return h.distressed === undefined ? unknown("no distressed flag") : when(h.distressed);
    case "STRUCTURED_SECURITIES":
      return when(cls === "STRUCTURED");
    case "PRIVATE_OR_RESTRICTED":
      return when(cls === "PRIVATE");
    case "REAL_ESTATE":
      return when(cls === "REAL_ESTATE");
    case "DERIVATIVES":
      return when(cls === "DERIVATIVE");
    case "COMMODITIES":
      return when(cls === "COMMODITY");
    case "FOREIGN_ISSUERS": {
      const country = countryOf(h);
      if (country !== undefined) return when(country !== ctx.baseCountry);
      if (cls === "SOVEREIGN_NON_US" && ctx.baseCountry === "US") return yes();
      return unknown("no country");
    }
    case "NON_BASE_CURRENCY":
      return when(h.currency !== ctx.baseCurrency);
    case "EMERGING_MARKETS": {
      if (ctx.emergingMarketCountries === null) return unknown("no emerging markets country list in the snapshot");
      const country = countryOf(h);
      return country === undefined ? unknown("no country") : when(ctx.emergingMarketCountries.has(country));
    }
    case "AFFILIATED_FUNDS":
      return when(cls === "AFFILIATED_FUND");
    case "INVESTMENT_FUNDS":
      return when(cls === "FUND" || cls === "AFFILIATED_FUND");
    case "SECTOR_FINANCIALS": // the GICS sector name
      return h.sector === undefined ? unknown("no sector") : when(labelKey(h.sector) === "financials");
    case "SHORT_POSITIONS":
      if (h.shortPosition !== undefined) return when(h.shortPosition);
      // Outside derivatives a short always carries a negative value (checked at parse), so the sign decides.
      return cls === "DERIVATIVE" ? unknown("no short position flag") : no();
    case "ILLIQUID_INVESTMENTS":
      return h.illiquid === undefined ? unknown("no liquidity flag") : when(h.illiquid);
    case "OTHER":
      return unknown("OTHER has no computable definition");
    default: {
      const unreachable: never = subject;
      throw new Error(`unknown subject ${String(unreachable)}`);
    }
  }
}
