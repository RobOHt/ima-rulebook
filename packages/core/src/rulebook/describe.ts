// Plain English for a rule, shared by the web app and the MCP server so both say the same thing.

import type { Comparator, Denominator, GroupBy, Limit, RuleSpec, Subject, Timing } from "./schema.ts";

const SUBJECT: Record<Subject, string> = {
  ALL_INVESTMENTS: "all investments",
  CASH_AND_EQUIVALENTS: "cash and cash equivalents",
  US_TREASURIES: "U.S. Treasuries",
  US_GOVERNMENT_AND_AGENCY: "U.S. government and agency securities",
  FIXED_INCOME: "fixed income",
  FIXED_INCOME_EXCLUDING_CASH: "fixed income other than cash",
  INVESTMENT_GRADE: "investment grade securities",
  BELOW_INVESTMENT_GRADE: "below investment grade securities",
  BELOW_INVESTMENT_GRADE_OR_UNRATED: "below investment grade or unrated securities",
  UNRATED: "unrated securities",
  NAIC_3_TO_6: "NAIC 3 to 6 securities",
  NAIC_4_TO_6: "NAIC 4 to 6 securities",
  NAIC_5_TO_6: "NAIC 5 to 6 securities",
  NAIC_6: "NAIC 6 securities",
  EQUITY: "equity",
  COMMON_EQUITY: "common equity",
  PREFERRED_EQUITY: "preferred equity",
  CONVERTIBLES: "convertibles",
  DISTRESSED_DEBT: "distressed debt",
  STRUCTURED_SECURITIES: "structured securities",
  PRIVATE_OR_RESTRICTED: "private or restricted securities",
  REAL_ESTATE: "real estate",
  DERIVATIVES: "derivatives",
  COMMODITIES: "commodities",
  FOREIGN_ISSUERS: "foreign issuers",
  NON_BASE_CURRENCY: "non base currency holdings",
  EMERGING_MARKETS: "emerging markets",
  AFFILIATED_FUNDS: "funds advised by the manager or its affiliates",
  INVESTMENT_FUNDS: "investment funds",
  SECTOR_FINANCIALS: "financials",
  SHORT_POSITIONS: "short positions",
  ILLIQUID_INVESTMENTS: "illiquid investments",
  OTHER: "other",
};

const GROUP: Record<GroupBy, string> = {
  ISSUER: "issuer",
  ISSUE: "issue",
  SINGLE_INVESTMENT: "single investment",
  ISSUER_GROUP: "issuer group",
  SECTOR: "sector",
  INDUSTRY: "industry",
  COUNTRY: "country",
  REGION: "region",
  CURRENCY: "currency",
};

const DENOMINATOR: Record<Denominator, string> = {
  ACCOUNT_VALUE: "account value",
  NET_ASSETS: "net assets",
  CLIENT_SURPLUS: "the client's surplus",
  ADMITTED_ASSETS: "admitted assets",
  FIXED_ALLOCATION: "the stated allocation",
  LONG_EXPOSURE: "long exposure",
  SUBSET_OF_ACCOUNT: "part of the account",
  UNSTATED: "an unstated base",
  OTHER: "another base",
};

const COMPARATOR: Record<Comparator, string> = { LT: "less than", LTE: "at most", GT: "more than", GTE: "at least" };

export function subjectLabel(subject: Subject, detail: string | null = null): string {
  return subject === "OTHER" && detail !== null && detail.trim().length > 0 ? detail.trim() : SUBJECT[subject];
}

export function denominatorLabel(denominator: Denominator, detail: string | null = null): string {
  return denominator === "OTHER" && detail !== null && detail.trim().length > 0 ? detail.trim() : DENOMINATOR[denominator];
}

/** "at most 15%", "less than 10 years", "at least 50 issuers", "at most $100,000,000", "at most 0.7 times". */
export function limitLabel(limit: Limit, countNoun = ""): string {
  const value = limit.value;
  switch (limit.unit) {
    case "PERCENT":
      return `${COMPARATOR[limit.cmp]} ${value}%`;
    case "MULTIPLE":
      return `${COMPARATOR[limit.cmp]} ${value} times`;
    case "YEARS":
      return `${COMPARATOR[limit.cmp]} ${value} years`;
    case "USD":
      return `${COMPARATOR[limit.cmp]} $${Number(value).toLocaleString("en-US")}`;
    case "COUNT":
      return `${COMPARATOR[limit.cmp]} ${value}${countNoun === "" ? "" : ` ${countNoun}`}`;
    default: {
      const unreachable: never = limit.unit;
      return String(unreachable);
    }
  }
}

const of = (limit: Limit, denominator: Denominator, detail: string | null): string =>
  limit.unit === "PERCENT" || limit.unit === "MULTIPLE" ? ` of ${denominatorLabel(denominator, detail)}` : "";

/** One sentence that states what the rule requires. */
export function describeSpec(spec: RuleSpec): string {
  switch (spec.kind) {
    case "CONCENTRATION": {
      const exempt = spec.exempt.length === 0 ? "" : `, excluding ${spec.exempt.map((s) => subjectLabel(s)).join(" and ")}`;
      const universe = spec.universe === "ALL_INVESTMENTS" ? "" : ` (${subjectLabel(spec.universe)})`;
      const approval = spec.approvalAbove === null ? "" : `; approval needed above ${spec.approvalAbove}%`;
      return `Any one ${GROUP[spec.groupBy]}${universe}: ${limitLabel(spec.limit)}${of(spec.limit, spec.denominator, spec.denominatorDetail)}${exempt}${approval}`;
    }
    case "BUCKET":
      return `${capitalize(subjectLabel(spec.subject, spec.subjectDetail))}: ${limitLabel(spec.limit)}${of(spec.limit, spec.denominator, spec.denominatorDetail)}`;
    case "TOP_N_CONCENTRATION":
      return `The ${spec.n} largest ${GROUP[spec.groupBy]} positions together: ${limitLabel(spec.limit)}${of(spec.limit, spec.denominator, spec.denominatorDetail)}`;
    case "MIN_DISTINCT":
      return `Number of distinct ${GROUP[spec.groupBy]}s: ${limitLabel(spec.limit)}`;
    case "ELIGIBILITY": {
      const list = spec.subjects.map((s) => subjectLabel(s, spec.subjectDetail)).join(", ");
      return spec.mode === "PROHIBIT" ? `Prohibited: ${list}` : `Only: ${list}`;
    }
    case "RATING_FLOOR":
      return `${capitalize(subjectLabel(spec.appliesTo))} rated at least ${spec.minimum}${spec.policy.combine === "UNSTATED" ? "" : ` (${spec.policy.combine.toLowerCase().replace(/_/g, " ")} rating)`}`;
    case "AVERAGE_QUALITY":
      return `Average credit quality at least ${spec.minimum}`;
    case "PORTFOLIO_METRIC": {
      const metric = spec.metric === "AVERAGE_DURATION" ? "Average duration" : spec.metric === "AVERAGE_MATURITY" ? "Average maturity" : "Maturity of any holding";
      const universe = spec.universe === "ALL_INVESTMENTS" ? "" : ` (${subjectLabel(spec.universe)})`;
      return `${metric}${universe}: ${limitLabel(spec.limit)}`;
    }
    case "LEVERAGE": {
      const measure = { GROSS_EXPOSURE: "Gross exposure", NET_EXPOSURE: "Net exposure", LONG_EXPOSURE: "Long exposure", SHORT_EXPOSURE: "Short exposure", BORROWINGS: "Borrowings" }[spec.measure];
      const window = spec.window === null ? "" : spec.window.outOfDays !== spec.window.maxDays ? ` for more than ${spec.window.maxDays} of any ${spec.window.outOfDays} days` : ` for periods under ${spec.window.maxDays} days`;
      return `${measure}${window}: ${limitLabel(spec.limit)}${of(spec.limit, spec.denominator, spec.denominatorDetail)}`;
    }
    case "ABSOLUTE_AMOUNT":
      return `${capitalize(subjectLabel(spec.subject, spec.subjectDetail))}: ${limitLabel(spec.limit)} in total`;
    case "OWNERSHIP":
      return `Ownership of any one issuer's ${subjectLabel(spec.subject)}: ${limitLabel(spec.limit)} of its outstanding securities`;
    case "QUALITATIVE":
      return spec.statement;
    default: {
      const unreachable: never = spec;
      return String(unreachable);
    }
  }
}

export function timingLabel(timing: Timing): string {
  switch (timing) {
    case "AT_PURCHASE":
      return "tested at purchase";
    case "CONTINUOUS":
      return "tested at all times";
    case "UNSTATED":
      return "timing not stated";
    default: {
      const unreachable: never = timing;
      return String(unreachable);
    }
  }
}

function capitalize(text: string): string {
  return text.length === 0 ? text : `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`;
}
