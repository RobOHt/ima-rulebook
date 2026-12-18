import type { IndexFile, RunHeadline } from "../data/files.ts";

export interface Fact {
  readonly value: string;
  readonly label: string;
}

/** The corpus in four figures, all counted from index.json. */
export function corpusFacts(index: IndexFile): Fact[] {
  const years = index.documents
    .map((d) => d.effectiveFrom)
    .filter((d): d is string => d !== null)
    .map((d) => d.slice(0, 4))
    .sort();
  const relationships = new Set(index.agreements.map((a) => a.relationship)).size;
  const facts: Fact[] = [
    { value: String(index.documents.length), label: index.documents.length === 1 ? "SEC filed document" : "SEC filed documents" },
    { value: String(relationships), label: relationships === 1 ? "manager and client relationship" : "manager and client relationships" },
    { value: String(index.agreements.length), label: index.agreements.length === 1 ? "account rulebook" : "account rulebooks" },
  ];
  const first = years[0];
  const last = years[years.length - 1];
  if (first !== undefined && last !== undefined) facts.push({ value: first === last ? first : `${first} to ${last}`, label: "effective dates" });
  return facts;
}

export function finalRunOf(index: { finalRun: string; runs: readonly RunHeadline[] }): RunHeadline | null {
  return index.runs.find((r) => r.run === index.finalRun) ?? null;
}

/** "2013 to 2025", or one year. */
export function yearSpan(first: string | null, last: string | null): string | null {
  if (first === null || last === null) return null;
  const a = first.slice(0, 4);
  const b = last.slice(0, 4);
  return a === b ? a : `${a} to ${b}`;
}
