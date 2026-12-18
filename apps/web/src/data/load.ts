// Fetching, at the edge. Every file is fetched once per page load, decoded once, and shared.

import { useEffect, useState } from "react";
import optionalData from "virtual:optional-data";
import { decode, type Decoder } from "./decode.ts";
import { DocFile, EvalsFile, HoldingsFile, IndexFile, RulebookFile } from "./files.ts";

export interface Request<T> {
  readonly key: string;
  readonly load: () => Promise<T>;
}

export type Resource<T> = { readonly status: "loading" } | { readonly status: "error"; readonly message: string } | { readonly status: "ready"; readonly data: T };

const pending = new Map<string, Promise<unknown>>();
const settled = new Map<string, unknown>();

function cached<T>(key: string, make: () => Promise<T>): Promise<T> {
  const existing = pending.get(key) as Promise<T> | undefined;
  if (existing !== undefined) return existing;
  const promise = make().then(
    (value) => {
      settled.set(key, value);
      return value;
    },
    (error: unknown) => {
      pending.delete(key); // a failed fetch can be retried by the next visit
      throw error;
    },
  );
  pending.set(key, promise);
  return promise;
}

const base = import.meta.env.BASE_URL;

export function dataUrl(path: string): string {
  return `${base}data/${path}`;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status}).`);
  // A static host may answer a missing file with the app's own page instead of a 404.
  if (!(response.headers.get("content-type") ?? "").includes("json")) throw new Error(`There is no data file at ${url}.`);
  return response.json() as Promise<unknown>;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
  return response.text();
}

function jsonRequest<T>(path: string, decoder: Decoder<T>): Request<T> {
  return { key: `data/${path}`, load: () => cached(`data/${path}`, async () => decode(decoder, await fetchJson(dataUrl(path)), path)) };
}

export const indexRequest = jsonRequest("index.json", IndexFile);
export const evalsRequest = jsonRequest("evals.json", EvalsFile);
export const rulebookRequest = (agreementId: string): Request<RulebookFile> => jsonRequest(`rulebook/${encodeURIComponent(agreementId)}.json`, RulebookFile);
export const docRequest = (docId: string): Request<DocFile> => jsonRequest(`docs/${encodeURIComponent(docId)}.json`, DocFile);
export const holdingsRequest = (agreementId: string): Request<HoldingsFile> => jsonRequest(`holdings/${encodeURIComponent(agreementId)}.json`, HoldingsFile);
export const transcriptRequest: Request<unknown> = { key: "data/mcp-transcript.json", load: () => cached("data/mcp-transcript.json", () => fetchJson(dataUrl("mcp-transcript.json"))) };
export const contentRequest = (name: string): Request<string> => ({
  key: `content/${name}`,
  load: () => cached(`content/${name}`, () => fetchText(`${base}content/${encodeURIComponent(name)}.md`)),
});

/** Optional files that exist in this build. Requests for anything else are never made. */
export function hasHoldings(agreementId: string): boolean {
  return optionalData.holdings.includes(agreementId);
}
export const hasTranscript: boolean = optionalData.transcript;

/** Prefetch without waiting, for links the reader is likely to follow. */
export function prefetch<T>(request: Request<T>): void {
  request.load().catch(() => undefined);
}

/** The state of one request; a value already loaded is returned on the first render. */
export function useResource<T>(request: Request<T> | null): Resource<T> {
  const key = request?.key ?? null;
  const [state, setState] = useState<{ key: string | null; resource: Resource<T> }>(() => ({ key, resource: initial<T>(key) }));

  useEffect(() => {
    if (request === null) return;
    if (settled.has(request.key)) {
      setState((s) => (s.key === request.key && s.resource.status === "ready" ? s : { key: request.key, resource: { status: "ready", data: settled.get(request.key) as T } }));
      return;
    }
    let live = true;
    setState({ key: request.key, resource: { status: "loading" } });
    request.load().then(
      (data) => live && setState({ key: request.key, resource: { status: "ready", data } }),
      (error: unknown) => live && setState({ key: request.key, resource: { status: "error", message: error instanceof Error ? error.message : String(error) } }),
    );
    return () => {
      live = false;
    };
    // The key identifies the request; the request object itself is rebuilt on every render.
  }, [key]);

  if (state.key === key) return state.resource;
  return initial<T>(key);
}

function initial<T>(key: string | null): Resource<T> {
  return key !== null && settled.has(key) ? { status: "ready", data: settled.get(key) as T } : { status: "loading" };
}
