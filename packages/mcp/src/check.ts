// Rules in force against one portfolio snapshot, as plain JSON.
//
// evaluateRule judges a rule's terms against a snapshot; this module decides which rules a snapshot
// can be judged against and shapes the answer for a reader. A rule scoped to one of the agreement's
// accounts governs that account only, so it is tested only against a snapshot of that account. A
// snapshot of the whole mandate does not say which holdings sit in the account, and a snapshot of
// another account is simply not governed by it; both come back OUT_OF_SCOPE with the reason. A scope
// that did not resolve to any account of the agreement is tested against the whole snapshot, and the
// result says so. Money leaves here as dollar text computed from integer cents.
//
// The holdings export (packages/pipeline/src/export/holdings.ts) prints its summary through this
// module, so the summary and check_portfolio cannot disagree. The scope policy belongs in @ima/core,
// beside evaluateRule, once the web app needs it too.

import { deadline, describeSpec, evaluateRule, timingLabel, type PortfolioSnapshot, type Provision, type RuleEvaluation, type RuleVersion } from "@ima/core";

// ---------- Scope ----------

export type ScopeFit = { readonly tested: true; readonly notes: readonly string[] } | { readonly tested: false; readonly reason: string };

/**
 * Whether a rule governs the holdings a snapshot covers.
 * @param account the account the snapshot covers, or null for the whole mandate
 * @param accounts the agreement's account list
 */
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

// ---------- Money ----------

/** Integer cents as "$1,234,567.89", exact for any size. */
export function usd(cents: bigint): string {
  const negative = cents < 0n;
  const size = negative ? -cents : cents;
  const whole = (size / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (size % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}$${whole}.${fraction}`;
}

// ---------- Results ----------

export type CheckStatus = RuleEvaluation["status"] | "OUT_OF_SCOPE";

export interface ContributorJson {
  readonly holdingId: string;
  readonly name: string;
  readonly marketValue: string;
}

export interface ProvisionJson {
  readonly docId: string;
  readonly kind: Provision["kind"];
  readonly appliesTo: string; // "ALL_GUIDELINES", or the rule key or title the instrument ties it to
  readonly statement: string;
  readonly quote: string;
  readonly days?: number;
  readonly dayType?: string;
  readonly anchor?: string;
  /** For a cure or notice period: the due date counted from the snapshot date, with how it was counted. */
  readonly deadline?: { readonly due: string; readonly basis: string; readonly notes: readonly string[] } | { readonly notComputable: string };
}

export interface RuleCheck {
  readonly key: string;
  readonly title: string;
  readonly accountScope: string | null;
  readonly instrument: string;
  readonly description: string;
  readonly timing: string;
  readonly status: CheckStatus;
  readonly limit?: string;
  readonly measured?: string;
  readonly basis?: string;
  readonly headroom?: string | null;
  readonly numerator?: string;
  readonly denominator?: string;
  readonly reason?: string;
  readonly contributors?: readonly ContributorJson[];
  readonly moreContributors?: number;
  readonly assumptions?: readonly string[];
  readonly provisions?: readonly ProvisionJson[];
}

export interface CheckContext {
  readonly account: string | null;
  readonly accounts: readonly string[];
  /** Provisions by document id, as the rulebook export carries them. */
  readonly provisions: Readonly<Record<string, readonly Provision[]>>;
  /** How many contributors to list per rule before counting the rest. */
  readonly contributorLimit: number;
}

const STATUS_ORDER: Readonly<Record<CheckStatus, number>> = {
  FAIL: 0,
  APPROVAL_REQUIRED: 1,
  PASS: 2,
  NOT_EVALUABLE: 3,
  OUT_OF_SCOPE: 4,
};

/** Provisions the rule's own instrument states for all its guidelines or for this rule by key or title. */
function provisionsFor(rule: RuleVersion, ctx: CheckContext, kinds: ReadonlySet<Provision["kind"]>): readonly Provision[] {
  return (ctx.provisions[rule.docId] ?? []).filter(
    (p) => kinds.has(p.kind) && (p.appliesTo === "ALL_GUIDELINES" || p.appliesTo === rule.key || p.appliesTo === rule.title),
  );
}

export function provisionJson(p: Provision, clockStart: string | null): ProvisionJson {
  const base: ProvisionJson = {
    docId: p.span.docId,
    kind: p.kind,
    appliesTo: p.appliesTo,
    statement: p.statement,
    quote: p.span.exact,
    ...(p.days === null ? {} : { days: p.days }),
    ...(p.dayType === null ? {} : { dayType: p.dayType }),
    ...(p.anchor === null ? {} : { anchor: p.anchor }),
  };
  if (clockStart === null || (p.kind !== "CURE" && p.kind !== "NOTIFY")) return base;
  const due = deadline(clockStart, p, new Set());
  switch (due.status) {
    case "COMPUTED":
      return {
        ...base,
        deadline: {
          due: due.due,
          basis: due.basis,
          notes: [...due.notes, `Counted from the snapshot date, ${clockStart}, as the start date`, "No holiday calendar was supplied, so only weekends were skipped"],
        },
      };
    case "NOT_COMPUTABLE":
      return { ...base, deadline: { notComputable: due.reason } };
    default: {
      const unreachable: never = due;
      throw new Error(`unknown deadline status ${JSON.stringify(unreachable)}`);
    }
  }
}

const REMEDIES: ReadonlySet<Provision["kind"]> = new Set(["CURE", "NOTIFY", "APPROVAL", "EXCEPTION_PROCESS"]);

/** One rule in force against the snapshot, or the reason it was not tested. */
export function checkRule(rule: RuleVersion, portfolio: PortfolioSnapshot, ctx: CheckContext): RuleCheck {
  const head = {
    key: rule.key,
    title: rule.title,
    accountScope: rule.accountScope,
    instrument: rule.docId,
    description: describeSpec(rule.spec),
    timing: timingLabel(rule.timing),
  };
  const fit = scopeFit(rule.accountScope, ctx.account, ctx.accounts);
  if (!fit.tested) return { ...head, status: "OUT_OF_SCOPE", reason: fit.reason };
  const result = evaluateRule(rule.spec, rule.timing, portfolio);
  const shown = result.contributors.slice(0, ctx.contributorLimit).map((c) => ({ holdingId: c.holdingId, name: c.name, marketValue: usd(c.marketValueCents) }));
  const listed = {
    ...(shown.length > 0 ? { contributors: shown } : {}),
    ...(result.contributors.length > shown.length ? { moreContributors: result.contributors.length - shown.length } : {}),
    ...(fit.notes.length + result.assumptions.length > 0 ? { assumptions: [...fit.notes, ...result.assumptions] } : {}),
  };
  switch (result.status) {
    case "NOT_EVALUABLE":
      return { ...head, status: result.status, limit: result.limit, reason: result.reason, ...listed };
    case "PASS":
    case "FAIL":
    case "APPROVAL_REQUIRED": {
      const provisions = result.status === "PASS" ? [] : provisionsFor(rule, ctx, REMEDIES).map((p) => provisionJson(p, result.status === "FAIL" ? portfolio.asOf : null));
      return {
        ...head,
        status: result.status,
        limit: result.limit,
        measured: result.measured,
        basis: result.basis,
        headroom: result.headroom,
        ...(result.numeratorCents === null ? {} : { numerator: usd(result.numeratorCents) }),
        ...(result.denominatorCents === null ? {} : { denominator: usd(result.denominatorCents) }),
        ...listed,
        ...(provisions.length > 0 ? { provisions } : {}),
      };
    }
    default: {
      const unreachable: never = result;
      throw new Error(`unknown evaluation ${JSON.stringify(unreachable)}`);
    }
  }
}

/** Every rule against the snapshot: failures first, then approvals, passes, untestable and out of scope. */
export function checkRules(rules: readonly RuleVersion[], portfolio: PortfolioSnapshot, ctx: CheckContext): RuleCheck[] {
  return rules
    .map((rule) => checkRule(rule, portfolio, ctx))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function countStatuses(checks: readonly RuleCheck[]): Record<CheckStatus, number> {
  const counts: Record<CheckStatus, number> = { FAIL: 0, APPROVAL_REQUIRED: 0, PASS: 0, NOT_EVALUABLE: 0, OUT_OF_SCOPE: 0 };
  for (const c of checks) counts[c.status] += 1;
  return counts;
}

/** Instrument level measurement terms (how and when compliance is tested), from the instruments given. */
export function measurementTerms(docIds: readonly string[], provisions: Readonly<Record<string, readonly Provision[]>>): ProvisionJson[] {
  const kinds: ReadonlySet<Provision["kind"]> = new Set(["MEASUREMENT_BASIS", "PASSIVE_BREACH_EXCLUSION"]);
  return docIds.flatMap((docId) => (provisions[docId] ?? []).filter((p) => kinds.has(p.kind)).map((p) => provisionJson(p, null)));
}
