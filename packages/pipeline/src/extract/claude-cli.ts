// Claude through the Claude Code CLI (`claude -p`), how the recorded runs were made.
//
// Each call runs with no tools, no MCP servers, no session persistence and safe mode, from an empty
// temporary folder, so the model sees only the system prompt and the document. --json-schema makes
// the CLI return a schema conforming object in `structured_output`, with cost and token usage.
//
// Every answer is cached on disk under data/llm-cache, keyed by the hash of model, system prompt,
// user prompt and schema. The cache is committed, so every number in the evals can be recomputed
// without calling a model, and a prompt change re-runs exactly the calls it affects.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface CallRequest {
  model: string;
  system: string;
  prompt: string;
  jsonSchema: string;
  label: string; // for logs only
  sample?: number; // 1 by default; a repeat sample of the same prompt gets its own cache entry
}

export interface CallResult {
  cacheKey: string;
  cached: boolean;
  model: string;
  output: unknown; // structured_output, untrusted until validated
  costUsd: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
}

interface CacheEntry {
  cacheKey: string;
  model: string;
  label: string;
  systemSha256: string;
  promptSha256: string;
  schemaSha256: string;
  createdAt: string;
  output: unknown;
  costUsd: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
}

const sha = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

export function cacheKeyOf(request: CallRequest): string {
  const parts = [request.model, sha(request.system), sha(request.prompt), sha(request.jsonSchema)];
  // Sample 1 keeps the original key so existing cache entries stay valid; repeat samples get their own.
  if ((request.sample ?? 1) > 1) parts.push(`sample ${String(request.sample)}`);
  return sha(parts.join("\n"));
}

export class ClaudeCli {
  constructor(
    private readonly cacheDir: string,
    private readonly executable = "claude",
    private readonly timeoutMs = 600_000,
  ) {}

  async call(request: CallRequest): Promise<CallResult> {
    const cacheKey = cacheKeyOf(request);
    const dir = join(this.cacheDir, request.model);
    const file = join(dir, `${cacheKey}.json`);
    if (existsSync(file)) {
      const entry = JSON.parse(readFileSync(file, "utf8")) as CacheEntry;
      return { cacheKey, cached: true, model: entry.model, output: entry.output, costUsd: entry.costUsd, durationMs: entry.durationMs, inputTokens: entry.inputTokens, outputTokens: entry.outputTokens };
    }
    const payload = await this.run(request);
    mkdirSync(dir, { recursive: true });
    const entry: CacheEntry = {
      cacheKey,
      model: request.model,
      label: request.label,
      systemSha256: sha(request.system),
      promptSha256: sha(request.prompt),
      schemaSha256: sha(request.jsonSchema),
      createdAt: new Date().toISOString(),
      ...payload,
    };
    writeFileSync(file, `${JSON.stringify(entry, null, 1)}\n`, "utf8");
    return { cacheKey, cached: false, ...payload, model: request.model };
  }

  private run(request: CallRequest): Promise<Omit<CacheEntry, "cacheKey" | "model" | "label" | "systemSha256" | "promptSha256" | "schemaSha256" | "createdAt">> {
    const tmp = mkdtempSync(join(tmpdir(), "ima-cli-"));
    const systemFile = join(tmp, "system.txt");
    writeFileSync(systemFile, request.system, "utf8");
    const args = [
      "-p", "--model", request.model, "--output-format", "json", "--json-schema", request.jsonSchema,
      "--max-turns", "4", "--tools", "", "--system-prompt-file", systemFile, "--safe-mode",
      "--strict-mcp-config", "--no-session-persistence",
    ];
    return new Promise((resolve, reject) => {
      const child = spawn(this.executable, args, { cwd: tmp, stdio: ["pipe", "pipe", "pipe"], shell: false });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      const timer = setTimeout(() => child.kill(), this.timeoutMs);
      child.stdout.on("data", (b: Buffer) => out.push(b));
      child.stderr.on("data", (b: Buffer) => err.push(b));
      child.on("error", (e) => {
        clearTimeout(timer);
        rmSync(tmp, { recursive: true, force: true });
        reject(new Error(`${request.label}: cannot start claude CLI: ${e.message}`));
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        rmSync(tmp, { recursive: true, force: true });
        const stdout = Buffer.concat(out).toString("utf8");
        const stderr = Buffer.concat(err).toString("utf8").trim();
        const payload = lastJsonObject(stdout);
        if (payload === null) {
          reject(new Error(`${request.label}: claude CLI exited ${String(code)} without a JSON result: ${stderr.slice(0, 300)}`));
          return;
        }
        if (payload.is_error === true || payload.structured_output === undefined) {
          reject(new Error(`${request.label}: claude CLI error: ${String(payload.result ?? stderr).slice(0, 300)}`));
          return;
        }
        const usage = (payload.usage ?? {}) as Record<string, number | undefined>;
        resolve({
          output: payload.structured_output,
          costUsd: Number(payload.total_cost_usd ?? 0),
          durationMs: Number(payload.duration_ms ?? 0),
          inputTokens: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
          outputTokens: usage.output_tokens ?? 0,
        });
      });
      child.stdin.end(request.prompt, "utf8");
    });
  }
}

function lastJsonObject(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split(/\r?\n/).filter((l) => l.trim().length > 0).reverse();
  for (const line of lines) {
    try {
      const value: unknown = JSON.parse(line);
      if (value !== null && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      continue;
    }
  }
  return null;
}

/** Run tasks with at most `limit` in flight, preserving input order in the results. */
export async function pool<T, R>(items: readonly T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      const item = items[index] as T;
      try {
        results[index] = { status: "fulfilled", value: await task(item, index) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
