import { OPEN_DATE, type RuleSpec, type RuleVersion } from "@ima/core";
import { describe, expect, it } from "vitest";
import { answerSentences, changeCounts, type InstrumentRef } from "./answer.ts";

const bucket = (value: string): RuleSpec => ({
  kind: "BUCKET",
  subject: "EQUITY",
  subjectDetail: null,
  denominator: "ACCOUNT_VALUE",
  denominatorDetail: null,
  limit: { cmp: "LTE", value, unit: "PERCENT" },
});

function version(key: string, docId: string, spec: RuleSpec = bucket("25")): RuleVersion {
  return {
    versionId: `${key}:${docId}`,
    agreementId: "A",
    key,
    accountScope: null,
    title: key,
    spec,
    timing: "AT_PURCHASE",
    validFrom: "2019-08-23",
    validTo: OPEN_DATE,
    txFrom: "2019-10-30",
    txTo: OPEN_DATE,
    docId,
    span: { docId, start: 0, end: 1, exact: "x" },
    thresholdSpan: null,
    changeReason: "RESTATEMENT",
    previousVersionId: null,
    flags: [],
  };
}

const SJ06: InstrumentRef = { docId: "SJ-06", kind: "BASE", effectiveFrom: "2019-08-23", filedOn: "2019-10-30" };
const FG01: InstrumentRef = { docId: "FG-01", kind: "BASE", effectiveFrom: "2017-11-30", filedOn: "2017-12-01" };
const FG02: InstrumentRef = { docId: "FG-02", kind: "AMENDED_AND_RESTATED", effectiveFrom: "2019-10-01", filedOn: "2020-01-03" };

describe("answer sentence", () => {
  // Invariant: under current knowledge the sentence states the date, the belief, the count and every
  // source instrument with its effective and filing dates, in the words the product promises.
  // Defects caught: counting versions instead of rules in force, dropping the filing date, ISO dates
  // leaking into prose, or "as the record stood" shown when no record date was asked for.
  it("reads the St. Joe example word for word", () => {
    const rules = Array.from({ length: 9 }, (_, i) => version(`K${i}`, "SJ-06"));
    const [first, ...rest] = answerSentences({ asOf: "2020-06-30", knownAt: null, today: "2026-12-18", rules, current: rules, instruments: [SJ06], accountCount: 1 });
    expect(first).toBe(
      "On 30 June 2020, as the record stands today, 9 rules governed this account, from the investment management agreement effective 23 August 2019 and filed 30 October 2019.",
    );
    expect(rest).toEqual([]);
  });

  // Invariant: with a record date whose belief differs from today's, the answer names the filing that
  // changed it and counts changed, added and removed rules between the two beliefs, so the reader can
  // see a retroactive restatement. Defects caught: comparing against the wrong rulebook, crediting a
  // filing that was already known at the record date, or reporting no change when terms differ.
  it("explains a retroactive restatement between two beliefs", () => {
    const believed = [version("A", "FG-01"), version("B", "FG-01", bucket("10")), version("C", "FG-01")];
    const current = [version("A", "FG-02"), version("B", "FG-02", bucket("7.5")), version("D", "FG-02")];
    const sentences = answerSentences({ asOf: "2019-11-15", knownAt: "2019-12-01", today: "2026-12-18", rules: believed, current, instruments: [FG01, FG02], accountCount: 0 });
    expect(sentences).toEqual([
      "On 15 November 2019, as the record stood on 1 December 2019, 3 rules governed this account, from the investment management agreement effective 30 November 2017 and filed 1 December 2017.",
      "As the record stands today, 3 rules governed this account on that date, because the amended and restated agreement filed 3 January 2020 took effect on 1 October 2019.",
      "Between the two beliefs 1 rule changed, 1 was added and 1 was removed.",
    ]);
  });

  // Invariant: a record date that agrees with today adds one sentence saying so, and a date before the
  // first instrument says when the record starts. Defects caught: a silent second belief, "0 rules"
  // read as a finding, and a future date phrased in the past tense.
  it("handles agreement between beliefs, empty rulebooks and future dates", () => {
    const rules = [version("A", "SJ-06")];
    expect(answerSentences({ asOf: "2020-06-30", knownAt: "2020-01-01", today: "2026-12-18", rules, current: rules, instruments: [SJ06], accountCount: 1 })[1]).toBe(
      "The record today gives the same rules for that date.",
    );
    expect(answerSentences({ asOf: "2019-01-01", knownAt: null, today: "2026-12-18", rules: [], current: [], instruments: [SJ06], accountCount: 2 })).toEqual([
      "On 1 January 2019, as the record stands today, no rules governed these accounts.",
      "The earliest instrument in that record is effective from 23 August 2019.",
    ]);
    expect(answerSentences({ asOf: "2030-01-01", knownAt: null, today: "2026-12-18", rules, current: rules, instruments: [SJ06], accountCount: 1 })[0]).toContain(
      "1 rule will govern this account",
    );
  });

  // Invariant: two source instruments stay distinguishable even though each phrase contains "and".
  // Defect caught: "filed 4 September 2018 and the side letter effective ...", which reads as one run.
  it("separates several source instruments", () => {
    const GL09: InstrumentRef = { docId: "GL-09", kind: "AMENDED_AND_RESTATED", effectiveFrom: "2018-09-01", filedOn: "2018-09-04" };
    const GL11: InstrumentRef = { docId: "GL-11", kind: "SIDE_LETTER", effectiveFrom: "2019-06-01", filedOn: "2019-08-05" };
    const rules = [version("A", "GL-09"), version("B", "GL-11")];
    expect(answerSentences({ asOf: "2019-09-30", knownAt: null, today: "2026-12-18", rules, current: rules, instruments: [GL11, GL09], accountCount: 2 })[0]).toBe(
      "On 30 September 2019, as the record stands today, 2 rules governed these accounts, from the amended and restated agreement effective 1 September 2018 and filed 4 September 2018, and the side letter effective 1 June 2019 and filed 5 August 2019.",
    );
  });

  it("counts changes with one noun and correct agreement", () => {
    expect(changeCounts(7, 7, 8)).toBe("7 rules changed, 7 were added and 8 were removed");
    expect(changeCounts(0, 1, 2)).toBe("1 rule was added and 2 were removed");
    expect(changeCounts(0, 0, 3)).toBe("3 rules were removed");
  });
});
