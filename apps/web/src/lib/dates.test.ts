import { describe, expect, it } from "vitest";
import { addMonths, isIsoDate, lastDay, localIsoDate, longDate, periodLabel } from "./dates.ts";

describe("date controls", () => {
  // Invariant: "six months earlier" lands on the same day of the month, or on the last day of a
  // shorter month, and always on a real calendar date. Defect caught: Date.setMonth overflow, which
  // turns six months before 31 August 2020 into 2 March 2020 instead of 29 February 2020.
  it("moves by calendar months and clamps to the end of shorter months", () => {
    expect(addMonths("2020-06-30", -6)).toBe("2019-12-30");
    expect(addMonths("2020-08-31", -6)).toBe("2020-02-29");
    expect(addMonths("2021-08-31", -6)).toBe("2021-02-28");
    expect(addMonths("2021-01-15", -1)).toBe("2020-12-15");
    expect(addMonths("2019-11-30", 3)).toBe("2020-02-29");
    for (let m = -30; m <= 30; m++) expect(isIsoDate(addMonths("2016-01-31", m))).toBe(true);
  });

  // Invariant: only real calendar dates are accepted from a link or an input. Defect caught: trusting
  // the YYYY-MM-DD pattern, which lets "2021-02-30" through and makes every as of query silently wrong.
  it("accepts only real calendar dates", () => {
    expect(isIsoDate("2020-02-29")).toBe(true);
    expect(isIsoDate("2021-02-29")).toBe(false);
    expect(isIsoDate("2021-02-30")).toBe(false);
    expect(isIsoDate("2021-2-3")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });

  // Invariant: periods are closed open, so a period ending at 2021-02-23 is shown ending on 22
  // February, and an open period has no end. Defect caught: showing the exclusive end date as the last
  // day in force, which is off by one day exactly where amendments take effect.
  it("formats dates and closed open periods for reading", () => {
    expect(longDate("2019-08-23")).toBe("23 August 2019");
    expect(lastDay("2021-02-23")).toBe("2021-02-22");
    expect(lastDay("9999-12-31")).toBeNull();
    expect(periodLabel("2019-08-23", "2021-02-23")).toBe("23 Aug 2019 to 22 Feb 2021");
    expect(periodLabel("2021-02-23", "9999-12-31")).toBe("since 23 Feb 2021");
  });

  // Invariant: today is the reader's local calendar date. Defect caught: toISOString(), which gives
  // tomorrow's date to a reader west of UTC late in the evening.
  it("reads today from local time", () => {
    expect(localIsoDate(new Date(2026, 11, 18, 23, 30))).toBe("2026-12-18");
  });
});
