import { describe, expect, it } from "vitest";
import { agreementHref, readAgreementQuery, writeAgreementQuery } from "./query.ts";

const TODAY = "2026-12-18";
const read = (search: string) => readAgreementQuery(new URLSearchParams(search), TODAY);

describe("agreement link state", () => {
  // Invariant: a link with no dates asks about today under current knowledge, with no comparison.
  // Defect caught: an empty knownAt read as a record date, which would silently show an old belief.
  it("defaults to today and current knowledge", () => {
    expect(read("")).toMatchObject({ asOf: TODAY, knownAt: null, compare: null, rule: null, notices: [] });
    expect(read("knownAt=&rule=")).toMatchObject({ knownAt: null, rule: null, notices: [] });
  });

  // Invariant: a date that is not on the calendar is never used, and the reader is told what was
  // shown instead. Defect caught: passing "2020-02-30" to the rulebook query, which compares as a
  // string and answers for a day that does not exist.
  it("rejects impossible dates and says so", () => {
    const query = read("asOf=2020-02-30&knownAt=soon");
    expect(query.asOf).toBe(TODAY);
    expect(query.knownAt).toBeNull();
    expect(query.notices).toHaveLength(2);
  });

  // Invariant: compare is on whenever the key is present, and its default is six months before the
  // as of date. Defect caught: treating "compare=" as off, which breaks the toggle's own links.
  it("turns comparison on with a default date", () => {
    expect(read("asOf=2021-06-30&compare=").compare).toBe("2020-12-30");
    expect(read("asOf=2021-06-30&compare=2020-06-30").compare).toBe("2020-06-30");
  });

  // Invariant: writing one key keeps every other key, and null removes a key. Defect caught: a date
  // chip that drops the selected rule or the record date from the link.
  it("patches the query without losing other keys", () => {
    const next = writeAgreementQuery(new URLSearchParams("asOf=2020-06-30&rule=BUCKET%2FEQUITY%2FMAX&knownAt=2020-01-01"), { asOf: "2021-06-30", knownAt: null });
    expect(next.get("asOf")).toBe("2021-06-30");
    expect(next.get("rule")).toBe("BUCKET/EQUITY/MAX");
    expect(next.has("knownAt")).toBe(false);
    expect(agreementHref("st-joe__fcm", { asOf: "2020-06-30", compare: null })).toBe("/agreement/st-joe__fcm?asOf=2020-06-30");
  });
});
