// Account scopes resolve against the agreement's account list (corpus/agreements.json, the OMS
// account master in production) before rule keys are computed. Scope is part of a rule's key, so
// "Greenlight Reinsurance, Ltd." in one document and "Greenlight Re" in the next must land on one
// account, or an amendment would fail to replace the rule it amends. A scope that names several
// accounts ("each of Greenlight Re and GRIL") becomes one rule per account. Anything unresolved
// keeps its text and is flagged.

import { ruleKey, type StatedRule } from "@ima/core";
import type { AgreementInfo } from "./agreements.ts";

const normalize = (s: string): string =>
  s.toLowerCase().replace(/\b(ltd|limited|llc|l\.?l\.?c|inc|l\.?p|lp|company|co|the)\b\.?/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

export function resolveScope(agreement: AgreementInfo, raw: string | null): { scopes: Array<string | null>; flag: string | null } {
  if (raw === null) return { scopes: [null], flag: null };
  const text = ` ${normalize(raw)} `;
  // A defined term for the whole managed account ("the St. Joe Investment Portfolio") is no sub account.
  if ((agreement.wholeMandateNames ?? []).some((name) => ` ${normalize(name)} ` === text)) return { scopes: [null], flag: null };
  // Every name of every account, longest first, so that "greenlight reinsurance ireland" is claimed
  // by its account before the shorter "greenlight reinsurance" can claim part of it.
  const names = (agreement.accounts ?? [])
    .flatMap((a) => [a.scope, ...a.aliases].map((name) => ({ scope: a.scope, name: ` ${normalize(name)} ` })))
    .filter((n) => n.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  const covered: Array<[number, number]> = [];
  const found: string[] = [];
  for (const { scope, name } of names) {
    for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
      const span: [number, number] = [at, at + name.length];
      if (covered.some(([s, e]) => span[0] < e - 1 && s + 1 < span[1])) continue;
      covered.push(span);
      if (!found.includes(scope)) found.push(scope);
    }
  }
  if (found.length > 0) return { scopes: found, flag: found.length > 1 ? "SCOPE_SPLIT" : null };
  return { scopes: [raw], flag: "UNKNOWN_SCOPE" };
}

/** Rules with canonical scopes and keys recomputed from them; "#n" suffixes renumbered per document. */
export function canonicalizeScopes(agreement: AgreementInfo, rules: readonly StatedRule[]): StatedRule[] {
  const out: StatedRule[] = [];
  for (const rule of rules) {
    const { scopes, flag } = resolveScope(agreement, rule.accountScope);
    for (const scope of scopes) {
      let key = ruleKey(rule.spec, scope, rule.title);
      const flags = flag === null ? [...rule.flags] : [...rule.flags, flag];
      const sameDocKeys = out.filter((r) => r.docId === rule.docId).map((r) => r.key);
      if (sameDocKeys.includes(key)) {
        let n = 2;
        while (sameDocKeys.includes(`${key}#${n}`)) n++;
        key = `${key}#${n}`;
      }
      out.push({ ...rule, accountScope: scope, key, flags });
    }
  }
  return out;
}
