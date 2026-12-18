// Views over one agreement's rule versions. Pure functions of the versions and the dates asked about.

import { OPEN_DATE, type IsoDate, type Provision, type RuleVersion } from "@ima/core";
import type { DocumentMeta } from "../data/files.ts";

export const WHOLE_MANDATE = "Whole mandate";

export interface ScopeGroup {
  readonly scope: string | null;
  readonly label: string;
  readonly rules: readonly RuleVersion[];
}

/** Rules grouped by account scope, the whole mandate first, then named accounts alphabetically. */
export function groupByScope(rules: readonly RuleVersion[]): ScopeGroup[] {
  const groups = new Map<string | null, RuleVersion[]>();
  for (const rule of rules) groups.set(rule.accountScope, [...(groups.get(rule.accountScope) ?? []), rule]);
  return [...groups]
    .sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b)))
    .map(([scope, list]) => ({ scope, label: scope ?? WHOLE_MANDATE, rules: list }));
}

/**
 * Other beliefs about the same rule on the same date: versions of this key whose valid period covers
 * `asOf` but which were recorded over a different transaction period than the one shown.
 */
export function otherBeliefs(versions: readonly RuleVersion[], key: string, asOf: IsoDate, shown: RuleVersion | null): RuleVersion[] {
  return versions
    .filter((v) => v.key === key && v.validFrom <= asOf && asOf < v.validTo && v.versionId !== shown?.versionId)
    .sort((a, b) => a.txFrom.localeCompare(b.txFrom));
}

export const sameTerms = (a: RuleVersion, b: RuleVersion): boolean => JSON.stringify(a.spec) === JSON.stringify(b.spec) && a.timing === b.timing;

const normalize = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Provisions of the rule's own instrument: those that apply to every guideline or name this rule
 * (by key or by title), and the rest, which name other restrictions.
 */
export function provisionsFor(rule: RuleVersion, provisions: readonly Provision[]): { applying: Provision[]; others: Provision[] } {
  const baseKey = rule.key.replace(/#\d+$/, "");
  const applies = (p: Provision): boolean =>
    p.appliesTo === "ALL_GUIDELINES" || p.appliesTo === rule.key || p.appliesTo === baseKey || normalize(p.appliesTo) === normalize(rule.title);
  return { applying: provisions.filter(applies), others: provisions.filter((p) => !applies(p)) };
}

export interface LimitPoint {
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly value: number;
  readonly unit: string;
  readonly docId: string;
}

/** A numeric limit over time, when every version of the rule has one in the same unit. */
export function limitSteps(history: readonly RuleVersion[]): LimitPoint[] | null {
  const points: LimitPoint[] = [];
  for (const v of history) {
    if (!("limit" in v.spec)) return null;
    points.push({ from: v.validFrom, to: v.validTo, value: Number(v.spec.limit.value), unit: v.spec.limit.unit, docId: v.docId });
  }
  if (points.length < 2) return null;
  const unit = points[0]?.unit;
  return points.every((p) => p.unit === unit && Number.isFinite(p.value)) ? points : null;
}

/** Document ids that the rules in force come from. */
export function sourceDocIds(rules: readonly RuleVersion[]): Set<string> {
  return new Set(rules.map((r) => r.docId));
}

export function documentMap(documents: readonly DocumentMeta[]): Map<string, DocumentMeta> {
  return new Map(documents.map((d) => [d.docId, d]));
}

export const isOpenEnded = (v: RuleVersion): boolean => v.validTo === OPEN_DATE;
