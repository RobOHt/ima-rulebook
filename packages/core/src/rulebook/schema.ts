// Canonical rulebook schema.
//
// A guideline sentence becomes a rule only when every slot that decides its outcome is explicit:
// what it is about (subject or grouping), what the percentage is of (denominator), the direction
// and inclusivity of the bound (comparator), when it is tested (timing) and, for ratings, how
// split ratings combine. A slot the text leaves open is recorded as UNSTATED rather than filled
// with a default, so that the gap is visible and can be closed by a recorded interpretation.
//
// Time has two axes. Valid time [validFrom, validTo) is when a term governs the account, taken
// from the effective date each instrument states. Transaction time [txFrom, txTo) is when the
// record learned of it; for this public corpus that is the SEC filing date.

import { z } from "zod";

export const OPEN_DATE = "9999-12-31";

export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");
export type IsoDate = z.infer<typeof IsoDate>;

/** A decimal number written as text ("10", "12.5", "100000000") so thresholds stay exact. */
export const DecimalText = z.string().regex(/^\d+(\.\d+)?$/, "expected an unsigned decimal");
export type DecimalText = z.infer<typeof DecimalText>;

// ---------- Vocabulary ----------

/** What a bucket, eligibility list or universe is about. OTHER always carries a detail. */
export const Subject = z.enum([
  "ALL_INVESTMENTS",
  "CASH_AND_EQUIVALENTS",
  "US_TREASURIES",
  "US_GOVERNMENT_AND_AGENCY",
  "FIXED_INCOME",
  "FIXED_INCOME_EXCLUDING_CASH",
  "INVESTMENT_GRADE",
  "BELOW_INVESTMENT_GRADE",
  "BELOW_INVESTMENT_GRADE_OR_UNRATED",
  "UNRATED",
  "NAIC_3_TO_6",
  "NAIC_4_TO_6",
  "NAIC_5_TO_6",
  "NAIC_6",
  "EQUITY",
  "COMMON_EQUITY",
  "PREFERRED_EQUITY",
  "CONVERTIBLES",
  "DISTRESSED_DEBT",
  "STRUCTURED_SECURITIES",
  "PRIVATE_OR_RESTRICTED",
  "REAL_ESTATE",
  "DERIVATIVES",
  "COMMODITIES",
  "FOREIGN_ISSUERS",
  "NON_BASE_CURRENCY",
  "EMERGING_MARKETS",
  "AFFILIATED_FUNDS",
  "INVESTMENT_FUNDS",
  "SECTOR_FINANCIALS",
  "SHORT_POSITIONS",
  "ILLIQUID_INVESTMENTS",
  "OTHER",
]);
export type Subject = z.infer<typeof Subject>;

export const GroupBy = z.enum([
  "ISSUER",
  "ISSUE",
  "SINGLE_INVESTMENT",
  "ISSUER_GROUP",
  "SECTOR",
  "INDUSTRY",
  "COUNTRY",
  "REGION",
  "CURRENCY",
]);
export type GroupBy = z.infer<typeof GroupBy>;

/** What a percentage is a percentage of. */
export const Denominator = z.enum([
  "ACCOUNT_VALUE", // market value of the account, portfolio or investment account
  "NET_ASSETS", // net asset value of the account, partnership or fund
  "CLIENT_SURPLUS", // the client's statutory surplus, a figure outside the account
  "ADMITTED_ASSETS", // the insurer's admitted assets, a figure outside the account
  "FIXED_ALLOCATION", // a stated allocation amount
  "LONG_EXPOSURE", // total long exposure
  "SUBSET_OF_ACCOUNT", // a named part of the account, see denominatorDetail
  "UNSTATED",
  "OTHER",
]);
export type Denominator = z.infer<typeof Denominator>;

export const Comparator = z.enum(["LT", "LTE", "GT", "GTE"]);
export type Comparator = z.infer<typeof Comparator>;

export const LimitUnit = z.enum(["PERCENT", "MULTIPLE", "YEARS", "USD", "COUNT"]);
export type LimitUnit = z.infer<typeof LimitUnit>;

export const Limit = z.object({
  cmp: Comparator,
  value: DecimalText,
  unit: LimitUnit,
});
export type Limit = z.infer<typeof Limit>;

export const Timing = z.enum(["AT_PURCHASE", "CONTINUOUS", "UNSTATED"]);
export type Timing = z.infer<typeof Timing>;

export const RatingSymbol = z.enum([
  "AAA", "AA+", "AA", "AA-", "A+", "A", "A-", "BBB+", "BBB", "BBB-",
  "BB+", "BB", "BB-", "B+", "B", "B-", "CCC+", "CCC", "CCC-", "CC", "C", "D",
]);
export type RatingSymbol = z.infer<typeof RatingSymbol>;

export const RatingPolicy = z.object({
  combine: z.enum(["LOWEST", "HIGHEST", "MIDDLE_OF_THREE", "SECOND_LOWEST", "SECOND_HIGHEST", "UNSTATED"]),
  unrated: z.enum(["UNSTATED", "MANAGER_EQUIVALENT", "TREAT_AS_FAILING", "EXCLUDED"]),
});
export type RatingPolicy = z.infer<typeof RatingPolicy>;

// ---------- Rule specifications ----------

const withDenominator = {
  denominator: Denominator,
  denominatorDetail: z.string().nullable(),
};

export const RuleSpec = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("CONCENTRATION"),
    groupBy: GroupBy,
    universe: Subject,
    exempt: z.array(Subject),
    ...withDenominator,
    limit: Limit,
    approvalAbove: DecimalText.nullable(), // a soft limit above which approval is needed
  }),
  z.object({
    kind: z.literal("BUCKET"),
    subject: Subject,
    subjectDetail: z.string().nullable(),
    ...withDenominator,
    limit: Limit,
  }),
  z.object({
    kind: z.literal("TOP_N_CONCENTRATION"),
    groupBy: GroupBy,
    n: z.number().int().positive(),
    ...withDenominator,
    limit: Limit,
  }),
  z.object({
    kind: z.literal("MIN_DISTINCT"),
    groupBy: GroupBy,
    limit: Limit,
  }),
  z.object({
    kind: z.literal("ELIGIBILITY"),
    mode: z.enum(["PROHIBIT", "ALLOW_ONLY"]),
    subjects: z.array(Subject).min(1),
    subjectDetail: z.string().nullable(),
  }),
  z.object({
    kind: z.literal("RATING_FLOOR"),
    appliesTo: Subject,
    minimum: RatingSymbol,
    policy: RatingPolicy,
  }),
  z.object({
    kind: z.literal("AVERAGE_QUALITY"),
    minimum: RatingSymbol,
    method: z.enum(["LINEAR_NOTCH", "WARF", "UNSTATED"]),
    policy: RatingPolicy,
  }),
  z.object({
    kind: z.literal("PORTFOLIO_METRIC"),
    metric: z.enum(["AVERAGE_DURATION", "AVERAGE_MATURITY", "MAXIMUM_MATURITY"]),
    universe: Subject,
    limit: Limit,
  }),
  z.object({
    kind: z.literal("LEVERAGE"),
    measure: z.enum(["GROSS_EXPOSURE", "NET_EXPOSURE", "LONG_EXPOSURE", "SHORT_EXPOSURE", "BORROWINGS"]),
    ...withDenominator,
    limit: Limit,
    window: z
      .object({
        maxDays: z.number().int().positive(),
        outOfDays: z.number().int().positive(),
        dayType: z.enum(["TRADING", "BUSINESS", "CALENDAR", "UNSTATED"]),
      })
      .nullable(),
  }),
  z.object({
    kind: z.literal("ABSOLUTE_AMOUNT"),
    subject: Subject,
    subjectDetail: z.string().nullable(),
    limit: Limit,
  }),
  z.object({
    kind: z.literal("OWNERSHIP"),
    subject: Subject,
    limit: Limit,
  }),
  z.object({
    kind: z.literal("QUALITATIVE"),
    statement: z.string().min(1),
  }),
]);
export type RuleSpec = z.infer<typeof RuleSpec>;
export type RuleKind = RuleSpec["kind"];

// ---------- Provenance ----------

/** A span of the normalized text of one document: [start, end) character offsets plus the exact text. */
export const Span = z.object({
  docId: z.string(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  exact: z.string().min(1),
});
export type Span = z.infer<typeof Span>;

// ---------- Provisions (remediation and governance attached to rules) ----------

export const Provision = z.object({
  kind: z.enum([
    "CURE",
    "NOTIFY",
    "REPORT",
    "APPROVAL",
    "PASSIVE_BREACH_EXCLUSION",
    "MEASUREMENT_BASIS",
    "EXCEPTION_PROCESS",
  ]),
  appliesTo: z.string(), // "ALL_GUIDELINES" or a rule key
  days: z.number().int().positive().nullable(),
  dayType: z.enum(["BUSINESS", "CALENDAR", "TRADING", "UNSTATED"]).nullable(),
  anchor: z.enum(["OCCURRENCE", "DISCOVERY", "NOTICE", "UNSTATED"]).nullable(),
  statement: z.string(),
  span: Span,
});
export type Provision = z.infer<typeof Provision>;

// ---------- Documents and agreements ----------

export const DocumentKind = z.enum([
  "BASE",
  "AMENDMENT",
  "AMENDED_AND_RESTATED",
  "SIDE_LETTER",
  "GUIDELINES_SCHEDULE",
  "REFILING",
]);
export type DocumentKind = z.infer<typeof DocumentKind>;

/** How a document changes the guidelines that were in force before it. */
export const GuidelineEffect = z.enum([
  "REPLACES_ALL", // a base agreement, a restatement, or "Schedule B is deleted in its entirety and replaced"
  "AMENDS_LISTED", // changes only the restrictions it states; everything else carries on
  "ADDS_TEMPORARY", // adds restrictions for a stated period, as side letters do
  "NO_GUIDELINE_CHANGE", // an amendment about fees, liability or parties only
]);
export type GuidelineEffect = z.infer<typeof GuidelineEffect>;

export const DocumentRecord = z.object({
  id: z.string(),
  agreementId: z.string(),
  kind: DocumentKind,
  title: z.string(),
  datedAsOf: IsoDate.nullable(),
  effectiveFrom: IsoDate,
  effectiveTo: IsoDate.nullable(), // only for instruments that state their own end
  filedOn: IsoDate, // SEC filing date, used as the transaction time
  effect: GuidelineEffect,
  effectiveSpan: Span.nullable(), // the words that state the effective date
  secFilingUrl: z.string().url(),
  secExhibitUrl: z.string().url(),
  sha256: z.string(),
  textSha256: z.string(),
});
export type DocumentRecord = z.infer<typeof DocumentRecord>;

export const Agreement = z.object({
  id: z.string(),
  manager: z.string(),
  client: z.string(),
  title: z.string(),
});
export type Agreement = z.infer<typeof Agreement>;

// ---------- Rules as stated by one document, and compiled rule versions ----------

/** One restriction as a single document states it, after validation and grounding. */
export const StatedRule = z.object({
  docId: z.string(),
  key: z.string(), // canonical identity, see ruleKey()
  accountScope: z.string().nullable(), // a named sub account, or null for the whole mandate
  title: z.string(),
  spec: RuleSpec,
  timing: Timing,
  span: Span, // the clause
  thresholdSpan: Span.nullable(), // the words that carry the number
  flags: z.array(z.string()),
});
export type StatedRule = z.infer<typeof StatedRule>;

export const ChangeReason = z.enum(["INITIAL", "RESTATEMENT", "AMENDMENT", "TEMPORARY", "EXPIRY"]);
export type ChangeReason = z.infer<typeof ChangeReason>;

export const RuleVersion = z.object({
  versionId: z.string(),
  agreementId: z.string(),
  key: z.string(),
  accountScope: z.string().nullable(),
  title: z.string(),
  spec: RuleSpec,
  timing: Timing,
  validFrom: IsoDate,
  validTo: IsoDate,
  txFrom: IsoDate,
  txTo: IsoDate,
  docId: z.string(),
  span: Span,
  thresholdSpan: Span.nullable(),
  changeReason: ChangeReason,
  previousVersionId: z.string().nullable(),
  flags: z.array(z.string()),
});
export type RuleVersion = z.infer<typeof RuleVersion>;
