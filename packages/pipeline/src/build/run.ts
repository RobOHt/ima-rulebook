// Build: validated extractions of one model compiled into a bitemporal rulebook.
//
// Usage: npx tsx packages/pipeline/src/build/run.ts --run claude-sonnet-5-5.v2
// Writes data/build/<run>/rulebook.json. Account scopes resolve against corpus/agreements.json first.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { compile, rulebookAsOf, type CompileDocument, type StatedRule } from "@ima/core";
import type { IngestedDocument } from "../ingest/run.ts";
import type { ValidatedDocument } from "../validate/validate.ts";
import { canonicalizeScopes } from "./accounts.ts";
import { loadAgreements } from "./agreements.ts";

const ROOT = join(import.meta.dirname, "../../../..");

function main(): void {
  const { values } = parseArgs({ options: { run: { type: "string", default: "claude-sonnet-5-5.v2" } } });
  const model = values.run; // a run id: <model>.<prompt version>
  const ingested = JSON.parse(readFileSync(join(ROOT, "data/documents.json"), "utf8")) as IngestedDocument[];

  const validated = ingested.map((d) => JSON.parse(readFileSync(join(ROOT, "data/validated", model, `${d.docId}.json`), "utf8")) as ValidatedDocument);
  const byId = new Map(validated.map((v) => [v.docId, v]));

  const agreements = loadAgreements();
  const agreementOf = new Map(agreements.flatMap((a) => a.documents.map((id) => [id, a.id] as const)));
  const documents: CompileDocument[] = ingested.map((d) => {
    const v = byId.get(d.docId);
    const agreementId = agreementOf.get(d.docId);
    if (v === undefined) throw new Error(`missing validated document ${d.docId}`);
    if (agreementId === undefined) throw new Error(`${d.docId} is in no agreement in corpus/agreements.json`);
    return { id: d.docId, agreementId, effectiveFrom: v.effectiveFrom, effectiveTo: v.effectiveTo, filedOn: d.filedOn, effect: v.guidelineEffect };
  });
  const agreementById = new Map(agreements.map((a) => [a.id, a]));
  const rules: StatedRule[] = validated.flatMap((v) => {
    const agreement = agreementById.get(agreementOf.get(v.docId) ?? "");
    if (agreement === undefined) throw new Error(`${v.docId} has no agreement`);
    return canonicalizeScopes(agreement, v.rules);
  });
  const { versions, skipped } = compile(documents, rules);

  const outDir = join(ROOT, "data/build", model);
  mkdirSync(outDir, { recursive: true });
  const rulebook = {
    model,
    builtAt: new Date().toISOString(),
    agreements,
    documents: ingested.map((d) => {
      const v = byId.get(d.docId) as ValidatedDocument;
      return {
        ...d,
        kind: v.kind,
        effectiveFrom: v.effectiveFrom,
        effectiveTo: v.effectiveTo,
        datedAsOf: v.datedAsOf,
        effect: v.guidelineEffect,
        effectSpan: v.effectSpan,
        priorInstruments: v.priorInstruments,
        provisions: v.provisions,
        disqualified: v.disqualified.map(({ candidate: _candidate, ...rest }) => rest),
        flags: v.flags,
      };
    }),
    versions,
    skipped,
  };
  writeFileSync(join(outDir, "rulebook.json"), `${JSON.stringify(rulebook, null, 1)}\n`, "utf8");
  console.log(`${versions.length} rule versions across ${agreements.length} agreements; skipped ${skipped.length} documents without an effective date (${skipped.map((s) => s.docId).join(", ")})`);

  // A quick look at one agreement through time.
  for (const date of ["2014-01-01", "2015-01-01", "2017-01-01", "2020-06-30", "2021-06-30"]) {
    const book = rulebookAsOf(versions, "st-joe__fcm", date);
    console.log(`\nSt. Joe / Fairholme as of ${date}: ${book.length} rules`);
    for (const v of book) {
      const limit = "limit" in v.spec ? `${v.spec.limit.cmp} ${v.spec.limit.value} ${v.spec.limit.unit}` : v.spec.kind;
      console.log(`  ${v.key.padEnd(58)} ${limit.padEnd(22)} from ${v.validFrom} (${v.docId})`);
    }
  }
}

main();
