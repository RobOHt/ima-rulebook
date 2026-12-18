// One dot per answer key rule, plus one per extracted rule the key does not have.
//
// The scorer pairs extracted rules with key rules per document. A key rule is either matched (strict
// when kind, subject, value, comparator and unit agree; otherwise matched with slot errors) or missed.
// An extracted rule left unpaired is extra. Every key rule therefore appears exactly once, and the dots
// of a kind add up to that kind's key rules plus its extras.

import type { RuleKind } from "@ima/core";
import type { PerDocument, Split } from "../data/files.ts";
import { isRuleKind } from "../lib/labels.ts";

export const OUTCOMES = ["STRICT", "SLOT_ERRORS", "MISSED", "EXTRA"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface Dot {
  readonly id: string;
  readonly docId: string;
  readonly agreementId: string;
  readonly split: Split | null;
  /** The key rule's kind, or the extracted rule's kind for an extra; null if the key names no known kind. */
  readonly kind: RuleKind | null;
  readonly outcome: Outcome;
  readonly goldKey: string | null;
  readonly foundKey: string | null;
  readonly title: string | null;
  readonly importance: "KEY" | "MINOR" | null;
  readonly goldSpan: readonly [number, number] | null;
  readonly foundSpan: readonly [number, number] | null;
  readonly slots: Readonly<Record<string, boolean | null>> | null;
}

/** The kind a canonical rule key names. Keys are derived from the spec by ruleKey in @ima/core. */
export function kindOfKey(key: string): RuleKind | null {
  const head = key.split("/")[0] ?? "";
  if (head === "TOP_N") return "TOP_N_CONCENTRATION";
  return isRuleKind(head) ? head : null;
}

export function buildDots(perDocument: readonly PerDocument[], splitOf: (agreementId: string) => Split | null): Dot[] {
  return perDocument.flatMap((d) => {
    const split = splitOf(d.agreementId);
    const base = { docId: d.docId, agreementId: d.agreementId, split };
    const matched = d.matched.map(
      (m, i): Dot => ({
        ...base,
        id: `${d.docId}:m${i}`,
        kind: kindOfKey(m.goldKey),
        outcome: m.strict ? "STRICT" : "SLOT_ERRORS",
        goldKey: m.goldKey,
        foundKey: m.foundKey,
        title: null,
        importance: null,
        goldSpan: m.goldSpan,
        foundSpan: m.foundSpan,
        slots: m.slots,
      }),
    );
    const missed = d.missed.map(
      (m, i): Dot => ({
        ...base,
        id: `${d.docId}:x${i}`,
        kind: isRuleKind(m.kind) ? m.kind : kindOfKey(m.key),
        outcome: "MISSED",
        goldKey: m.key,
        foundKey: null,
        title: m.title,
        importance: m.importance,
        goldSpan: m.span,
        foundSpan: null,
        slots: null,
      }),
    );
    const extra = d.extra.map(
      (e, i): Dot => ({
        ...base,
        id: `${d.docId}:e${i}`,
        kind: isRuleKind(e.kind) ? e.kind : kindOfKey(e.key),
        outcome: "EXTRA",
        goldKey: null,
        foundKey: e.key,
        title: e.title,
        importance: null,
        goldSpan: null,
        foundSpan: e.span,
        slots: null,
      }),
    );
    return [...matched, ...missed, ...extra];
  });
}

export type SplitFilter = "all" | Split;

export interface DotGroup {
  readonly kind: RuleKind | null;
  readonly dots: readonly Dot[];
  readonly counts: Readonly<Record<Outcome, number>>;
  /** Key rules of this kind: every dot except extras. */
  readonly keyRules: number;
}

const outcomeOrder = (o: Outcome): number => OUTCOMES.indexOf(o);

export function countOutcomes(dots: readonly Dot[]): Record<Outcome, number> {
  const counts: Record<Outcome, number> = { STRICT: 0, SLOT_ERRORS: 0, MISSED: 0, EXTRA: 0 };
  for (const d of dots) counts[d.outcome]++;
  return counts;
}

/** Dots of one split, grouped by kind (largest first), each group ordered by outcome then document. */
export function groupDots(dots: readonly Dot[], filter: SplitFilter): DotGroup[] {
  const kept = filter === "all" ? dots : dots.filter((d) => d.split === filter);
  const byKind = new Map<RuleKind | null, Dot[]>();
  for (const d of kept) byKind.set(d.kind, [...(byKind.get(d.kind) ?? []), d]);
  return [...byKind]
    .map(([kind, group]): DotGroup => {
      const sorted = [...group].sort((a, b) => outcomeOrder(a.outcome) - outcomeOrder(b.outcome) || a.docId.localeCompare(b.docId) || a.id.localeCompare(b.id));
      const counts = countOutcomes(sorted);
      return { kind, dots: sorted, counts, keyRules: sorted.length - counts.EXTRA };
    })
    .sort((a, b) => b.dots.length - a.dots.length || String(a.kind).localeCompare(String(b.kind)));
}
