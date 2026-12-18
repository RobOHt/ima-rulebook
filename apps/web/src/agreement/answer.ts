// The answer sentence: the rulebook query said in words, with the instruments it rests on.
//
// "On 30 June 2020, as the record stands today, 9 rules governed this account, from the investment
// management agreement effective 23 August 2019 and filed 30 October 2019."
//
// With a record date, a second and third sentence say what the record learned since then about the
// same date, and which filings taught it.

import { diffRulebooks, type DocumentKind, type IsoDate, type RuleVersion } from "@ima/core";
import { longDate } from "../lib/dates.ts";
import { joinAnd } from "../lib/format.ts";
import { instrumentPhrase } from "../lib/labels.ts";

export interface InstrumentRef {
  readonly docId: string;
  readonly kind: DocumentKind;
  readonly effectiveFrom: IsoDate | null;
  readonly filedOn: IsoDate;
}

export interface AnswerInput {
  readonly asOf: IsoDate;
  /** The record date; null for current knowledge. */
  readonly knownAt: IsoDate | null;
  readonly today: IsoDate;
  /** The rulebook for asOf under the belief shown (knownAt, or current knowledge). */
  readonly rules: readonly RuleVersion[];
  /** The rulebook for asOf under current knowledge; only read when knownAt is set. */
  readonly current: readonly RuleVersion[];
  readonly instruments: readonly InstrumentRef[];
  /** Named accounts under the agreement; more than one reads "these accounts". */
  readonly accountCount: number;
}

type Tense = "past" | "present" | "future";

function tenseOf(asOf: IsoDate, today: IsoDate): Tense {
  return asOf < today ? "past" : asOf === today ? "present" : "future";
}

function govern(count: number, tense: Tense): string {
  switch (tense) {
    case "past":
      return "governed";
    case "present":
      return count === 1 ? "governs" : "govern";
    case "future":
      return "will govern";
    default: {
      const unreachable: never = tense;
      return String(unreachable);
    }
  }
}

const rulesPhrase = (count: number): string => (count === 0 ? "no rules" : count === 1 ? "1 rule" : `${count} rules`);

/** A record date on or after today is current knowledge. */
export function isCurrentKnowledge(knownAt: IsoDate | null, today: IsoDate): boolean {
  return knownAt === null || knownAt >= today;
}

function instrumentWords(doc: InstrumentRef): string {
  const effective = doc.effectiveFrom === null ? "" : ` effective ${longDate(doc.effectiveFrom)}`;
  return `${instrumentPhrase(doc.kind)}${effective} and filed ${longDate(doc.filedOn)}`;
}

const byEffective = (a: InstrumentRef, b: InstrumentRef): number =>
  (a.effectiveFrom ?? "").localeCompare(b.effectiveFrom ?? "") || a.filedOn.localeCompare(b.filedOn) || a.docId.localeCompare(b.docId);

/** The instruments the rules come from, oldest first. */
export function sourcesOf(rules: readonly RuleVersion[], instruments: readonly InstrumentRef[]): InstrumentRef[] {
  const ids = new Set(rules.map((r) => r.docId));
  return instruments.filter((d) => ids.has(d.docId)).sort(byEffective);
}

/**
 * A list of instrument phrases. Each phrase already contains "and" ("effective ... and filed ..."),
 * so the last item takes a comma before its "and" to keep the items apart.
 */
function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1] ?? ""}`;
}

function sourcePhrase(sources: readonly InstrumentRef[]): string {
  if (sources.length === 0) return "";
  if (sources.length <= 3) return `, from ${listOf(sources.map(instrumentWords))}`;
  const latest = sources[sources.length - 1] as InstrumentRef;
  return `, from ${sources.length} instruments, most recently ${instrumentWords(latest)}`;
}

/** The parts of a change count, "7 rules changed, 7 were added and 8 were removed". */
export function changeCounts(changed: number, added: number, removed: number): string {
  const parts: string[] = [];
  const noun = (n: number): string => (n === 1 ? "rule" : "rules");
  const be = (n: number): string => (n === 1 ? "was" : "were");
  if (changed > 0) parts.push(parts.length === 0 ? `${changed} ${noun(changed)} changed` : `${changed} changed`);
  if (added > 0) parts.push(parts.length === 0 ? `${added} ${noun(added)} ${be(added)} added` : `${added} ${be(added)} added`);
  if (removed > 0) parts.push(parts.length === 0 ? `${removed} ${noun(removed)} ${be(removed)} removed` : `${removed} ${be(removed)} removed`);
  return joinAnd(parts);
}

export function answerSentences(input: AnswerInput): string[] {
  const { asOf, knownAt, today, rules, current, instruments } = input;
  const subject = input.accountCount > 1 ? "these accounts" : "this account";
  const tense = tenseOf(asOf, today);
  const currentKnowledge = isCurrentKnowledge(knownAt, today);
  const belief = currentKnowledge || knownAt === null ? "as the record stands today" : `as the record stood on ${longDate(knownAt)}`;

  const sentences = [`On ${longDate(asOf)}, ${belief}, ${rulesPhrase(rules.length)} ${govern(rules.length, tense)} ${subject}${sourcePhrase(sourcesOf(rules, instruments))}.`];

  if (rules.length === 0) {
    const known = instruments.filter((d) => d.effectiveFrom !== null && (currentKnowledge || knownAt === null || d.filedOn <= knownAt));
    const earliest = known.map((d) => d.effectiveFrom as IsoDate).sort()[0];
    if (earliest !== undefined && earliest > asOf) sentences.push(`The earliest instrument in that record is effective from ${longDate(earliest)}.`);
  }

  if (currentKnowledge || knownAt === null) return sentences;

  const diff = diffRulebooks(rules, current);
  const changed = diff.filter((c) => c.kind === "CHANGED").length;
  const added = diff.filter((c) => c.kind === "ADDED").length;
  const removed = diff.filter((c) => c.kind === "REMOVED").length;
  if (changed + added + removed === 0) {
    sentences.push("The record today gives the same rules for that date.");
    return sentences;
  }

  // Filings the record learned of after knownAt that reach back to asOf or earlier.
  const later = instruments
    .filter((d) => d.filedOn > knownAt && d.filedOn <= today && d.effectiveFrom !== null && d.effectiveFrom <= asOf)
    .sort((a, b) => a.filedOn.localeCompare(b.filedOn) || a.docId.localeCompare(b.docId));
  const because =
    later.length === 0
      ? ""
      : `, because ${listOf(later.map((d) => `${instrumentPhrase(d.kind)} filed ${longDate(d.filedOn)} took effect on ${longDate(d.effectiveFrom as IsoDate)}`))}`;
  sentences.push(`As the record stands today, ${rulesPhrase(current.length)} ${govern(current.length, tense)} ${subject} on that date${because}.`);
  sentences.push(`Between the two beliefs ${changeCounts(changed, added, removed)}.`);
  return sentences;
}
