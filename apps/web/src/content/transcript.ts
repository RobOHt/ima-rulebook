// A recorded MCP session (data/mcp-transcript.json) as question, tool calls and answer.
//
// The file is written by another part of the project, so this reads the shapes such a recording
// commonly takes: a flat object with the question, the calls and the answer, or a list of chat
// messages with tool_use and tool_result blocks. Anything else is reported as unreadable rather
// than guessed at.

export interface ToolCall {
  readonly kind: "call";
  readonly tool: string;
  readonly input: unknown;
  readonly result: string | null;
  /** True when the tool reported an error. */
  readonly isError: boolean;
}

export interface Note {
  readonly kind: "text";
  readonly text: string;
}

export type Step = ToolCall | Note;

export interface Transcript {
  readonly title: string | null;
  readonly model: string | null;
  readonly recordedAt: string | null;
  readonly recordedWith: string | null;
  readonly question: string | null;
  readonly steps: readonly Step[];
  readonly answer: string | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function firstString(o: Obj, keys: readonly string[]): string | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim() !== "") return v;
  }
  return null;
}

function firstArray(o: Obj, keys: readonly string[]): unknown[] | null {
  for (const k of keys) {
    const v = o[k];
    if (Array.isArray(v)) return v;
  }
  return null;
}

/** Tool results as text: MCP content blocks joined, JSON pretty printed. */
export function resultText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  if (Array.isArray(value) && value.every((b) => isObj(b) && typeof b.text === "string")) return value.map((b) => resultText((b as Obj).text)).join("\n");
  if (isObj(value) && Array.isArray(value.content)) return resultText(value.content);
  return JSON.stringify(value, null, 2);
}

function textOf(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content.filter((b) => isObj(b) && b.type === "text" && typeof b.text === "string").map((b) => (b as Obj).text as string);
    return parts.length === 0 ? null : parts.join("\n");
  }
  return null;
}

function fromMessages(messages: readonly unknown[], meta: Obj): Transcript | null {
  let question: string | null = null;
  const steps: Step[] = [];
  const pending = new Map<string, number>();
  let answer: string | null = null;
  for (const m of messages) {
    if (!isObj(m)) continue;
    const role = m.role;
    const content = m.content;
    if (role === "user") {
      if (question === null) question = textOf(content);
      if (Array.isArray(content)) {
        for (const block of content) {
          if (!isObj(block) || block.type !== "tool_result") continue;
          const at = typeof block.tool_use_id === "string" ? pending.get(block.tool_use_id) : undefined;
          const step = at === undefined ? undefined : steps[at];
          if (at !== undefined && step !== undefined && step.kind === "call") steps[at] = { ...step, result: resultText(block.content), isError: block.is_error === true };
        }
      }
    } else if (role === "assistant") {
      const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
      for (const block of blocks) {
        if (!isObj(block)) continue;
        if (block.type === "text" && typeof block.text === "string" && block.text.trim() !== "") {
          steps.push({ kind: "text", text: block.text });
        } else if (block.type === "tool_use" && typeof block.name === "string") {
          if (typeof block.id === "string") pending.set(block.id, steps.length);
          steps.push({ kind: "call", tool: block.name, input: block.input, result: null, isError: false });
        }
      }
    }
  }
  // The last assistant text is the answer.
  const lastText = [...steps].reverse().find((s): s is Note => s.kind === "text");
  if (lastText !== undefined) {
    answer = lastText.text;
    steps.splice(steps.lastIndexOf(lastText), 1);
  }
  if (question === null && steps.length === 0 && answer === null) return null;
  return { ...metaOf(meta), question, steps, answer };
}

function metaOf(o: Obj): Pick<Transcript, "title" | "model" | "recordedAt" | "recordedWith"> {
  return {
    title: firstString(o, ["title", "name"]),
    model: firstString(o, ["model"]),
    recordedAt: firstString(o, ["recordedAt", "recorded_at", "date"]),
    recordedWith: firstString(o, ["recordedWith", "recorded_with", "command"]),
  };
}

export function normalizeTranscript(raw: unknown): Transcript | null {
  if (Array.isArray(raw)) return fromMessages(raw, {});
  if (!isObj(raw)) return null;
  const messages = firstArray(raw, ["messages", "turns", "transcript"]);
  if (messages !== null && messages.some((m) => isObj(m) && typeof m.role === "string")) return fromMessages(messages, raw);

  const calls = firstArray(raw, ["steps", "calls", "toolCalls", "tool_calls", "tools"]) ?? [];
  const steps: Step[] = calls.flatMap((c): Step[] => {
    if (!isObj(c)) return [];
    const tool = firstString(c, ["tool", "name", "toolName", "tool_name"]);
    if (tool === null) {
      const text = firstString(c, ["text", "note", "thought"]);
      return text === null ? [] : [{ kind: "text", text }];
    }
    return [
      {
        kind: "call",
        tool,
        input: c.input ?? c.arguments ?? c.args ?? c.params ?? null,
        result: resultText(c.result ?? c.resultExcerpt ?? c.result_excerpt ?? c.output ?? c.response ?? c.content),
        isError: c.isError === true || c.is_error === true || c.error === true,
      },
    ];
  });
  const question = firstString(raw, ["question", "prompt", "query", "user"]);
  const answer = firstString(raw, ["answer", "finalAnswer", "final", "response"]);
  if (question === null && steps.length === 0 && answer === null) return null;
  return { ...metaOf(raw), question, steps, answer };
}

/** A long tool result cut to `max` characters at a line break where possible. */
export function trimResult(text: string, max = 1400): { text: string; trimmed: number } {
  if (text.length <= max) return { text, trimmed: 0 };
  const cut = text.lastIndexOf("\n", max);
  const end = cut > max * 0.6 ? cut : max;
  return { text: text.slice(0, end), trimmed: text.length - end };
}
