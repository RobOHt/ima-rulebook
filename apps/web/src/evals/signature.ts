// The scorer compares rulebooks by rule signature, "KIND|subject|SIDE:CMP:VALUE:UNIT". This reads one
// back in words for the failing probe list.

import { isRuleKind, ruleKindLabel } from "../lib/labels.ts";

const CMP: Record<string, string> = { LT: "<", LTE: "≤", GT: ">", GTE: "≥" };

function words(token: string): string {
  return token
    .split("+")
    .map((part) => part.replace(/_/g, " ").toLowerCase())
    .join(", ");
}

function bound(text: string): string {
  const [, cmp, value, unit] = text.split(":");
  if (cmp === undefined || value === undefined || unit === undefined) return text;
  const symbol = CMP[cmp] ?? cmp;
  switch (unit) {
    case "PERCENT":
      return `${symbol} ${value}%`;
    case "USD":
      return `${symbol} $${Number(value).toLocaleString("en-US")}`;
    case "YEARS":
      return `${symbol} ${value} years`;
    case "MULTIPLE":
      return `${symbol} ${value}x`;
    default:
      return `${symbol} ${value}`;
  }
}

export function describeSignature(signature: string): string {
  const [kind = "", subject = "", limit = ""] = signature.split("|");
  const kindText = isRuleKind(kind) ? ruleKindLabel(kind) : kind;
  const subjectText = subject
    .split(":")
    .map((part) => (part === "ALLOW_ONLY" ? "only" : part === "PROHIBIT" ? "prohibited" : words(part)))
    .join(" ");
  return [kindText, subjectText, limit === "" ? "" : bound(limit)].filter((s) => s !== "").join(", ");
}
