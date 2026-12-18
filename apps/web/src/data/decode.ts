// Small runtime decoders for the JSON the app fetches.
//
// Core types (rule versions, specs, spans, provisions) are checked with the Zod schemas that
// @ima/core exports, so the app and the pipeline agree on one definition. The envelopes around them
// (document metadata, eval runs, holdings files) are checked here. A decoder either returns a value of
// its type or throws a DecodeError naming the path, so a malformed file fails loudly at the boundary
// instead of rendering a guess.

export class DecodeError extends Error {
  override name = "DecodeError";
}

export type Decoder<T> = (value: unknown, path: string) => T;

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (typeof value === "string") return `the string "${value.length > 40 ? `${value.slice(0, 40)}...` : value}"`;
  return typeof value;
}

function fail(path: string, expected: string, value: unknown): never {
  throw new DecodeError(`${path === "" ? "value" : path} should be ${expected}, found ${describe(value)}`);
}

export const str: Decoder<string> = (v, p) => (typeof v === "string" ? v : fail(p, "a string", v));

export const num: Decoder<number> = (v, p) => (typeof v === "number" && Number.isFinite(v) ? v : fail(p, "a number", v));

export const bool: Decoder<boolean> = (v, p) => (typeof v === "boolean" ? v : fail(p, "true or false", v));

export const unknownValue: Decoder<unknown> = (v) => v;

/** A calendar date written YYYY-MM-DD. */
export const isoDate: Decoder<string> = (v, p) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return fail(p, "a YYYY-MM-DD date", v);
  return v;
};

export function literal<T extends string | number | boolean>(expected: T): Decoder<T> {
  return (v, p) => (v === expected ? expected : fail(p, JSON.stringify(expected), v));
}

export function oneOf<T extends string>(values: readonly T[]): Decoder<T> {
  return (v, p) => (typeof v === "string" && (values as readonly string[]).includes(v) ? (v as T) : fail(p, `one of ${values.join(", ")}`, v));
}

export function nullable<T>(decoder: Decoder<T>): Decoder<T | null> {
  return (v, p) => (v === null ? null : decoder(v, p));
}

/** A field that may be absent. Absent stays undefined; it is never filled in. */
export function optional<T>(decoder: Decoder<T>): Decoder<T | undefined> {
  return (v, p) => (v === undefined ? undefined : decoder(v, p));
}

export function arr<T>(decoder: Decoder<T>): Decoder<T[]> {
  return (v, p) => (Array.isArray(v) ? v.map((item, i) => decoder(item, `${p}[${i}]`)) : fail(p, "an array", v));
}

export function tuple2<A, B>(a: Decoder<A>, b: Decoder<B>): Decoder<[A, B]> {
  return (v, p) => (Array.isArray(v) && v.length === 2 ? [a(v[0], `${p}[0]`), b(v[1], `${p}[1]`)] : fail(p, "a pair", v));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function record<T>(decoder: Decoder<T>): Decoder<Record<string, T>> {
  return (v, p) => {
    if (!isRecord(v)) return fail(p, "an object", v);
    return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, decoder(item, `${p}.${k}`)]));
  };
}

type Shape = Record<string, Decoder<unknown>>;
export type Decoded<S extends Shape> = { [K in keyof S]: ReturnType<S[K]> };

/** An object with at least the fields in `shape`. Extra fields are ignored, so new export fields do not break the app. */
export function obj<S extends Shape>(shape: S): Decoder<Decoded<S>> {
  return (v, p) => {
    if (!isRecord(v)) return fail(p, "an object", v);
    const out: Record<string, unknown> = {};
    for (const [key, decoder] of Object.entries(shape)) out[key] = decoder(v[key], p === "" ? key : `${p}.${key}`);
    return out as Decoded<S>;
  };
}

interface ZodLike<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> } };
}

/** Wraps a Zod schema from @ima/core as a decoder, keeping the first issue's path in the message. */
export function fromZod<T>(schema: ZodLike<T>): Decoder<T> {
  return (v, p) => {
    const result = schema.safeParse(v);
    if (result.success) return result.data;
    const issue = result.error.issues[0];
    const where = issue === undefined ? p : [p, ...issue.path.map(String)].filter((s) => s !== "").join(".");
    throw new DecodeError(`${where === "" ? "value" : where} is invalid (${issue?.message ?? "no detail"})`);
  };
}

export function decode<T>(decoder: Decoder<T>, value: unknown, file: string): T {
  try {
    return decoder(value, "");
  } catch (error) {
    if (error instanceof DecodeError) throw new DecodeError(`${file} is not in the expected shape, because ${error.message}`);
    throw error;
  }
}
