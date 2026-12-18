// Checking a synthetic portfolio snapshot against the rules in force. Pure: snapshots and rules in,
// results out; validation of each snapshot is parsePortfolio from @ima/core.
//
// Which rules a snapshot is tested against follows the MCP server's check_portfolio
// (packages/mcp/src/check.ts), so the site and the connector give the same answer. A rule scoped to
// one of the agreement's accounts governs that account only; a snapshot of the whole mandate does not
// say which holdings sit in it, and a snapshot of another account is not governed by it, so both are
// reported as governing another account rather than tested.

import { Subject, evaluateRule, subjectLabel, type IsoDate, type PortfolioSnapshot, type RuleEvaluation, type RuleVersion } from "@ima/core";
import type { Scenario } from "../data/files.ts";
import { isIsoDate } from "../lib/dates.ts";

export interface SnapshotRef {
  readonly index: number;
  /** The snapshot's own date, or null when the raw snapshot does not carry a readable one. */
  readonly asOf: IsoDate | null;
}

/** The dates of raw snapshots, read before validation so the reader can pick one. */
export function snapshotRefs(snapshots: readonly unknown[]): SnapshotRef[] {
  return snapshots.map((raw, index) => {
    const asOf = typeof raw === "object" && raw !== null && "asOf" in raw ? (raw as { asOf: unknown }).asOf : null;
    return { index, asOf: typeof asOf === "string" && isIsoDate(asOf) ? asOf : null };
  });
}

/**
 * The snapshot to check: the one the link names, else the latest dated on or before the as of date,
 * else none. A snapshot from after the as of date is never chosen by default.
 */
export function pickSnapshot(refs: readonly SnapshotRef[], asOf: IsoDate, requested: IsoDate | null): SnapshotRef | null {
  if (requested !== null) {
    const named = refs.find((r) => r.asOf === requested);
    if (named !== undefined) return named;
  }
  const before = refs.filter((r): r is SnapshotRef & { asOf: IsoDate } => r.asOf !== null && r.asOf <= asOf);
  return before.sort((a, b) => b.asOf.localeCompare(a.asOf) || a.index - b.index)[0] ?? null;
}

/** The scenario written for a snapshot: the one at the same index, or else the one with its date. */
export function scenarioFor(scenarios: readonly Scenario[] | undefined, ref: SnapshotRef): Scenario | null {
  if (scenarios === undefined) return null;
  const same = scenarios[ref.index];
  if (same !== undefined && (ref.asOf === null || same.asOf === ref.asOf)) return same;
  return scenarios.find((s) => s.asOf === ref.asOf) ?? null;
}

export type ScopeFit = { readonly tested: true; readonly notes: readonly string[] } | { readonly tested: false; readonly reason: string };

/** Whether a rule governs the holdings a snapshot covers; `account` is null for the whole mandate. */
export function scopeFit(ruleScope: string | null, account: string | null, accounts: readonly string[]): ScopeFit {
  if (ruleScope === null) {
    return { tested: true, notes: account === null ? [] : [`The rule governs the whole mandate; this snapshot covers only the account "${account}"`] };
  }
  if (ruleScope === account) return { tested: true, notes: [] };
  if (!accounts.includes(ruleScope)) {
    return { tested: true, notes: [`The rule names the scope "${ruleScope}", which is not one of the agreement's accounts, so it was tested against the whole snapshot`] };
  }
  return account === null
    ? { tested: false, reason: `The rule governs only the account "${ruleScope}", and the snapshot covers the whole mandate without saying which holdings sit in that account` }
    : { tested: false, reason: `The rule governs the account "${ruleScope}"; this snapshot covers "${account}"` };
}

export type CheckRow =
  | { readonly rule: RuleVersion; readonly tested: true; readonly result: RuleEvaluation; readonly notes: readonly string[] }
  | { readonly rule: RuleVersion; readonly tested: false; readonly reason: string };

export type RowStatus = RuleEvaluation["status"] | "OUT_OF_SCOPE";

export const rowStatus = (row: CheckRow): RowStatus => (row.tested ? row.result.status : "OUT_OF_SCOPE");

export function checkPortfolio(rules: readonly RuleVersion[], portfolio: PortfolioSnapshot, account: string | null, accounts: readonly string[]): CheckRow[] {
  return rules.map((rule): CheckRow => {
    const fit = scopeFit(rule.accountScope, account, accounts);
    if (!fit.tested) return { rule, tested: false, reason: fit.reason };
    return { rule, tested: true, result: evaluateRule(rule.spec, rule.timing, portfolio), notes: fit.notes };
  });
}

export function countStatuses(rows: readonly CheckRow[]): Record<RowStatus, number> {
  const counts: Record<RowStatus, number> = { PASS: 0, FAIL: 0, APPROVAL_REQUIRED: 0, NOT_EVALUABLE: 0, OUT_OF_SCOPE: 0 };
  for (const row of rows) counts[rowStatus(row)]++;
  return counts;
}

/** Failures first, then approvals, then what could not be evaluated, then passes, then other accounts. */
export function orderRows(rows: readonly CheckRow[]): CheckRow[] {
  const rank: Record<RowStatus, number> = { FAIL: 0, APPROVAL_REQUIRED: 1, NOT_EVALUABLE: 2, PASS: 3, OUT_OF_SCOPE: 4 };
  return [...rows].sort((a, b) => rank[rowStatus(a)] - rank[rowStatus(b)] || a.rule.key.localeCompare(b.rule.key));
}

const SUBJECT_CODE = new RegExp(`\\b(${[...Subject.options].sort((a, b) => b.length - a.length).join("|")})\\b`, "g");

/** Engine text with subject codes in words, "only US_TREASURIES" as "only U.S. Treasuries". */
export function readableEngineText(text: string): string {
  return text.replace(SUBJECT_CODE, (code) => subjectLabel(code as Subject));
}
