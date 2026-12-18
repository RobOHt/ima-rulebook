// Locator recall without calling a model: for each budget, the share of answer key quotes in long
// documents that fall inside the excerpt the locator would send.
//
// Usage: npx tsx packages/pipeline/src/evals/locator-recall.ts 60000 90000 120000

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fold, ground } from "@ima/core";
import { loadAgreements } from "../build/agreements.ts";
import { locate } from "../extract/locate.ts";
import type { IngestedDocument } from "../ingest/run.ts";
import { GoldFile } from "./gold-schema.ts";
import { SPLIT } from "./split.ts";

const ROOT = join(import.meta.dirname, "../../../..");

const budgets = process.argv.slice(2).map(Number).filter((n) => n > 0);
const ingested = JSON.parse(readFileSync(join(ROOT, "data/documents.json"), "utf8")) as IngestedDocument[];
const agreementOf = new Map(loadAgreements().flatMap((a) => a.documents.map((id) => [id, a.id] as const)));
const gold = readdirSync(join(ROOT, "evals/gold")).filter((f) => f.endsWith(".json")).flatMap((f) => GoldFile.parse(JSON.parse(readFileSync(join(ROOT, "evals/gold", f), "utf8"))).documents);

for (const budget of budgets.length > 0 ? budgets : [60_000]) {
  const tally = { dev: [0, 0], holdout: [0, 0] } as Record<"dev" | "holdout", [number, number]>;
  let chars = 0;
  for (const doc of gold) {
    const info = ingested.find((d) => d.docId === doc.docId);
    if (info === undefined) continue;
    const text = readFileSync(join(ROOT, info.textPath), "utf8");
    const excerpt = locate(text, budget);
    chars += excerpt.text.length;
    if (excerpt.whole) continue;
    const folded = fold(text);
    const split = SPLIT[agreementOf.get(doc.docId) ?? ""] ?? "dev";
    for (const rule of doc.rules) {
      const hit = ground(text, rule.quote, 0, folded);
      if (hit === null) continue;
      tally[split][1]++;
      if (excerpt.ranges.some(([s, e]) => hit.start >= s && hit.end <= e)) tally[split][0]++;
    }
  }
  const pct = ([inside, total]: [number, number]) => (total === 0 ? "n/a" : `${((inside / total) * 100).toFixed(1)}% of ${total}`);
  console.log(`budget ${String(budget).padStart(7)}: dev ${pct(tally.dev)}, holdout ${pct(tally.holdout)}, ${chars.toLocaleString()} chars sent in total`);
}
