// As of queries over bitemporal rule versions.
//
// rulebookAsOf answers "what rule was in force on this account on date D", by default under current
// knowledge, and with `knownAt` it answers "what did the record say on date T about date D".
// Periods are closed open, so an instrument effective on 1 April governs 1 April and its
// predecessor governs 31 March.

import { OPEN_DATE, type IsoDate, type RuleVersion } from "./schema.ts";

export function rulebookAsOf(versions: readonly RuleVersion[], agreementId: string, date: IsoDate, knownAt?: IsoDate): RuleVersion[] {
  // Without knownAt, current knowledge: the rows whose transaction time is still open.
  const believed = (v: RuleVersion): boolean => (knownAt === undefined ? v.txTo === OPEN_DATE : v.txFrom <= knownAt && knownAt < v.txTo);
  return versions
    .filter((v) => v.agreementId === agreementId)
    .filter((v) => v.validFrom <= date && date < v.validTo)
    .filter(believed)
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** Every version of one rule under current knowledge, oldest first. */
export function ruleHistory(versions: readonly RuleVersion[], agreementId: string, key: string): RuleVersion[] {
  return versions
    .filter((v) => v.agreementId === agreementId && v.key === key && v.txTo === OPEN_DATE)
    .sort((a, b) => a.validFrom.localeCompare(b.validFrom));
}

export type RuleChange =
  | { kind: "ADDED"; after: RuleVersion }
  | { kind: "REMOVED"; before: RuleVersion }
  | { kind: "CHANGED"; before: RuleVersion; after: RuleVersion }
  | { kind: "UNCHANGED"; before: RuleVersion; after: RuleVersion };

const sameTerms = (a: RuleVersion, b: RuleVersion): boolean => JSON.stringify(a.spec) === JSON.stringify(b.spec) && a.timing === b.timing;

/** Rule by rule comparison of two rulebooks, keyed by canonical rule key. */
export function diffRulebooks(before: readonly RuleVersion[], after: readonly RuleVersion[]): RuleChange[] {
  const left = new Map(before.map((v) => [v.key, v]));
  const right = new Map(after.map((v) => [v.key, v]));
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  return keys.map((key): RuleChange => {
    const a = left.get(key);
    const b = right.get(key);
    if (a === undefined && b !== undefined) return { kind: "ADDED", after: b };
    if (a !== undefined && b === undefined) return { kind: "REMOVED", before: a };
    if (a === undefined || b === undefined) throw new Error(`key ${key} in neither rulebook`);
    return sameTerms(a, b) ? { kind: "UNCHANGED", before: a, after: b } : { kind: "CHANGED", before: a, after: b };
  });
}
