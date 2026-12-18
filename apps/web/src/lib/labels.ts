// Words for the closed vocabularies of the rulebook. Every switch is exhaustive, so a new kind in
// @ima/core fails the type check here until it has a label.

import type { ChangeReason, DocumentKind, GuidelineEffect, Provision, RuleKind } from "@ima/core";

export function ruleKindLabel(kind: RuleKind): string {
  switch (kind) {
    case "CONCENTRATION":
      return "Concentration";
    case "BUCKET":
      return "Bucket";
    case "TOP_N_CONCENTRATION":
      return "Top N";
    case "MIN_DISTINCT":
      return "Min distinct";
    case "ELIGIBILITY":
      return "Eligibility";
    case "RATING_FLOOR":
      return "Rating floor";
    case "AVERAGE_QUALITY":
      return "Average quality";
    case "PORTFOLIO_METRIC":
      return "Portfolio metric";
    case "LEVERAGE":
      return "Leverage";
    case "ABSOLUTE_AMOUNT":
      return "Absolute amount";
    case "OWNERSHIP":
      return "Ownership";
    case "QUALITATIVE":
      return "Qualitative";
    default: {
      const unreachable: never = kind;
      return String(unreachable);
    }
  }
}

export const RULE_KINDS: readonly RuleKind[] = [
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
];

export function isRuleKind(text: string): text is RuleKind {
  return (RULE_KINDS as readonly string[]).includes(text);
}

/** Noun phrase for an instrument in a sentence, "the amended and restated agreement". */
export function instrumentPhrase(kind: DocumentKind): string {
  switch (kind) {
    case "BASE":
      return "the investment management agreement";
    case "AMENDMENT":
      return "the amendment";
    case "AMENDED_AND_RESTATED":
      return "the amended and restated agreement";
    case "SIDE_LETTER":
      return "the side letter";
    case "GUIDELINES_SCHEDULE":
      return "the guidelines schedule";
    case "REFILING":
      return "the refiled agreement";
    default: {
      const unreachable: never = kind;
      return String(unreachable);
    }
  }
}

export function documentKindLabel(kind: DocumentKind): string {
  switch (kind) {
    case "BASE":
      return "Base agreement";
    case "AMENDMENT":
      return "Amendment";
    case "AMENDED_AND_RESTATED":
      return "Amended and restated";
    case "SIDE_LETTER":
      return "Side letter";
    case "GUIDELINES_SCHEDULE":
      return "Guidelines schedule";
    case "REFILING":
      return "Refiling";
    default: {
      const unreachable: never = kind;
      return String(unreachable);
    }
  }
}

export function effectLabel(effect: GuidelineEffect): string {
  switch (effect) {
    case "REPLACES_ALL":
      return "Replaces all guidelines";
    case "AMENDS_LISTED":
      return "Amends the restrictions it lists";
    case "ADDS_TEMPORARY":
      return "Adds restrictions for a stated period";
    case "NO_GUIDELINE_CHANGE":
      return "No guideline change";
    default: {
      const unreachable: never = effect;
      return String(unreachable);
    }
  }
}

export function changeReasonLabel(reason: ChangeReason): string {
  switch (reason) {
    case "INITIAL":
      return "Initial";
    case "RESTATEMENT":
      return "Restated";
    case "AMENDMENT":
      return "Amended";
    case "TEMPORARY":
      return "Temporary";
    case "EXPIRY":
      return "After expiry";
    default: {
      const unreachable: never = reason;
      return String(unreachable);
    }
  }
}

export function provisionKindLabel(kind: Provision["kind"]): string {
  switch (kind) {
    case "CURE":
      return "Cure";
    case "NOTIFY":
      return "Notify";
    case "REPORT":
      return "Report";
    case "APPROVAL":
      return "Approval";
    case "PASSIVE_BREACH_EXCLUSION":
      return "Passive breach exclusion";
    case "MEASUREMENT_BASIS":
      return "Measurement basis";
    case "EXCEPTION_PROCESS":
      return "Exception process";
    default: {
      const unreachable: never = kind;
      return String(unreachable);
    }
  }
}

/** "30 business days from discovery", or null when the provision states no number of days. */
export function provisionClock(provision: Provision): string | null {
  if (provision.days === null) return null;
  const unit = dayTypeWords(provision.dayType, provision.days);
  const anchor = anchorWords(provision.anchor);
  return `${provision.days} ${unit}${anchor === "" ? "" : ` ${anchor}`}`;
}

function dayTypeWords(dayType: Provision["dayType"], days: number): string {
  const noun = days === 1 ? "day" : "days";
  switch (dayType) {
    case "BUSINESS":
      return `business ${noun}`;
    case "CALENDAR":
      return `calendar ${noun}`;
    case "TRADING":
      return `trading ${noun}`;
    case "UNSTATED":
    case null:
      return `${noun} (kind of day not stated)`;
    default: {
      const unreachable: never = dayType;
      return String(unreachable);
    }
  }
}

function anchorWords(anchor: Provision["anchor"]): string {
  switch (anchor) {
    case "OCCURRENCE":
      return "from occurrence";
    case "DISCOVERY":
      return "from discovery";
    case "NOTICE":
      return "from notice";
    case "UNSTATED":
    case null:
      return "";
    default: {
      const unreachable: never = anchor;
      return String(unreachable);
    }
  }
}

export function disqualificationLabel(reason: string): string {
  switch (reason) {
    case "QUOTE_NOT_FOUND":
      return "Quote not found in the filing";
    case "NUMBER_NOT_IN_QUOTE":
      return "Number not in the quoted words";
    case "INCOMPLETE_SPEC":
      return "Incomplete rule terms";
    default:
      return reason;
  }
}
