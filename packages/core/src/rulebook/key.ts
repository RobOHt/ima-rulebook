// Canonical rule identity.
//
// A rule keeps its key across documents, which is how an amendment's "single issuer limit of 15%"
// is recognised as a new version of the base agreement's "10%" rule. The key is derived from the
// specification by code, never taken from the model, so two documents that state the same
// restriction always land on the same key.

import type { Comparator, RuleSpec } from "./schema.ts";

export function side(cmp: Comparator): "MAX" | "MIN" {
  switch (cmp) {
    case "LT":
    case "LTE":
      return "MAX";
    case "GT":
    case "GTE":
      return "MIN";
    default: {
      const unreachable: never = cmp;
      throw new Error(`unknown comparator ${String(unreachable)}`);
    }
  }
}

export function slug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 48);
}

export function ruleKey(spec: RuleSpec, accountScope: string | null, title: string): string {
  const scope = accountScope === null ? "" : `@${slug(accountScope)}`;
  return `${baseKey(spec, title)}${scope}`;
}

function baseKey(spec: RuleSpec, title: string): string {
  switch (spec.kind) {
    // Identity is what is limited and in which direction; the universe and exemptions are terms of
    // the rule that an amendment may change, so they stay out of the key.
    case "CONCENTRATION":
      return `CONCENTRATION/${spec.groupBy}/${side(spec.limit.cmp)}`;
    case "BUCKET": {
      const detail = spec.subject === "OTHER" && spec.subjectDetail !== null ? `:${slug(spec.subjectDetail)}` : "";
      return `BUCKET/${spec.subject}${detail}/${side(spec.limit.cmp)}`;
    }
    case "TOP_N_CONCENTRATION":
      return `TOP_N/${spec.groupBy}/${spec.n}`;
    case "MIN_DISTINCT":
      return `MIN_DISTINCT/${spec.groupBy}`;
    // A prohibition is one rule per prohibited category (validation splits "no preferred or common
    // equity" into two), so lifting one category reads as that rule ending. An allow only list is one
    // rule per account scope whose terms are the list.
    case "ELIGIBILITY": {
      if (spec.mode === "ALLOW_ONLY") return "ELIGIBILITY/ALLOW_ONLY";
      const subjects = [...spec.subjects].sort().join("+");
      const detail = spec.subjects.includes("OTHER") && spec.subjectDetail !== null ? `:${slug(spec.subjectDetail)}` : "";
      return `ELIGIBILITY/PROHIBIT/${subjects}${detail}`;
    }
    case "RATING_FLOOR":
      return `RATING_FLOOR/${spec.appliesTo}`;
    case "AVERAGE_QUALITY":
      return "AVERAGE_QUALITY";
    case "PORTFOLIO_METRIC":
      return `PORTFOLIO_METRIC/${spec.metric}/${side(spec.limit.cmp)}`;
    case "LEVERAGE":
      return `LEVERAGE/${spec.measure}${spec.window === null ? "" : `/WITHIN_${spec.window.maxDays}`}/${side(spec.limit.cmp)}`;
    case "ABSOLUTE_AMOUNT":
      return `ABSOLUTE_AMOUNT/${spec.subject}`;
    case "OWNERSHIP":
      return `OWNERSHIP/${spec.subject}`;
    case "QUALITATIVE":
      return `QUALITATIVE/${slug(title)}`;
    default: {
      const unreachable: never = spec;
      throw new Error(`unknown rule kind ${JSON.stringify(unreachable)}`);
    }
  }
}
