// Compile instruments into bitemporal rule versions.
//
// Valid time comes from what each instrument says: its effective date, and how it changes the
// guidelines before it (replace all, amend the restrictions it lists, or add restrictions for a
// stated period). Transaction time comes from when each instrument became known, here its SEC
// filing date.
//
// The compile replays filings in the order they became known. After each filing it rebuilds the
// valid time history from every instrument known so far, then closes the transaction time of rows
// the new history no longer contains and opens rows it adds. A retroactive instrument therefore
// rewrites the past for later readers while earlier beliefs stay queryable, which is the append only
// record history that "what did we believe on date T about date D" needs.

import { addDays } from "../time/dates.ts";
import { OPEN_DATE, type GuidelineEffect, type IsoDate, type RuleVersion, type StatedRule } from "./schema.ts";

export interface CompileDocument {
  readonly id: string;
  readonly agreementId: string;
  readonly effectiveFrom: IsoDate | null; // null: the instrument cannot be placed in time; reported and skipped
  readonly effectiveTo: IsoDate | null; // the last day its own terms apply, inclusive, when it states one
  readonly filedOn: IsoDate;
  readonly effect: GuidelineEffect;
}

export interface CompileResult {
  readonly versions: RuleVersion[];
  readonly skipped: ReadonlyArray<{ docId: string; reason: string }>;
}

export interface ValidRow {
  readonly key: string;
  readonly rule: StatedRule;
  readonly docId: string;
  readonly validFrom: IsoDate;
  readonly validTo: IsoDate;
  readonly changeReason: RuleVersion["changeReason"];
}

const byEffective = (a: CompileDocument, b: CompileDocument): number =>
  (a.effectiveFrom ?? "").localeCompare(b.effectiveFrom ?? "") || a.filedOn.localeCompare(b.filedOn) || a.id.localeCompare(b.id);

const endOf = (doc: CompileDocument): IsoDate => (doc.effectiveTo === null ? OPEN_DATE : addDays(doc.effectiveTo, 1));

/** Valid time history for one agreement from the instruments in `known`, under that knowledge. */
export function validTimeline(known: readonly CompileDocument[], rulesByDoc: ReadonlyMap<string, readonly StatedRule[]>): ValidRow[] {
  const closed: ValidRow[] = [];
  const open = new Map<string, ValidRow>();
  let resumptions: Array<{ at: IsoDate; row: ValidRow }> = [];

  const closeAt = (row: ValidRow, at: IsoDate): void => {
    const validTo = at < row.validTo ? at : row.validTo;
    if (row.validFrom < validTo) closed.push({ ...row, validTo });
  };

  // Bring the timeline forward to `at`: rows whose own period ended expire, and rules that a
  // temporary instrument displaced come back when that instrument's period ends.
  const advanceTo = (at: IsoDate): void => {
    const due = resumptions.filter((r) => r.at <= at).sort((a, b) => a.at.localeCompare(b.at));
    resumptions = resumptions.filter((r) => r.at > at);
    for (const resumption of due) {
      for (const [key, row] of open) {
        if (row.validTo <= resumption.at) {
          closed.push(row);
          open.delete(key);
        }
      }
      if (!open.has(resumption.row.key)) {
        open.set(resumption.row.key, { ...resumption.row, validFrom: resumption.at, validTo: OPEN_DATE, changeReason: "EXPIRY" });
      }
    }
    for (const [key, row] of open) {
      if (row.validTo <= at) {
        closed.push(row);
        open.delete(key);
      }
    }
  };

  for (const doc of known.filter((d) => d.effectiveFrom !== null).sort(byEffective)) {
    const at = doc.effectiveFrom as IsoDate;
    const end = endOf(doc);
    advanceTo(at);
    const rules = rulesByDoc.get(doc.id) ?? [];
    switch (doc.effect) {
      case "NO_GUIDELINE_CHANGE":
        break;
      case "REPLACES_ALL":
        for (const row of open.values()) closeAt(row, at);
        open.clear();
        resumptions = [];
        for (const rule of rules) open.set(rule.key, { key: rule.key, rule, docId: doc.id, validFrom: at, validTo: end, changeReason: "RESTATEMENT" });
        break;
      case "AMENDS_LISTED":
        for (const rule of rules) {
          const previous = open.get(rule.key);
          if (previous !== undefined) closeAt(previous, at);
          resumptions = resumptions.filter((r) => r.row.key !== rule.key);
          open.set(rule.key, { key: rule.key, rule, docId: doc.id, validFrom: at, validTo: end, changeReason: "AMENDMENT" });
        }
        break;
      case "ADDS_TEMPORARY":
        for (const rule of rules) {
          const previous = open.get(rule.key);
          if (previous !== undefined) {
            closeAt(previous, at);
            if (end !== OPEN_DATE) resumptions.push({ at: end, row: previous });
          }
          open.set(rule.key, { key: rule.key, rule, docId: doc.id, validFrom: at, validTo: end, changeReason: "TEMPORARY" });
        }
        break;
      default: {
        const unreachable: never = doc.effect;
        throw new Error(`unknown guideline effect ${String(unreachable)}`);
      }
    }
  }

  advanceTo("9999-12-30");
  for (const row of open.values()) closed.push(row);
  return closed
    .filter((r) => r.validFrom < r.validTo)
    .sort((a, b) => a.key.localeCompare(b.key) || a.validFrom.localeCompare(b.validFrom));
}

const rowIdentity = (row: ValidRow): string => `${row.key}|${row.validFrom}|${row.validTo}|${row.docId}`;

/** Bitemporal versions for every agreement. */
export function compile(documents: readonly CompileDocument[], rules: readonly StatedRule[]): CompileResult {
  const rulesByDoc = new Map<string, StatedRule[]>();
  for (const rule of rules) rulesByDoc.set(rule.docId, [...(rulesByDoc.get(rule.docId) ?? []), rule]);

  const skipped = documents.filter((d) => d.effectiveFrom === null).map((d) => ({ docId: d.id, reason: "no effective date" }));
  const versions: RuleVersion[] = [];

  for (const agreementId of [...new Set(documents.map((d) => d.agreementId))].sort()) {
    const docs = documents.filter((d) => d.agreementId === agreementId);
    const current = new Map<string, { row: ValidRow; txFrom: IsoDate }>();
    const finished: Array<{ row: ValidRow; txFrom: IsoDate; txTo: IsoDate }> = [];

    for (const filedOn of [...new Set(docs.map((d) => d.filedOn))].sort()) {
      const timeline = validTimeline(docs.filter((d) => d.filedOn <= filedOn), rulesByDoc);
      const next = new Map(timeline.map((row) => [rowIdentity(row), row]));
      for (const [identity, entry] of current) {
        if (next.has(identity)) continue;
        finished.push({ ...entry, txTo: filedOn });
        current.delete(identity);
      }
      for (const [identity, row] of next) {
        if (!current.has(identity)) current.set(identity, { row, txFrom: filedOn });
      }
    }
    for (const entry of current.values()) finished.push({ ...entry, txTo: OPEN_DATE });

    finished.sort((a, b) => a.row.key.localeCompare(b.row.key) || a.row.validFrom.localeCompare(b.row.validFrom) || a.txFrom.localeCompare(b.txFrom));
    const idOf = (e: { row: ValidRow; txFrom: IsoDate }): string => `${agreementId}:${e.row.key}:${e.row.validFrom}:${e.row.docId}:${e.txFrom}`;
    for (const entry of finished) {
      // The version this one followed, under a belief that overlaps this one's.
      const predecessor = finished
        .filter((p) => p.row.key === entry.row.key && p.row.validTo === entry.row.validFrom && p.txFrom < entry.txTo && entry.txFrom < p.txTo)
        .at(-1);
      versions.push({
        versionId: idOf(entry),
        agreementId,
        key: entry.row.key,
        accountScope: entry.row.rule.accountScope,
        title: entry.row.rule.title,
        spec: entry.row.rule.spec,
        timing: entry.row.rule.timing,
        validFrom: entry.row.validFrom,
        validTo: entry.row.validTo,
        txFrom: entry.txFrom,
        txTo: entry.txTo,
        docId: entry.row.docId,
        span: entry.row.rule.span,
        thresholdSpan: entry.row.rule.thresholdSpan,
        changeReason: entry.row.changeReason,
        previousVersionId: predecessor === undefined ? null : idOf(predecessor),
        flags: entry.row.rule.flags,
      });
    }
  }
  return { versions, skipped };
}
