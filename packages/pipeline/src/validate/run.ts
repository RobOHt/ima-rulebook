// Validate every extraction of one run.
//
// Usage: npx tsx packages/pipeline/src/validate/run.ts [--run claude-sonnet-5-5.v4]

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { IngestedDocument } from "../ingest/run.ts";
import type { ExtractionRecord } from "../extract/run.ts";
import { validateExtraction } from "./validate.ts";

const ROOT = join(import.meta.dirname, "../../../..");

function main(): void {
  const { values } = parseArgs({ options: { run: { type: "string", default: "claude-sonnet-5-5.v4" } } });
  const model = values.run; // a run id: <model>.<prompt version>
  const documents = JSON.parse(readFileSync(join(ROOT, "data/documents.json"), "utf8")) as IngestedDocument[];
  const byId = new Map(documents.map((d) => [d.docId, d]));
  const inDir = join(ROOT, "data/extractions", model);
  const outDir = join(ROOT, "data/validated", model);
  if (!existsSync(inDir)) throw new Error(`no extractions for ${model}`);
  mkdirSync(outDir, { recursive: true });

  let kept = 0;
  let dropped = 0;
  const reasons = new Map<string, number>();
  for (const file of readdirSync(inDir).filter((f) => f.endsWith(".json")).sort()) {
    const record = JSON.parse(readFileSync(join(inDir, file), "utf8")) as ExtractionRecord;
    const doc = byId.get(record.docId);
    if (doc === undefined) throw new Error(`unknown document ${record.docId}`);
    const text = readFileSync(join(ROOT, doc.textPath), "utf8");
    const validated = validateExtraction(record.docId, text, record.output);
    writeFileSync(join(outDir, file), `${JSON.stringify(validated, null, 1)}\n`, "utf8");
    kept += validated.rules.length;
    dropped += validated.disqualified.length;
    for (const d of validated.disqualified) reasons.set(d.reason, (reasons.get(d.reason) ?? 0) + 1);
    const notes = [...validated.flags, ...validated.disqualified.map((d) => `${d.reason}:${d.title}`)];
    console.log(`${record.docId.padEnd(6)} ${validated.kind.padEnd(20)} eff ${String(validated.effectiveFrom).padEnd(10)} ${validated.guidelineEffect.padEnd(19)} rules ${String(validated.rules.length).padStart(2)} provisions ${String(validated.provisions.length).padStart(2)}${notes.length > 0 ? `  ${notes.join(", ")}` : ""}`);
  }
  console.log(`kept ${kept} rules, disqualified ${dropped} (${[...reasons].map(([r, n]) => `${r} ${n}`).join(", ") || "none"})`);
}

main();
