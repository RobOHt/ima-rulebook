// The exported data the server reads, validated once at the boundary.
//
// Every file under the data directory is written by packages/pipeline/src/export: run.ts writes
// index.json, rulebook/<agreementId>.json and docs/<docId>.json, and holdings.ts writes the synthetic
// holdings/<agreementId>.json. Each file is parsed with Zod the first time it is needed, so a malformed
// or stale file fails with the path that is wrong instead of producing an answer from a guess. Rule
// versions and provisions are checked with the schemas @ima/core exports, the same definitions the
// pipeline wrote them with.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { DocumentKind, GuidelineEffect, IsoDate, Provision, RuleVersion, parsePortfolio, type PortfolioSnapshot } from "@ima/core";

/** One filed instrument (an agreement, amendment, restatement or side letter) as the export describes it. */
export const Instrument = z.object({
  docId: z.string(),
  agreementId: z.string(),
  title: z.string(),
  kind: DocumentKind,
  effectiveFrom: IsoDate.nullable(), // null when the instrument states no effective date
  effectiveTo: IsoDate.nullable(),
  filedOn: IsoDate,
  effect: GuidelineEffect,
  secFilingUrl: z.string().url(),
  secExhibitUrl: z.string().url(),
});
export type Instrument = z.infer<typeof Instrument>;

export const AgreementEntry = z.object({
  id: z.string(),
  title: z.string(),
  documents: z.array(z.string()),
  // The agreement's account list (the OMS account master in production). A rule scoped to one of these
  // governs only that account.
  accounts: z.array(z.object({ scope: z.string(), aliases: z.array(z.string()) })),
  firstEffective: IsoDate.nullable(),
  lastEffective: IsoDate.nullable(),
  versionCount: z.number().int().nonnegative(),
});
export type AgreementEntry = z.infer<typeof AgreementEntry>;

export const IndexFile = z.object({
  finalRun: z.string(),
  agreements: z.array(AgreementEntry),
  documents: z.array(Instrument),
});
export type IndexFile = z.infer<typeof IndexFile>;

export const RulebookFile = z.object({
  agreement: z.object({ id: z.string(), title: z.string() }),
  documents: z.array(Instrument),
  versions: z.array(RuleVersion),
  provisions: z.record(z.string(), z.array(Provision)),
});
export type RulebookFile = z.infer<typeof RulebookFile>;

export const DocFile = Instrument.extend({ text: z.string() });
export type DocFile = z.infer<typeof DocFile>;

/** What a synthetic snapshot is meant to show, and which account it covers (null: the whole mandate). */
export const Scenario = z.strictObject({
  asOf: IsoDate,
  account: z.string().nullable(),
  title: z.string().min(1),
  story: z.string().min(1),
});
export type Scenario = z.infer<typeof Scenario>;

const HoldingsFileShape = z.object({
  agreementId: z.string(),
  synthetic: z.literal(true),
  note: z.string(),
  snapshots: z.array(z.unknown()), // each one is checked by parsePortfolio below
  scenarios: z.array(Scenario),
});

export interface SyntheticSnapshot {
  readonly scenario: Scenario;
  readonly portfolio: PortfolioSnapshot;
}

export interface Holdings {
  readonly agreementId: string;
  readonly note: string;
  readonly snapshots: readonly SyntheticSnapshot[];
}

/** A file under the data directory that is missing or does not have the shape the export writes. */
export class DataFileError extends Error {
  override name = "DataFileError";
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new DataFileError(`cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseFile<T>(schema: z.ZodType<T>, path: string): T {
  const result = schema.safeParse(readJson(path));
  if (result.success) return result.data;
  const issues = result.error.issues.slice(0, 5).map((i) => `${i.path.map(String).join(".") || "file"}: ${i.message}`);
  throw new DataFileError(`${path} does not match the export schema: ${issues.join("; ")}`);
}

/** Pairs each snapshot with its scenario; every snapshot must pass parsePortfolio. */
function parseHoldings(path: string): Holdings {
  const file = parseFile(HoldingsFileShape, path);
  if (file.snapshots.length !== file.scenarios.length) {
    throw new DataFileError(`${path}: ${file.snapshots.length} snapshots but ${file.scenarios.length} scenarios`);
  }
  const snapshots = file.snapshots.map((raw, i): SyntheticSnapshot => {
    const parsed = parsePortfolio(raw);
    if (!parsed.ok) throw new DataFileError(`${path}: snapshot ${i} is not a valid portfolio: ${parsed.issues.slice(0, 5).join("; ")}`);
    const scenario = file.scenarios[i] as Scenario;
    if (parsed.portfolio.asOf !== scenario.asOf) throw new DataFileError(`${path}: snapshot ${i} is as of ${parsed.portfolio.asOf}, its scenario ${scenario.asOf}`);
    if (parsed.portfolio.agreementId !== file.agreementId) throw new DataFileError(`${path}: snapshot ${i} belongs to ${parsed.portfolio.agreementId}`);
    return { scenario, portfolio: parsed.portfolio };
  });
  return { agreementId: file.agreementId, note: file.note, snapshots };
}

export interface Store {
  readonly dataDir: string;
  readonly index: IndexFile;
  agreement(agreementId: string): AgreementEntry | undefined;
  /** The agreement's rule versions and provisions; the id must be one from the index. */
  rulebook(agreementId: string): RulebookFile;
  /** A document's text and metadata, or undefined when the index has no such document. */
  document(docId: string): DocFile | undefined;
  /** The synthetic snapshots for an agreement, or null when none were generated for it. */
  holdings(agreementId: string): Holdings | null;
}

/** Opens a data directory. index.json is read and checked now; everything else on first use. */
export function openStore(dataDir: string): Store {
  const index = parseFile(IndexFile, join(dataDir, "index.json"));
  const agreements = new Map(index.agreements.map((a) => [a.id, a]));
  const documents = new Set(index.documents.map((d) => d.docId));
  const rulebooks = new Map<string, RulebookFile>();
  const docs = new Map<string, DocFile>();
  const holdings = new Map<string, Holdings | null>();
  return {
    dataDir,
    index,
    agreement: (agreementId) => agreements.get(agreementId),
    rulebook(agreementId) {
      if (!agreements.has(agreementId)) throw new DataFileError(`no agreement ${agreementId} in ${join(dataDir, "index.json")}`);
      let rulebook = rulebooks.get(agreementId);
      if (rulebook === undefined) {
        rulebook = parseFile(RulebookFile, join(dataDir, "rulebook", `${agreementId}.json`));
        rulebooks.set(agreementId, rulebook);
      }
      return rulebook;
    },
    document(docId) {
      if (!documents.has(docId)) return undefined;
      let doc = docs.get(docId);
      if (doc === undefined) {
        doc = parseFile(DocFile, join(dataDir, "docs", `${docId}.json`));
        docs.set(docId, doc);
      }
      return doc;
    },
    holdings(agreementId) {
      if (!holdings.has(agreementId)) {
        const path = join(dataDir, "holdings", `${agreementId}.json`);
        holdings.set(agreementId, agreements.has(agreementId) && existsSync(path) ? parseHoldings(path) : null);
      }
      return holdings.get(agreementId) ?? null;
    },
  };
}
