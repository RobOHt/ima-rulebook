// Deterministic checks of an answer key file.
//
// Usage: npx tsx packages/pipeline/src/evals/check-gold.ts evals/gold/st-joe__fairholme.json
// Exits non zero and lists every problem: schema errors, quotes not found verbatim in the source
// text, numbers missing from their quotes, keys that differ from ruleKey(), duplicate keys within a
// document, documents missing from the file, and dates that are not real calendar dates.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fold, ground, ruleKey } from "@ima/core";
import type { IngestedDocument } from "../ingest/run.ts";
import { mentionsNumber } from "../validate/validate.ts";
import { GoldFile } from "./gold-schema.ts";

const ROOT = join(import.meta.dirname, "../../../..");

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function checkGold(path: string): string[] {
  const problems: string[] = [];
  const parsed = GoldFile.safeParse(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.success) return parsed.error.issues.map((i) => `schema: ${i.path.join(".")}: ${i.message}`);
  const gold = parsed.data;
  const ingested = JSON.parse(readFileSync(join(ROOT, "data/documents.json"), "utf8")) as IngestedDocument[];
  const expected = ingested.filter((d) => d.relationshipId === gold.relationship).map((d) => d.docId);
  if (expected.length === 0) problems.push(`unknown relationship ${gold.relationship}`);
  for (const id of expected) if (!gold.documents.some((d) => d.docId === id)) problems.push(`${id}: document missing from the key`);

  for (const doc of gold.documents) {
    const meta = ingested.find((d) => d.docId === doc.docId);
    if (meta === undefined) {
      problems.push(`${doc.docId}: not in data/documents.json`);
      continue;
    }
    const text = readFileSync(join(ROOT, meta.textPath), "utf8");
    const folded = fold(text);
    const where = doc.docId;
    for (const field of ["effectiveFrom", "effectiveTo"] as const) {
      const value = doc[field];
      if (value !== null && !isRealDate(value)) problems.push(`${where}: ${field} ${value} is not a real YYYY-MM-DD date`);
    }
    if (doc.effectiveQuote !== null && ground(text, doc.effectiveQuote, 0, folded) === null) problems.push(`${where}: effectiveQuote not found verbatim: "${doc.effectiveQuote.slice(0, 80)}"`);

    const keys = new Set<string>();
    for (const rule of doc.rules) {
      const at = `${where} ${rule.key}`;
      const recomputed = ruleKey(rule.spec, rule.accountScope, rule.title);
      const base = rule.key.replace(/#\d+$/, "");
      if (base !== recomputed) problems.push(`${at}: key should be ${recomputed}`);
      if (keys.has(rule.key)) problems.push(`${at}: duplicate key in one document (suffix #2, #3 for genuinely different rules)`);
      keys.add(rule.key);
      if (ground(text, rule.quote, 0, folded) === null) problems.push(`${at}: quote not found verbatim: "${rule.quote.slice(0, 80)}"`);
      if (rule.thresholdQuote !== null && ground(text, rule.thresholdQuote, 0, folded) === null) problems.push(`${at}: thresholdQuote not found verbatim: "${rule.thresholdQuote}"`);
      if ("limit" in rule.spec) {
        const evidence = `${rule.thresholdQuote ?? ""} ${rule.quote}`;
        if (!mentionsNumber(evidence, rule.spec.limit.value)) problems.push(`${at}: limit ${rule.spec.limit.value} does not appear in thresholdQuote or quote`);
      }
    }
  }
  return problems;
}

function main(): void {
  const paths = process.argv.slice(2);
  if (paths.length === 0) throw new Error("usage: check-gold.ts <gold file>...");
  let failed = false;
  for (const path of paths) {
    const problems = checkGold(path);
    if (problems.length === 0) console.log(`${path}: OK`);
    else {
      failed = true;
      console.log(`${path}: ${problems.length} problem(s)`);
      for (const p of problems) console.log(`  - ${p}`);
    }
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] !== undefined && process.argv[1].endsWith("check-gold.ts")) main();
