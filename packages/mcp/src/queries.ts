// The answers behind each tool, as pure functions of exported data that the caller has loaded.
//
// Each function reads only what it is given and returns plain JSON-ready objects, or a QueryError
// when the question cannot be answered from the data (an unknown rule key, a clause outside the
// document). Every rule in an answer carries its instrument and verbatim quote; nothing is filled in
// that the export does not hold. Dates are ISO strings, and periods are closed open: a rule "since"
// D governs D, and "endsOn" is the first day it no longer governs.

import {
  OPEN_DATE,
  describeSpec,
  diffRulebooks,
  ruleHistory,
  rulebookAsOf,
  timingLabel,
  type PortfolioSnapshot,
  type Provision,
  type RuleVersion,
} from "@ima/core";
import { checkRules, countStatuses, measurementTerms, provisionJson, usd, type ProvisionJson, type RuleCheck } from "./check.ts";
import type { AgreementEntry, DocFile, IndexFile, Instrument, RulebookFile, Scenario } from "./store.ts";

/** A question the data cannot answer as asked; the message says why and what would work. */
export class QueryError extends Error {
  override name = "QueryError";
}

// ---------- Shared shapes ----------

export interface InstrumentJson {
  readonly docId: string;
  readonly title: string;
  readonly kind: string;
  readonly effectiveFrom: string | null;
  readonly effectiveTo?: string;
  readonly filedOn: string;
  readonly secExhibitUrl: string;
}

export interface RuleJson {
  readonly key: string;
  readonly title: string;
  readonly accountScope: string | null;
  readonly description: string;
  readonly timing: string;
  readonly since: string;
  readonly endsOn?: string;
  readonly instrument: string;
  readonly quote: string;
  readonly clause: { readonly docId: string; readonly start: number; readonly end: number };
  readonly flags?: readonly string[];
}

const instrumentJson = (d: Instrument): InstrumentJson => ({
  docId: d.docId,
  title: d.title,
  kind: d.kind,
  effectiveFrom: d.effectiveFrom,
  ...(d.effectiveTo === null ? {} : { effectiveTo: d.effectiveTo }),
  filedOn: d.filedOn,
  secExhibitUrl: d.secExhibitUrl,
});

export const ruleJson = (v: RuleVersion): RuleJson => ({
  key: v.key,
  title: v.title,
  accountScope: v.accountScope,
  description: describeSpec(v.spec),
  timing: timingLabel(v.timing),
  since: v.validFrom,
  ...(v.validTo === OPEN_DATE ? {} : { endsOn: v.validTo }),
  instrument: v.docId,
  quote: v.span.exact,
  clause: { docId: v.span.docId, start: v.span.start, end: v.span.end },
  ...(v.flags.length > 0 ? { flags: v.flags } : {}),
});

/** The instruments the given rules cite, keyed by document id, in the order the export lists them. */
function instrumentsOf(rulebook: RulebookFile, docIds: Iterable<string>): Record<string, InstrumentJson> {
  const wanted = new Set(docIds);
  return Object.fromEntries(rulebook.documents.filter((d) => wanted.has(d.docId)).map((d) => [d.docId, instrumentJson(d)]));
}

const uniqueDocIds = (versions: readonly RuleVersion[]): string[] => [...new Set(versions.map((v) => v.docId))];

const knowledgeLabel = (knownAt: string | undefined): string =>
  knownAt === undefined ? "under current knowledge (every filing in the corpus)" : `as the public record stood on ${knownAt} (filings made on or before that day)`;

function describeInstruments(rulebook: RulebookFile, docIds: readonly string[]): string {
  const byId = new Map(rulebook.documents.map((d) => [d.docId, d]));
  return docIds
    .map((id) => {
      const d = byId.get(id);
      return d === undefined ? id : `${id} (${d.title}, effective ${d.effectiveFrom ?? "undated"}, filed ${d.filedOn})`;
    })
    .join("; ");
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

// ---------- list_agreements ----------

export function listAgreements(index: IndexFile, snapshotDates: ReadonlyMap<string, readonly string[]>) {
  return {
    agreements: index.agreements.map((a) => ({
      id: a.id,
      title: a.title,
      accounts: a.accounts.map((x) => x.scope),
      firstEffective: a.firstEffective,
      lastEffective: a.lastEffective,
      instruments: a.documents.length,
      instrumentIds: a.documents,
      ruleVersions: a.versionCount,
      syntheticSnapshotDates: snapshotDates.get(a.id) ?? [],
    })),
    note:
      "accounts are the named accounts a rule can be scoped to; a rule with no account scope governs the whole mandate. syntheticSnapshotDates are invented portfolios for check_portfolio, not the client's holdings.",
  };
}

// ---------- get_rulebook ----------

export function getRulebook(agreement: AgreementEntry, rulebook: RulebookFile, asOf: string, knownAt: string | undefined) {
  const rules = rulebookAsOf(rulebook.versions, agreement.id, asOf, knownAt);
  const docIds = uniqueDocIds(rules);
  const provisions: ProvisionJson[] = docIds.flatMap((id) => (rulebook.provisions[id] ?? []).map((p: Provision) => provisionJson(p, null)));
  const summary =
    rules.length === 0
      ? `No rules in force on ${asOf} for ${agreement.title}, ${knowledgeLabel(knownAt)}. The agreement's instruments take effect from ${agreement.firstEffective ?? "an unstated date"} to ${agreement.lastEffective ?? "an unstated date"}.`
      : `${plural(rules.length, "rule")} in force on ${asOf} for ${agreement.title}, ${knowledgeLabel(knownAt)}, stated by ${describeInstruments(rulebook, docIds)}.`;
  const current = knownAt === undefined ? null : rulebookAsOf(rulebook.versions, agreement.id, asOf);
  const differs = current !== null && JSON.stringify(current.map((v) => v.versionId)) !== JSON.stringify(rules.map((v) => v.versionId));
  return {
    agreementId: agreement.id,
    asOf,
    ...(knownAt === undefined ? {} : { knownAt }),
    summary,
    ...(differs && current !== null
      ? { currentKnowledge: `Under current knowledge ${plural(current.length, "rule")} are in force on ${asOf}, stated by ${describeInstruments(rulebook, uniqueDocIds(current))}.` }
      : {}),
    rules: rules.map(ruleJson),
    instruments: instrumentsOf(rulebook, docIds),
    provisions,
  };
}

// ---------- rule_history ----------

export function ruleHistoryOf(agreement: AgreementEntry, rulebook: RulebookFile, ruleKey: string) {
  const all = rulebook.versions.filter((v) => v.key === ruleKey);
  if (all.length === 0) {
    const needle = ruleKey.toLowerCase();
    const near = [...new Set(rulebook.versions.map((v) => v.key))].filter((k) => k.toLowerCase().includes(needle) || needle.includes(k.toLowerCase())).slice(0, 12);
    throw new QueryError(
      `No rule ${ruleKey} in ${agreement.id}.${near.length > 0 ? ` Keys that contain it: ${near.join(", ")}.` : ""} Rule keys come from get_rulebook or search_rules.`,
    );
  }
  const versions = ruleHistory(rulebook.versions, agreement.id, ruleKey);
  const superseded = all
    .filter((v) => v.txTo !== OPEN_DATE)
    .sort((a, b) => a.txFrom.localeCompare(b.txFrom) || a.validFrom.localeCompare(b.validFrom))
    .map((v) => ({
      instrument: v.docId,
      believedFrom: v.txFrom,
      believedUntil: v.txTo,
      since: v.validFrom,
      ...(v.validTo === OPEN_DATE ? { endsOn: "open (no end known then)" } : { endsOn: v.validTo }),
      description: describeSpec(v.spec),
    }));
  const line = versions.map((v) => `${v.docId} from ${v.validFrom}${v.validTo === OPEN_DATE ? "" : ` until ${v.validTo}`}: ${describeSpec(v.spec)}`).join("; ");
  return {
    agreementId: agreement.id,
    ruleKey,
    summary: `${plural(versions.length, "version")} under current knowledge: ${line}.`,
    versions: versions.map((v) => ({ ...ruleJson(v), changeReason: v.changeReason })),
    supersededBeliefs: superseded,
    supersededNote:
      "A superseded belief is what the public record showed between believedFrom and believedUntil (filing dates) before a later filing changed it, usually by ending a rule the record had shown as open.",
    instruments: instrumentsOf(rulebook, uniqueDocIds(all)),
  };
}

// ---------- compare_dates ----------

export function compareDates(agreement: AgreementEntry, rulebook: RulebookFile, from: string, to: string, knownAt: string | undefined) {
  const before = rulebookAsOf(rulebook.versions, agreement.id, from, knownAt);
  const after = rulebookAsOf(rulebook.versions, agreement.id, to, knownAt);
  const changes = diffRulebooks(before, after);
  const added: RuleJson[] = [];
  const removed: RuleJson[] = [];
  const changed: Array<{ key: string; before: RuleJson; after: RuleJson }> = [];
  const unchanged: Array<{ key: string; instrumentBefore: string; instrumentAfter: string }> = [];
  for (const c of changes) {
    switch (c.kind) {
      case "ADDED":
        added.push(ruleJson(c.after));
        break;
      case "REMOVED":
        removed.push(ruleJson(c.before));
        break;
      case "CHANGED":
        changed.push({ key: c.before.key, before: ruleJson(c.before), after: ruleJson(c.after) });
        break;
      case "UNCHANGED":
        unchanged.push({ key: c.before.key, instrumentBefore: c.before.docId, instrumentAfter: c.after.docId });
        break;
      default: {
        const unreachable: never = c;
        throw new Error(`unknown change ${JSON.stringify(unreachable)}`);
      }
    }
  }
  return {
    agreementId: agreement.id,
    from,
    to,
    ...(knownAt === undefined ? {} : { knownAt }),
    summary: `From ${from} to ${to} for ${agreement.title}, ${knowledgeLabel(knownAt)}: ${added.length} added, ${removed.length} removed, ${changed.length} changed in terms, ${unchanged.length} unchanged.`,
    added,
    removed,
    changed,
    unchanged,
    note: "Rules are matched by key. Unchanged means the same terms and timing, possibly restated by a later instrument.",
    instruments: instrumentsOf(rulebook, uniqueDocIds([...before, ...after])),
  };
}

// ---------- get_clause ----------

export const CLAUSE_CONTEXT = 400;

export function getClause(doc: DocFile, start: number, end: number) {
  if (!(start < end) || end > doc.text.length) {
    throw new QueryError(`${doc.docId} has ${doc.text.length} characters; a clause needs 0 <= start < end <= ${doc.text.length}, got ${start} to ${end}.`);
  }
  const from = Math.max(0, start - CLAUSE_CONTEXT);
  const to = Math.min(doc.text.length, end + CLAUSE_CONTEXT);
  return {
    docId: doc.docId,
    title: doc.title,
    kind: doc.kind,
    effectiveFrom: doc.effectiveFrom,
    filedOn: doc.filedOn,
    secExhibitUrl: doc.secExhibitUrl,
    secFilingUrl: doc.secFilingUrl,
    start,
    end,
    quote: doc.text.slice(start, end),
    before: `${from > 0 ? "…" : ""}${doc.text.slice(from, start)}`,
    after: `${doc.text.slice(end, to)}${to < doc.text.length ? "…" : ""}`,
  };
}

// ---------- search_rules ----------

export const SEARCH_LIMIT = 25;

export function searchRules(rulebooks: readonly RulebookFile[], query: string) {
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 0);
  if (terms.length === 0) throw new QueryError("The query has no words to search for.");
  const hits = rulebooks.flatMap((rulebook) =>
    rulebook.versions
      .filter((v) => v.txTo === OPEN_DATE)
      .filter((v) => {
        const haystack = [v.key, v.title, describeSpec(v.spec), v.span.exact, v.accountScope ?? ""].join(" ").toLowerCase();
        return terms.every((t) => haystack.includes(t));
      }),
  );
  hits.sort((a, b) => a.agreementId.localeCompare(b.agreementId) || a.key.localeCompare(b.key) || a.validFrom.localeCompare(b.validFrom));
  return {
    query,
    total: hits.length,
    ...(hits.length > SEARCH_LIMIT ? { shown: SEARCH_LIMIT, narrowing: "Add words or an agreementId to see the rest." } : {}),
    results: hits.slice(0, SEARCH_LIMIT).map((v) => {
      const rule = ruleJson(v);
      return { agreementId: v.agreementId, ...rule, quote: rule.quote.length > 300 ? `${rule.quote.slice(0, 300)}…` : rule.quote };
    }),
    note: "Matches every word against rule keys, titles, plain English descriptions and clause quotes, under current knowledge. Use get_clause with a result's clause for the full text around it.",
  };
}

// ---------- check_portfolio ----------

export interface PortfolioSource {
  readonly kind: "synthetic" | "supplied";
  readonly account: string | null;
  readonly scenario?: Scenario;
}

export const CONTRIBUTOR_LIMIT = 5;

export function checkPortfolio(
  agreement: AgreementEntry,
  rulebook: RulebookFile,
  asOf: string,
  knownAt: string | undefined,
  portfolio: PortfolioSnapshot,
  source: PortfolioSource,
) {
  const rules = rulebookAsOf(rulebook.versions, agreement.id, asOf, knownAt);
  const results: RuleCheck[] = checkRules(rules, portfolio, {
    account: source.account,
    accounts: agreement.accounts.map((a) => a.scope),
    provisions: rulebook.provisions,
    contributorLimit: CONTRIBUTOR_LIMIT,
  });
  const counts = countStatuses(results);
  const accountValue = portfolio.holdings.reduce((sum, h) => sum + h.marketValueCents, 0n) + portfolio.cashCents;
  const docIds = uniqueDocIds(rules);
  return {
    agreementId: agreement.id,
    rulesAsOf: asOf,
    ...(knownAt === undefined ? {} : { knownAt }),
    portfolio: {
      source: source.kind === "synthetic" ? "synthetic snapshot (invented holdings, not the client's)" : "supplied by the caller",
      asOf: portfolio.asOf,
      account: source.account ?? "whole mandate",
      holdings: portfolio.holdings.length,
      cash: usd(portfolio.cashCents),
      accountValue: usd(accountValue),
      ...(source.scenario === undefined ? {} : { scenario: source.scenario.title, story: source.scenario.story }),
    },
    summary:
      `${plural(rules.length, "rule")} in force on ${asOf} ${knowledgeLabel(knownAt)}: ` +
      `${counts.FAIL} fail, ${counts.APPROVAL_REQUIRED} need approval, ${counts.PASS} pass, ${counts.NOT_EVALUABLE} cannot be evaluated from the snapshot, ${counts.OUT_OF_SCOPE} govern another account.`,
    counts,
    results,
    measurementTerms: measurementTerms(docIds, rulebook.provisions),
    instruments: instrumentsOf(rulebook, docIds),
    note:
      "Statuses come from evaluateRule in @ima/core. NOT_EVALUABLE means the snapshot or the rule's terms lack something the test needs; assumptions list every choice the engine made where the text is silent. A rule tested at purchase is a breach only if a purchase caused the failure.",
  };
}
