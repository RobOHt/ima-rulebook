// A recorded Claude Code session against this server, as JSON for the web app and Markdown for docs.
//
// Usage: npx tsx packages/mcp/src/transcript.ts --stream <session.jsonl> --question "<question>"
//          [--command "<how it was recorded>"] [--out apps/web/public/data/mcp-transcript.json] [--md docs/mcp-transcript.md]
//
// The input is the stream that `claude -p --output-format stream-json --verbose` prints, one JSON
// message per line. Lines are checked with Zod; message types this parser does not use (rate limit
// events, thinking blocks) are skipped. Each tool call is paired with its result by tool_use id, in
// the order the model made the calls, and the final answer is the session's result text verbatim.

import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";

const ToolUse = z.object({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.unknown() });
const ToolResult = z.object({
  type: z.literal("tool_result"),
  tool_use_id: z.string(),
  content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))]),
  is_error: z.boolean().optional(),
});
const Block = z.object({ type: z.string() });

const Message = z.discriminatedUnion("type", [
  z.object({ type: z.literal("system"), subtype: z.string(), model: z.string().optional() }),
  z.object({ type: z.literal("assistant"), message: z.object({ content: z.array(Block.passthrough()) }) }),
  z.object({ type: z.literal("user"), message: z.object({ content: z.union([z.string(), z.array(Block.passthrough())]) }) }),
  z.object({ type: z.literal("result"), subtype: z.string(), result: z.string().optional(), is_error: z.boolean().optional() }),
]);
const KNOWN_TYPES = new Set(["system", "assistant", "user", "result"]);

export interface TranscriptStep {
  readonly tool: string;
  readonly input: unknown;
  readonly isError: boolean;
  readonly resultExcerpt: string;
}

export interface Transcript {
  readonly question: string;
  readonly model: string;
  readonly steps: readonly TranscriptStep[];
  readonly answer: string;
  readonly recordedAt: string;
  readonly recordedWith: string;
}

export const EXCERPT_CHARS = 600;
const SERVER_PREFIX = "mcp__ima-rulebook__";

const excerpt = (text: string): string => (text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS)}…` : text);

/** The steps, model and answer of one session's stream; throws when the stream has no final answer. */
export function parseStream(lines: readonly string[]): { model: string; steps: TranscriptStep[]; answer: string } {
  let model: string | null = null;
  let answer: string | null = null;
  const calls: Array<z.infer<typeof ToolUse>> = [];
  const results = new Map<string, { text: string; isError: boolean }>();
  lines.forEach((line, index) => {
    const raw: unknown = JSON.parse(line);
    const type = typeof raw === "object" && raw !== null && "type" in raw ? (raw as { type: unknown }).type : undefined;
    if (typeof type !== "string" || !KNOWN_TYPES.has(type)) return;
    const parsed = Message.safeParse(raw);
    if (!parsed.success) throw new Error(`stream line ${index + 1}: ${parsed.error.issues[0]?.message ?? "unexpected shape"}`);
    const message = parsed.data;
    switch (message.type) {
      case "system":
        if (message.subtype === "init" && message.model !== undefined) model = message.model;
        break;
      case "assistant":
        for (const block of message.message.content) {
          const use = ToolUse.safeParse(block);
          if (use.success) calls.push(use.data);
        }
        break;
      case "user":
        if (typeof message.message.content === "string") break;
        for (const block of message.message.content) {
          const result = ToolResult.safeParse(block);
          if (!result.success) continue;
          const content = result.data.content;
          const text = typeof content === "string" ? content : content.map((c) => c.text ?? "").join("");
          results.set(result.data.tool_use_id, { text, isError: result.data.is_error === true });
        }
        break;
      case "result":
        if (message.subtype !== "success" || message.result === undefined) throw new Error(`the session ended with ${message.subtype}`);
        answer = message.result;
        break;
      default: {
        const unreachable: never = message;
        throw new Error(`unknown message ${JSON.stringify(unreachable)}`);
      }
    }
  });
  if (model === null) throw new Error("the stream has no init message naming the model");
  if (answer === null) throw new Error("the stream has no final result");
  const steps = calls.map((call): TranscriptStep => {
    const result = results.get(call.id);
    if (result === undefined) throw new Error(`no result for tool call ${call.id} (${call.name})`);
    return { tool: call.name.startsWith(SERVER_PREFIX) ? call.name.slice(SERVER_PREFIX.length) : call.name, input: call.input, isError: result.isError, resultExcerpt: excerpt(result.text) };
  });
  return { model, steps, answer };
}

export function toMarkdown(t: Transcript): string {
  const steps = t.steps.map((s, i) =>
    [
      `### ${i + 1}. \`${s.tool}\`${s.isError ? " (tool error)" : ""}`,
      "",
      "Input:",
      "",
      "```json",
      JSON.stringify(s.input, null, 2),
      "```",
      "",
      `Result (first ${EXCERPT_CHARS} characters):`,
      "",
      "```",
      s.resultExcerpt,
      "```",
    ].join("\n"),
  );
  return [
    "# Recorded MCP session",
    "",
    `A real Claude Code session against the IMA Rulebook MCP server, recorded ${t.recordedAt} with ${t.model}.`,
    "",
    `Recorded with: \`${t.recordedWith}\``,
    "",
    "## Question",
    "",
    `> ${t.question}`,
    "",
    "## Tool calls",
    "",
    steps.join("\n\n"),
    "",
    "## Answer",
    "",
    t.answer,
    "",
  ].join("\n");
}

const ROOT = join(import.meta.dirname, "../../..");

function main(): void {
  const { values } = parseArgs({
    options: {
      stream: { type: "string" },
      question: { type: "string" },
      command: { type: "string", default: "claude -p <question> --mcp-config <file> --strict-mcp-config --output-format stream-json --verbose" },
      out: { type: "string", default: "apps/web/public/data/mcp-transcript.json" },
      md: { type: "string", default: "docs/mcp-transcript.md" },
    },
  });
  if (values.stream === undefined || values.question === undefined) throw new Error("--stream and --question are required");
  const lines = readFileSync(values.stream, "utf8").split(/\r?\n/).filter((l) => l.trim().length > 0);
  const transcript: Transcript = {
    question: values.question,
    ...parseStream(lines),
    recordedAt: statSync(values.stream).mtime.toISOString(),
    recordedWith: values.command,
  };
  writeFileSync(join(ROOT, values.out), JSON.stringify(transcript, null, 2), "utf8");
  writeFileSync(join(ROOT, values.md), toMarkdown(transcript), "utf8");
  console.log(`wrote ${values.out} and ${values.md}: ${transcript.steps.length} tool calls, answer ${transcript.answer.length} characters`);
}

if (import.meta.main) main();
