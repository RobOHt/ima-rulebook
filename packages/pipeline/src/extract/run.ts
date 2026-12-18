// Extraction runner.
//
// Usage: npx tsx packages/pipeline/src/extract/run.ts --model claude-sonnet-5-5 [--docs SJ-01,SJ-02] [--concurrency 4]
// Writes data/extractions/<model>/<docId>.json with the raw model output and the run's cost,
// latency and excerpt ranges. Validation and compilation read these files.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ClaudeCli, pool } from "./claude-cli.ts";
import { extractionJsonSchema } from "./llm-schema.ts";
import { locate } from "./locate.ts";
import { PROMPTS, userPrompt, type PromptVersion } from "./prompt.ts";
import type { IngestedDocument } from "../ingest/run.ts";

const ROOT = join(import.meta.dirname, "../../../..");

export interface ExtractionRecord {
  docId: string;
  model: string;
  promptVersion: string;
  cacheKey: string;
  cached: boolean;
  costUsd: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  excerptChars: number;
  whole: boolean;
  ranges: ReadonlyArray<readonly [number, number]>;
  output: unknown;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      model: { type: "string", default: "claude-sonnet-5-5" },
      docs: { type: "string" },
      concurrency: { type: "string", default: "4" },
      prompt: { type: "string", default: "v4" },
      sample: { type: "string", default: "1" },
    },
  });
  const model = values.model;
  const promptVersion = values.prompt as PromptVersion;
  const system = PROMPTS[promptVersion];
  if (system === undefined) throw new Error(`unknown prompt version ${values.prompt}`);
  const sample = Number(values.sample);
  if (!Number.isInteger(sample) || sample < 1) throw new Error(`bad --sample ${values.sample}`);
  const runId = `${model}.${promptVersion}${sample > 1 ? `.s${sample}` : ""}`;
  const documents = JSON.parse(readFileSync(join(ROOT, "data/documents.json"), "utf8")) as IngestedDocument[];
  const wanted = values.docs === undefined ? null : new Set(values.docs.split(",").map((s) => s.trim()));
  const selected = documents.filter((d) => wanted === null || wanted.has(d.docId));
  const cli = new ClaudeCli(join(ROOT, "data/llm-cache"));
  const schema = extractionJsonSchema();
  const outDir = join(ROOT, "data/extractions", runId);
  mkdirSync(outDir, { recursive: true });

  const started = Date.now();
  const results = await pool(selected, Number(values.concurrency), async (doc) => {
    const text = readFileSync(join(ROOT, doc.textPath), "utf8");
    const excerpt = locate(text);
    const prompt = userPrompt({ docId: doc.docId, title: doc.title, filedOn: doc.filedOn, manager: doc.manager, client: doc.client, excerpt: excerpt.text, whole: excerpt.whole });
    const result = await cli.call({ model, system, prompt, jsonSchema: schema, label: `${doc.docId}/${runId}`, sample });
    const record: ExtractionRecord = {
      docId: doc.docId,
      model,
      promptVersion,
      cacheKey: result.cacheKey,
      cached: result.cached,
      costUsd: result.costUsd,
      durationMs: result.durationMs,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      excerptChars: excerpt.text.length,
      whole: excerpt.whole,
      ranges: excerpt.ranges,
      output: result.output,
    };
    writeFileSync(join(outDir, `${doc.docId}.json`), `${JSON.stringify(record, null, 1)}\n`, "utf8");
    const rules = Array.isArray((result.output as { rules?: unknown[] }).rules) ? (result.output as { rules: unknown[] }).rules.length : -1;
    console.log(`${doc.docId.padEnd(6)} ${result.cached ? "cached" : "called"} ${(result.durationMs / 1000).toFixed(1).padStart(6)}s $${result.costUsd.toFixed(4)} rules=${rules} excerpt=${excerpt.text.length}${excerpt.whole ? " (whole)" : ""}`);
    return record;
  });

  const failed = results.filter((r) => r.status === "rejected");
  for (const f of failed) console.error(String((f as PromiseRejectedResult).reason));
  const ok = results.filter((r): r is PromiseFulfilledResult<ExtractionRecord> => r.status === "fulfilled").map((r) => r.value);
  const cost = ok.reduce((s, r) => s + r.costUsd, 0);
  console.log(`done: ${ok.length} ok, ${failed.length} failed, $${cost.toFixed(4)} recorded cost, ${((Date.now() - started) / 1000).toFixed(0)}s wall`);
  if (failed.length > 0) process.exitCode = 1;
}

await main();
