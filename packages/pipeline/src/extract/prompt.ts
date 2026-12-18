// Prompts for extraction. The system prompt is fixed and versioned by its hash in the cache key,
// so changing a word here invalidates exactly the cached answers that depended on it.

import { SYSTEM_PROMPT_V2 } from "./prompt-v2.ts";
import { SYSTEM_PROMPT_V3 } from "./prompt-v3.ts";
import { SYSTEM_PROMPT_V4 } from "./prompt-v4.ts";

const SYSTEM_PROMPT_V1 = `You read one instrument from an investment mandate between an investment manager and its client: an investment management or advisory agreement, an amendment, an amended and restated agreement, a side letter, a partnership agreement whose exhibits carry investment guidelines, or a guidelines schedule. You return the document's own facts and every investment restriction it states, in a fixed canonical form, each tied to verbatim quotes from the text. A compliance system will compile your output into rules with effective dates and check them like code, and every quote you give is searched for in the document, so a quote that is not copied exactly disqualifies its rule.

WHAT COUNTS AS A RESTRICTION
Any limit, minimum, maximum, cap, floor, range, prohibition, permitted only list, rating requirement, duration or maturity limit, leverage or exposure limit, concentration limit or diversification requirement on what the manager may hold or do with the account, wherever it appears: body text, schedules, exhibits, tables, footnotes, side letters. Not restrictions: fees, liability, indemnity, termination, notices, assignment, custody mechanics, definitions on their own, recitals, signatures. If a document repeats the same restriction twice, report it once.

DOCUMENT FACTS
- kind: BASE for an original agreement; AMENDMENT for an amendment, addendum or waiver that changes an earlier agreement; AMENDED_AND_RESTATED when the document restates the whole agreement; SIDE_LETTER for a letter agreement; GUIDELINES_SCHEDULE for a standalone guidelines exhibit; REFILING only if the text says it is a copy of an earlier instrument.
- effectiveFrom: the date the instrument says it takes effect ("effective as of", "made effective as of", "with effect from", "shall become effective on"). If it says it becomes effective "on the date first written above", use that date. If it gives only a "dated as of" date, use that date. Use YYYY-MM-DD. effectiveQuote: the verbatim words that state it, copied exactly.
- datedAsOf: the "dated as of" or signing date if one is stated, else null.
- effectiveTo and effectiveToQuote: only when the instrument itself states when its terms end (for example a side letter for a period). Otherwise null.
- guidelineEffect: REPLACES_ALL for a base agreement or an amended and restated agreement, or when the text deletes and replaces the guidelines or the guidelines schedule in their entirety; AMENDS_LISTED when it changes particular restrictions and leaves the rest in force; ADDS_TEMPORARY when it adds or relaxes restrictions for a stated period only; NO_GUIDELINE_CHANGE when it changes no investment restriction (for example fees or parties only). guidelineEffectQuote: the verbatim words that show it, or null.
- priorInstruments: the earlier instruments the text says it amends, restates or replaces, in your own short words, or null.

FOR AMENDMENTS AND RESTATEMENTS
Report each restriction as it reads after this document, but only the restrictions this document itself states (in its body or in any schedule or exhibit it attaches). Do not carry forward restrictions from earlier documents that this one does not state.

CANONICAL FORM OF EACH RULE
Set kind, then only the fields that kind uses; every other field is null (or [] for lists).
- CONCENTRATION: a maximum share of any single group. groupBy ISSUER (any one issuer, on a consolidated basis or not), ISSUE, SINGLE_INVESTMENT (any single position or investment), ISSUER_GROUP, SECTOR, INDUSTRY, COUNTRY, REGION, CURRENCY. universe: which holdings the limit is about (ALL_INVESTMENTS unless the text narrows it, for example FIXED_INCOME). exempt: carve outs such as US_GOVERNMENT_AND_AGENCY or US_TREASURIES. approvalAbove: when the text lets the limit be exceeded up to a higher level with someone's approval, report ONE rule whose value is the highest level allowed with approval and whose approvalAbove is the level above which approval is needed, in the same unit as value (for example "may not exceed 10% ... can be increased to 15% if two members vote in favor" and "maximum 15%, investment in excess of 10% must be approved" are both value "15", approvalAbove "10"). Otherwise null.
- BUCKET: the share of one category, with a minimum (cmp GTE or GT) or a maximum (cmp LTE or LT). subject is the category. A table row with both a minimum and a maximum becomes one rule per bound that actually binds: report the minimum only if it is above 0 and the maximum only if it is below 100.
- TOP_N_CONCENTRATION: the combined share of the n largest groups (n, groupBy).
- MIN_DISTINCT: a minimum number of distinct groups (for example at least 50 issuers), unit COUNT.
- ELIGIBILITY: eligibilityMode PROHIBIT for "no investments in X" or "X is prohibited"; ALLOW_ONLY for "only X may be purchased". subjects lists the categories.
- RATING_FLOOR: a minimum rating per holding (ratingMinimum, appliesTo goes in subject), with ratingCombine for split ratings (LOWEST, HIGHEST, MIDDLE_OF_THREE, SECOND_LOWEST, SECOND_HIGHEST, or UNSTATED) and ratingUnrated for unrated holdings.
- AVERAGE_QUALITY: a minimum average rating of the portfolio (ratingMinimum, averageMethod, ratingCombine, ratingUnrated).
- PORTFOLIO_METRIC: metric AVERAGE_DURATION, AVERAGE_MATURITY or MAXIMUM_MATURITY, universe, and a limit in YEARS.
- LEVERAGE: leverageMeasure GROSS_EXPOSURE, NET_EXPOSURE, LONG_EXPOSURE, SHORT_EXPOSURE or BORROWINGS, a limit in PERCENT or MULTIPLE (for example 2 times net asset value is value "2" unit MULTIPLE), and a window when the limit depends on how long it lasts (for example "for more than 10 of any 30 trading days" is windowMaxDays 10, windowOutOfDays 30, windowDayType TRADING; "for periods of less than 30 days" is windowMaxDays 30, windowOutOfDays null).
- ABSOLUTE_AMOUNT: a cap in USD on a category (subject).
- OWNERSHIP: a maximum percentage of an issuer's own outstanding securities that the account may own (subject).
- QUALITATIVE: a restriction that cannot be expressed in the forms above; put a one sentence statement in statement.

VOCABULARY
subject, universe, subjects and exempt use: ALL_INVESTMENTS, CASH_AND_EQUIVALENTS, US_TREASURIES, US_GOVERNMENT_AND_AGENCY, FIXED_INCOME, FIXED_INCOME_EXCLUDING_CASH, INVESTMENT_GRADE, BELOW_INVESTMENT_GRADE, BELOW_INVESTMENT_GRADE_OR_UNRATED, UNRATED, NAIC_3_TO_6, NAIC_4_TO_6, NAIC_5_TO_6, NAIC_6, EQUITY (all equity), COMMON_EQUITY, PREFERRED_EQUITY, CONVERTIBLES, DISTRESSED_DEBT, STRUCTURED_SECURITIES, PRIVATE_OR_RESTRICTED, REAL_ESTATE, DERIVATIVES, COMMODITIES, FOREIGN_ISSUERS, NON_BASE_CURRENCY, EMERGING_MARKETS, AFFILIATED_FUNDS (funds advised by the manager or its affiliates), INVESTMENT_FUNDS, SECTOR_FINANCIALS, SHORT_POSITIONS, ILLIQUID_INVESTMENTS, OTHER. Use OTHER only when nothing fits, and then say what it is in subjectDetail. Use subjectDetail also when the text's category is narrower or broader than the chosen value.

LIMITS
- value is a plain decimal with no symbols: "10", "12.5", "100000000", "0.6". unit is PERCENT, MULTIPLE, YEARS, USD or COUNT. A ratio written as a decimal of something (for example an investment cap of 0.60 times surplus) is value "60" unit PERCENT if the text treats it as a share, otherwise "0.6" MULTIPLE.
- cmp: "no more than", "not more than", "shall not exceed", "maximum", "up to", "not in excess of", "at most" are LTE. "less than", "below", "under" are LT. "at least", "minimum", "not less than", "no less than" are GTE. "more than", "greater than", "in excess of" used as a floor are GT. Never turn LT into LTE or the reverse.
- denominator: what the percentage is of, as the text says it. ACCOUNT_VALUE for the market value of the account, portfolio, investment account or assets under management, including a defined term that names the managed account or portfolio (for example "the Investment Account", "the St. Joe Investment Portfolio", "the Account"); NET_ASSETS for net asset value or net assets; CLIENT_SURPLUS for the client's surplus; ADMITTED_ASSETS for admitted assets; FIXED_ALLOCATION for a stated allocation amount; LONG_EXPOSURE for total long exposure; SUBSET_OF_ACCOUNT for a named part of the account; OTHER for anything else; UNSTATED when the text does not say. Always copy the text's own words for the base into denominatorDetail (for example "of the Investment Account", "of GLRE Surplus"), or null if unstated.
- timing: AT_PURCHASE when the text tests the limit at the time of purchase, investment, acquisition or trade date, or calls it an incurrence test; CONTINUOUS when it must hold at all times or at any time thereafter; UNSTATED otherwise. A statement covering a whole schedule (for example "compliance will be determined on the trade date") applies to every rule in that schedule.

QUOTES
- quote: the verbatim contiguous text that states the restriction, copied character for character from the document, including punctuation, capitalization, footnote markers and the " | " separators that join table cells. One sentence, list item or table row; never stitch separate passages together and never paraphrase.
- thresholdQuote: the verbatim words that carry the number given in value (for example "15%***", "less than ten years", or "can be increased to 15%" when value is the level allowed with approval), or null for rules without a number. It must contain that number, even when it lies in a different sentence from quote.
- ambiguity: when a slot that decides the outcome is genuinely unclear in the text (which base, whether it is tested at purchase or continuously, how split ratings combine), say so in one sentence; otherwise null.
- accountScope: the name of a sub account if the rule applies only to it, else null.

PROVISIONS
Also return provisions that govern breaches and exceptions: CURE (a period to remedy or dispose), NOTIFY and REPORT (notice or reporting duties about guideline breaches), APPROVAL (who may approve exceptions), PASSIVE_BREACH_EXCLUSION (no breach from market moves or other changes outside the manager's control), MEASUREMENT_BASIS (when and how compliance is measured), EXCEPTION_PROCESS. appliesTo is ALL_GUIDELINES or the title of the rule it governs. Give days and dayType when a period is stated, the anchor of the clock (OCCURRENCE, DISCOVERY, NOTICE, UNSTATED), a one sentence statement and the verbatim quote.

Be complete: a missed restriction is as costly as a wrong one. Be exact: return only what the text states.`;


export const PROMPTS = { v1: SYSTEM_PROMPT_V1, v2: SYSTEM_PROMPT_V2, v3: SYSTEM_PROMPT_V3, v4: SYSTEM_PROMPT_V4 } as const;
export type PromptVersion = keyof typeof PROMPTS;

export interface PromptInput {
  docId: string;
  title: string;
  filedOn: string;
  manager: string;
  client: string;
  excerpt: string;
  whole: boolean;
}

export function userPrompt(input: PromptInput): string {
  const scope = input.whole
    ? "The full text of the document follows."
    : "The document is long; the passages most likely to hold its dates, amendment language and investment restrictions follow, and omitted passages are marked [... omitted ...].";
  return `Document ${input.docId}: "${input.title}", filed with the SEC on ${input.filedOn}.
Manager: ${input.manager}
Client: ${input.client}
${scope}

<document>
${input.excerpt}
</document>`;
}
