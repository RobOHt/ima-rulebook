// Export: everything the web app and the MCP server read, as static JSON.
//
// Usage: npx tsx packages/pipeline/src/export/run.ts [--run claude-sonnet-5-5.v4] [--out apps/web/public/data]
//
// index.json                 agreements, documents, the final run and the eval headline per run
// rulebook/<agreement>.json  bitemporal rule versions with their spans, and each document's provisions
// docs/<docId>.json          normalized text, extracted rules (scopes resolved), answer key rules, spans
// evals.json                 every scored run, the final run's per document matches, the key audit summary
// Holdings are written by export/holdings.ts.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { compile, fold, ground, type CompileDocument, type Span, type StatedRule } from "@ima/core";
import { canonicalizeScopes } from "../build/accounts.ts";
import { loadAgreements } from "../build/agreements.ts";
import { applyReviews, loadReviews, type AppliedReview, type DocumentFacts } from "../build/reviews.ts";
import type { ExtractionRecord } from "../extract/run.ts";
import type { IngestedDocument } from "../ingest/run.ts";
import type { ValidatedDocument } from "../validate/validate.ts";
import { GoldFile, type GoldDocument } from "../evals/gold-schema.ts";
import { SPLIT } from "../evals/split.ts";

const ROOT = join(import.meta.dirname, "../../../..");

function write(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value), "utf8");
}

function main(): void {
  const { values } = parseArgs({ options: { run: { type: "string", default: "claude-sonnet-5-5.v4" }, out: { type: "string", default: "apps/web/public/data" } } });
  const run = values.run;
  const out = join(ROOT, values.out);
  for (const dir of ["", "rulebook", "docs"]) mkdirSync(join(out, dir), { recursive: true });

  const ingested = JSON.parse(readFileSync(join(ROOT, "data/documents.json"), "utf8")) as IngestedDocument[];
  const agreements = loadAgreements();
  const agreementOf = new Map(agreements.flatMap((a) => a.documents.map((id) => [id, a.id] as const)));
  const goldDocs = new Map<string, GoldDocument>();
  for (const file of readdirSync(join(ROOT, "evals/gold")).filter((f) => f.endsWith(".json"))) {
    for (const d of GoldFile.parse(JSON.parse(readFileSync(join(ROOT, "evals/gold", file), "utf8"))).documents) goldDocs.set(d.docId, d);
  }

  // Extracted rules with resolved scopes, then reviewer corrections (corpus/reviews.json), per document.
  const reviews = loadReviews();
  const validated = new Map<string, ValidatedDocument>();
  const records = new Map<string, ExtractionRecord>();
  const published = new Map<string, { facts: DocumentFacts; extracted: DocumentFacts; reviews: AppliedReview[] }>();
  for (const d of ingested) {
    const agreement = agreements.find((a) => a.id === agreementOf.get(d.docId));
    if (agreement === undefined) throw new Error(`${d.docId} has no agreement`);
    const raw = JSON.parse(readFileSync(join(ROOT, "data/validated", run, `${d.docId}.json`), "utf8")) as ValidatedDocument;
    const extracted: DocumentFacts = { guidelineEffect: raw.guidelineEffect, effectiveFrom: raw.effectiveFrom, effectiveTo: raw.effectiveTo };
    const text = readFileSync(join(ROOT, d.textPath), "utf8");
    const reviewed = applyReviews(d.docId, text, extracted, canonicalizeScopes(agreement, raw.rules), reviews);
    validated.set(d.docId, { ...raw, rules: reviewed.rules });
    published.set(d.docId, { facts: reviewed.facts, extracted, reviews: reviewed.applied });
    records.set(d.docId, JSON.parse(readFileSync(join(ROOT, "data/extractions", run, `${d.docId}.json`), "utf8")) as ExtractionRecord);
  }
  const unknown = reviews.filter((r) => !ingested.some((d) => d.docId === r.docId));
  if (unknown.length > 0) throw new Error(`reviews for unknown documents: ${unknown.map((r) => r.id).join(", ")}`);

  const compileDocs: CompileDocument[] = ingested.map((d) => {
    const facts = (published.get(d.docId) as { facts: DocumentFacts }).facts;
    return { id: d.docId, agreementId: agreementOf.get(d.docId) as string, effectiveFrom: facts.effectiveFrom, effectiveTo: facts.effectiveTo, filedOn: d.filedOn, effect: facts.guidelineEffect };
  });
  const stated: StatedRule[] = [...validated.values()].flatMap((v) => v.rules);
  const { versions, skipped } = compile(compileDocs, stated);

  const documentMeta = (d: IngestedDocument) => {
    const v = validated.get(d.docId) as ValidatedDocument;
    const r = records.get(d.docId) as ExtractionRecord;
    const p = published.get(d.docId) as { facts: DocumentFacts; extracted: DocumentFacts; reviews: AppliedReview[] };
    return {
      docId: d.docId,
      agreementId: agreementOf.get(d.docId) as string,
      title: d.title,
      kind: v.kind,
      effectiveFrom: p.facts.effectiveFrom,
      effectiveTo: p.facts.effectiveTo,
      datedAsOf: v.datedAsOf,
      filedOn: d.filedOn,
      effect: p.facts.guidelineEffect,
      extracted: p.extracted,
      reviews: p.reviews,
      priorInstruments: v.priorInstruments,
      secFilingUrl: d.secFilingUrl,
      secExhibitUrl: d.secExhibitUrl,
      sha256: d.sha256,
      textSha256: d.textSha256,
      textChars: d.textChars,
      ruleCount: v.rules.length,
      goldEffectiveFrom: goldDocs.get(d.docId)?.effectiveFrom ?? null,
      goldEffect: goldDocs.get(d.docId)?.guidelineEffect ?? null,
      costUsd: r.costUsd,
      durationMs: r.durationMs,
    };
  };

  // index.json
  const results = readdirSync(join(ROOT, "evals/results")).filter((f) => f.endsWith(".json")).map((f) => {
    const r = JSON.parse(readFileSync(join(ROOT, "evals/results", f), "utf8")) as Record<string, unknown>;
    const { perDocument: _p, probes: _q, ...headline } = r;
    return { run: f.replace(/\.json$/, ""), ...headline };
  });
  write(join(out, "index.json"), {
    generatedAt: new Date().toISOString(),
    finalRun: run,
    agreements: agreements.map((a) => {
      const docs = ingested.filter((d) => agreementOf.get(d.docId) === a.id).map(documentMeta);
      const dates = docs.map((d) => d.effectiveFrom).filter((x): x is string => x !== null).sort();
      return { ...a, split: SPLIT[a.id] ?? null, firstEffective: dates[0] ?? null, lastEffective: dates.at(-1) ?? null, versionCount: versions.filter((v) => v.agreementId === a.id).length };
    }),
    documents: ingested.map(documentMeta),
    skipped,
    runs: results,
  });

  // rulebook/<agreement>.json
  for (const a of agreements) {
    const docs = ingested.filter((d) => agreementOf.get(d.docId) === a.id);
    write(join(out, "rulebook", `${a.id}.json`), {
      agreement: a,
      documents: docs.map(documentMeta),
      versions: versions.filter((v) => v.agreementId === a.id),
      provisions: Object.fromEntries(docs.map((d) => [d.docId, (validated.get(d.docId) as ValidatedDocument).provisions])),
    });
  }

  // docs/<docId>.json
  for (const d of ingested) {
    const text = readFileSync(join(ROOT, d.textPath), "utf8");
    const folded = fold(text);
    const v = validated.get(d.docId) as ValidatedDocument;
    const gold = goldDocs.get(d.docId);
    const goldRules = (gold?.rules ?? []).map((g) => {
      const hit = ground(text, g.quote, 0, folded);
      const span: Span | null = hit === null ? null : { docId: d.docId, start: hit.start, end: hit.end, exact: text.slice(hit.start, hit.end) };
      return { key: g.key, title: g.title, accountScope: g.accountScope, spec: g.spec, timing: g.timing, importance: g.importance, notes: g.notes, span };
    });
    write(join(out, "docs", `${d.docId}.json`), {
      ...documentMeta(d),
      text,
      effectSpan: v.effectSpan,
      rules: v.rules,
      provisions: v.provisions,
      disqualified: v.disqualified.map(({ candidate: _c, ...rest }) => rest),
      flags: v.flags,
      gold: gold === undefined ? null : { effectiveFrom: gold.effectiveFrom, effectiveTo: gold.effectiveTo, guidelineEffect: gold.guidelineEffect, notes: gold.notes, rules: goldRules },
    });
  }

  // evals.json: every run's headline, and the final run's per document detail for the dot view.
  const finalResult = join(ROOT, "evals/results", `${run}.json`);
  const final = existsSync(finalResult) ? (JSON.parse(readFileSync(finalResult, "utf8")) as { perDocument: unknown[]; probes: unknown[] }) : { perDocument: [], probes: [] };
  const audit = existsSync(join(ROOT, "evals/key-audit.md")) ? readFileSync(join(ROOT, "evals/key-audit.md"), "utf8") : "";
  write(join(out, "evals.json"), { finalRun: run, runs: results, perDocument: final.perDocument, probes: final.probes, keyAuditMarkdown: audit });

  const size = (p: string): number => readdirSync(p).reduce((s, f) => s + readFileSync(join(p, f)).length, 0);
  console.log(`exported ${agreements.length} agreements, ${ingested.length} documents, ${versions.length} rule versions, ${results.length} runs to ${values.out} (rulebook ${(size(join(out, "rulebook")) / 1e6).toFixed(2)} MB, docs ${(size(join(out, "docs")) / 1e6).toFixed(2)} MB)`);
}

main();
