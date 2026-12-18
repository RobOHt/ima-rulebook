// The IMA Rulebook MCP server: read only tools over the exported rulebook JSON.
//
// createServer opens a data directory (IMA_DATA_DIR, by default the web app's public/data) and
// registers seven tools. Inputs are checked by the Zod schemas below before a handler runs; files are
// checked by store.ts when first read; the answers come from the pure functions in queries.ts. A
// question the data cannot answer comes back as a tool error that says why, never as a guess.

import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { parsePortfolio, type PortfolioSnapshot } from "@ima/core";
import { z } from "zod";
import { QueryError, checkPortfolio, compareDates, getClause, getRulebook, listAgreements, ruleHistoryOf, searchRules, type PortfolioSource } from "./queries.ts";
import { DataFileError, openStore, type AgreementEntry, type RulebookFile, type Store } from "./store.ts";

export const DEFAULT_DATA_DIR = fileURLToPath(new URL("../../../apps/web/public/data", import.meta.url));

function isCalendarDate(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

const DateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected a YYYY-MM-DD date").refine(isCalendarDate, "not a calendar date");

const agreementId = z.string().min(1).describe("Agreement id from list_agreements, for example st-joe__fcm");
const asOf = DateText.describe("The date to read the rules for (YYYY-MM-DD): rules whose effective period contains this day");
const knownAt = DateText.optional().describe(
  "Optional (YYYY-MM-DD): answer as the public record stood on this day, counting only instruments filed with the SEC on or before it. Omit for current knowledge.",
);

const ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const instructions = (store: Store): string =>
  [
    `Rules compiled from ${store.index.documents.length} SEC filed investment management agreements, amendments, restatements and side letters, grouped into ${store.index.agreements.length} agreements.`,
    "Every rule carries the instrument that states it (id, title, effective and filing dates, SEC exhibit URL) and its verbatim clause; cite both.",
    "Time has two axes: asOf picks the day a rule governs (effective dates), knownAt picks what the public record showed on a day (SEC filing dates).",
    "Start with list_agreements or search_rules, then get_rulebook for a date. Portfolios used by check_portfolio are synthetic unless the caller supplies one.",
  ].join(" ");

function reply(answer: () => unknown): CallToolResult {
  try {
    return { content: [{ type: "text", text: JSON.stringify(answer()) }] };
  } catch (error) {
    if (error instanceof QueryError || error instanceof DataFileError) return { isError: true, content: [{ type: "text", text: error.message }] };
    throw error;
  }
}

function agreementOf(store: Store, id: string): { agreement: AgreementEntry; rulebook: RulebookFile } {
  const agreement = store.agreement(id);
  if (agreement === undefined) throw new QueryError(`No agreement ${id}. The agreements are: ${store.index.agreements.map((a) => a.id).join(", ")}.`);
  return { agreement, rulebook: store.rulebook(id) };
}

function snapshotDates(store: Store): Map<string, string[]> {
  return new Map(store.index.agreements.map((a) => [a.id, (store.holdings(a.id)?.snapshots ?? []).map((s) => s.scenario.asOf)]));
}

interface PortfolioArgs {
  readonly agreementId: string;
  readonly asOf: string;
  readonly snapshotDate?: string | undefined;
  readonly portfolio?: Record<string, unknown> | undefined;
  readonly account?: string | undefined;
}

/** The snapshot to test: the caller's, validated by parsePortfolio, or the synthetic one for the date. */
function portfolioFor(store: Store, agreement: AgreementEntry, args: PortfolioArgs): { portfolio: PortfolioSnapshot; source: PortfolioSource } {
  if (args.portfolio !== undefined) {
    if (args.snapshotDate !== undefined) throw new QueryError("Give snapshotDate or portfolio, not both.");
    const parsed = parsePortfolio(args.portfolio);
    if (!parsed.ok) throw new QueryError(`The portfolio is not a valid snapshot: ${parsed.issues.slice(0, 10).join("; ")}`);
    if (parsed.portfolio.agreementId !== agreement.id) throw new QueryError(`The portfolio is for ${parsed.portfolio.agreementId}, not ${agreement.id}.`);
    const accounts = agreement.accounts.map((a) => a.scope);
    if (args.account !== undefined && !accounts.includes(args.account)) {
      throw new QueryError(`${agreement.id} has no account "${args.account}". Its accounts: ${accounts.length === 0 ? "none" : accounts.join(", ")}.`);
    }
    return { portfolio: parsed.portfolio, source: { kind: "supplied", account: args.account ?? null } };
  }
  if (args.account !== undefined) throw new QueryError("account describes a supplied portfolio; each synthetic snapshot states its own account.");
  const holdings = store.holdings(agreement.id);
  if (holdings === null) {
    const withSnapshots = [...snapshotDates(store)].filter(([, dates]) => dates.length > 0).map(([id]) => id);
    throw new QueryError(`There are no synthetic snapshots for ${agreement.id}; supply a portfolio. Agreements with synthetic snapshots: ${withSnapshots.join(", ")}.`);
  }
  const date = args.snapshotDate ?? args.asOf;
  const found = holdings.snapshots.find((s) => s.scenario.asOf === date);
  if (found === undefined) {
    throw new QueryError(`No synthetic snapshot for ${agreement.id} on ${date}. Its snapshot dates: ${holdings.snapshots.map((s) => s.scenario.asOf).join(", ")}.`);
  }
  return { portfolio: found.portfolio, source: { kind: "synthetic", account: found.scenario.account, scenario: found.scenario } };
}

/** An MCP server over the exported data in dataDir. */
export function createServer(dataDir: string = process.env["IMA_DATA_DIR"] ?? DEFAULT_DATA_DIR): McpServer {
  const store = openStore(dataDir);
  const server = new McpServer({ name: "ima-rulebook", version: "0.1.0" }, { instructions: instructions(store) });

  server.registerTool(
    "list_agreements",
    {
      title: "List agreements",
      description:
        "Lists the agreements in the corpus: id, title, named accounts, first and last effective dates, the number and ids of their filed instruments, rule version counts, and the dates of synthetic snapshots available to check_portfolio. Call this first to find an agreementId.",
      annotations: ANNOTATIONS,
    },
    () => reply(() => listAgreements(store.index, snapshotDates(store))),
  );

  server.registerTool(
    "get_rulebook",
    {
      title: "Rules in force on a date",
      description:
        "Every rule in force for an agreement on a date: key, title, account scope (null means the whole mandate), a plain English description, when it is tested, the date it took effect (since) and, if known, the first day it no longer applies (endsOn), the instrument that states it, the verbatim clause quote with its character offsets, and flags. Also lists those instruments (title, kind, effective and filed dates, SEC exhibit URL) and the provisions they state (cure periods, notices, approvals, how compliance is measured). Add knownAt to answer as the public record stood on an earlier day.",
      inputSchema: { agreementId, asOf, knownAt },
      annotations: ANNOTATIONS,
    },
    (args) =>
      reply(() => {
        const { agreement, rulebook } = agreementOf(store, args.agreementId);
        return getRulebook(agreement, rulebook, args.asOf, args.knownAt);
      }),
  );

  server.registerTool(
    "rule_history",
    {
      title: "History of one rule",
      description:
        "Every version of one rule (by key, as returned by get_rulebook or search_rules) under current knowledge, oldest first, with the instrument, effective period, terms and quote of each; plus superseded beliefs, meaning what the public record showed before a later filing changed it.",
      inputSchema: { agreementId, ruleKey: z.string().min(1).describe("Rule key, for example CONCENTRATION/ISSUER/MAX") },
      annotations: ANNOTATIONS,
    },
    (args) =>
      reply(() => {
        const { agreement, rulebook } = agreementOf(store, args.agreementId);
        return ruleHistoryOf(agreement, rulebook, args.ruleKey);
      }),
  );

  server.registerTool(
    "compare_dates",
    {
      title: "Compare two dates",
      description:
        "What changed in an agreement's rulebook between two dates: rules added, removed, and changed in terms (with before and after), plus the keys left unchanged. Rules are matched by key. Each rule carries its instrument and quote.",
      inputSchema: {
        agreementId,
        from: DateText.describe("The earlier date (YYYY-MM-DD)"),
        to: DateText.describe("The later date (YYYY-MM-DD)"),
        knownAt,
      },
      annotations: ANNOTATIONS,
    },
    (args) =>
      reply(() => {
        const { agreement, rulebook } = agreementOf(store, args.agreementId);
        return compareDates(agreement, rulebook, args.from, args.to, args.knownAt);
      }),
  );

  server.registerTool(
    "get_clause",
    {
      title: "Clause with context",
      description:
        "The exact text of a clause in a filed instrument with about 400 characters before and after it, plus the instrument's title, dates and SEC filing and exhibit URLs. Use the clause offsets (docId, start, end) that other tools return.",
      inputSchema: {
        docId: z.string().min(1).describe("Instrument id, for example SJ-06"),
        start: z.number().int().nonnegative().describe("Start character offset of the clause"),
        end: z.number().int().positive().describe("End character offset of the clause (exclusive)"),
      },
      annotations: ANNOTATIONS,
    },
    (args) =>
      reply(() => {
        const doc = store.document(args.docId);
        if (doc === undefined) throw new QueryError(`No instrument ${args.docId}. Instrument ids look like SJ-06; list_agreements gives each agreement's ids.`);
        return getClause(doc, args.start, args.end);
      }),
  );

  server.registerTool(
    "search_rules",
    {
      title: "Search rules",
      description:
        "Finds rules whose key, title, plain English description or clause quote contains every word of the query (case insensitive), across all agreements or one, under current knowledge. Returns up to 25 matches with agreement, key, effective period, instrument and quote.",
      inputSchema: {
        query: z.string().min(2).describe("Words to look for, for example 'treasury money market' or 'single issuer'"),
        agreementId: agreementId.optional(),
      },
      annotations: ANNOTATIONS,
    },
    (args) =>
      reply(() => {
        const rulebooks = args.agreementId === undefined ? store.index.agreements.map((a) => store.rulebook(a.id)) : [agreementOf(store, args.agreementId).rulebook];
        return searchRules(rulebooks, args.query);
      }),
  );

  server.registerTool(
    "check_portfolio",
    {
      title: "Check a portfolio",
      description:
        "Tests a portfolio snapshot against every rule in force on asOf with the core evaluation engine. Uses the synthetic snapshot dated snapshotDate (default asOf; see list_agreements for dates), or a portfolio you supply. Returns for each rule its status (PASS, FAIL, APPROVAL_REQUIRED, NOT_EVALUABLE with the reason, or OUT_OF_SCOPE when it governs another account), the measured value, limit, headroom, the holdings behind the result, the engine's assumptions, and for failures the cure, notice and approval provisions of the rule's instrument with any computed deadline.",
      inputSchema: {
        agreementId,
        asOf,
        knownAt,
        snapshotDate: DateText.optional().describe("Date of the synthetic snapshot to test. Defaults to asOf when no portfolio is given."),
        portfolio: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "A snapshot to test instead of a synthetic one: { agreementId, asOf, baseCurrency, baseCountry, holdings, cashCents, externals }, money as integer cents in strings. Validated with parsePortfolio from @ima/core.",
          ),
        account: z.string().optional().describe("For a supplied portfolio, the named account it covers (from list_agreements). Omit when it covers the whole mandate."),
      },
      annotations: ANNOTATIONS,
    },
    (args) =>
      reply(() => {
        const { agreement, rulebook } = agreementOf(store, args.agreementId);
        const { portfolio, source } = portfolioFor(store, agreement, args);
        return checkPortfolio(agreement, rulebook, args.asOf, args.knownAt, portfolio, source);
      }),
  );

  return server;
}
