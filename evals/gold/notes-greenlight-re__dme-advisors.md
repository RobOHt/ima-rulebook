# Greenlight Re / DME Advisors answer key: judgment calls

Written from `data/text` and the corpus manifest draft only. Every departure from the draft is in the key's `auditLog`; this file collects the calls a reviewer may want to challenge.

## Account scope
- GL-01 and GL-03 cover one client (Greenlight Re), so rules have no scope.
- From GL-05 the venture, and later the partnership, has two participants, each with its own guidelines exhibit that applies only to its interest (GL-05 Section 4.1(h); LPA Section 4.1(c)). Exhibit rules carry `Greenlight Re` or `GRIL`. Body covenants that cover the whole vehicle (U.S. trade or business, cross trades, CFTC legend) and the combined caps (GL-13 exposure cap, combined Investment Cap) have no scope.
- "Each of Greenlight Re and GRIL" (GL-11/12 cash floor) and "each Partner" (GL-14/17 Section 4.1(c)) give one rule per scope sharing a quote.

## What counts as a rule
- Included beyond the exhibits, as MINOR QUALITATIVE rules: the U.S. trade or business / Section 864(b)(2) safe harbor / no USRPI covenant (efforts standard); the bar on buying from or selling to DME-affiliated accounts (and, from GL-08, Advisers Act principal transactions) without Board consent; and, in the LPAs, the CFTC Rule 4.13(a)(3) cover legend ("at all times either ... 5% ... or ... 100%"). The legend is a disclosed basis for an exemption rather than a covenant, and its two tests are alternatives, so it is one qualitative rule.
- Excluded: Monitoring bullets and periodic liquidity reviews (reporting), general duties to follow the Guidelines or comply with law, exclusivity and the Regulation 114 trust carve-outs (10%, 20% with Board approval: they limit what the client commits, not what the manager holds), the duty not to favour DME on tax grounds, GP minimum capital, fee terms, definitions (Investment Portfolio, GLRE Surplus, Non-Risk Assets, GL-09's unnumbered Additional Investment Ratio), cure periods and excess-liquidation duties (provisions), and "currency hedging is excluded from leverage calculations" (a measurement basis, noted on the leverage rules).
- The cap on hedges excluded from leverage (10% of indebtedness, later of gross exposure) is kept as a MINOR BUCKET limit with an OTHER denominator.

## Document effects and dates
- GL-02 (termination): REPLACES_ALL with no rules, so GL-01's guidelines end at 2008-01-01 by this instrument. NO_GUIDELINE_CHANGE would be wrong for an instrument that removes every restriction; the compiled result is the same here because GL-03 starts the same day.
- GL-06 (replacement Exhibit A-1, Greenlight Re only): AMENDS_LISTED. It does replace Greenlight Re's schedule in full, but REPLACES_ALL would also end GRIL's Exhibit A-2 and the body covenants in a compiled rulebook. All six Greenlight Re rules are restated under the same keys, so nothing of the old A-1 survives.
- GL-11: 2019-06-01 to 2019-12-31 (the stated period; the letter is dated June 18). GL-12: effective immediately on its date, 2019-12-27, to 2020-06-30. GL-13: from 2020-07-01, no calendar end ("until ... neither ... is a limited partner"), so effectiveTo null and AMENDS_LISTED; ADDS_TEMPORARY with an open end compiles identically.
- GL-18 has only "Dated May 1, 2026".

## Encodings
- The 80% "composition / quality investments" set has no vocabulary subject: BUCKET OTHER. Its subjectDetail always begins "debt or equity securities (including swaps) of publicly traded companies" so the key stays the same across versions while the tail records the changes (2010: "(or their subsidiaries)", gold added, U.S. government obligations dropped).
- Gold in the single-investment carve-out is exempt `COMMODITIES`, with a note that only gold is meant.
- "Up to X% for periods of less than 30 days" is LEVERAGE with window maxDays 30, outOfDays 30 (the validator's default), day type unstated. "For extended time periods" has no window.
- LPA leverage from 2021: the 110% cap on pro rata Assets excluding cash equivalents is LEVERAGE LONG_EXPOSURE against the Investment Portfolio. The companion test (no new long-increasing investments while Assets exceed the Investment Portfolio) states no number, so it is QUALITATIVE with timing AT_PURCHASE.
- GL-13: gross long exposure (delta adjusted) of both reinsurers at most 50% of GLRE Surplus is LEVERAGE LONG_EXPOSURE, CLIENT_SURPLUS.
- Investment Cap: the Additional Investment Ratio's numerator, cap x GLRE Surplus, sizes the combined Investment Portfolio. It is one unscoped BUCKET rule (subject OTHER, CLIENT_SURPLUS "GLRE Surplus") with value 0.5 / 0.6 / 0.7 unit MULTIPLE, because the text writes the cap as a multiplier ("the product of (a) 0.60 ... multiplied by (b) the GLRE Surplus"). GL-15 and GL-16 amend only that definition and supersede this rule by key. The per-partner limits in GL-14/17 Section 4.1(c) ("such Partner's surplus multiplied by the Investment Cap") are QUALITATIVE per scope: they state no number of their own, and a numeric copy would keep showing 0.50 after GL-15 and GL-16 change the cap. In GL-18, GRIL's own cap stays symbolic and Greenlight Re's becomes a BUCKET at 110% of the product of its surplus and the cap; the combined cap quotes the new "cumulative Investment Portfolio" sentence with the 0.70 from the definition as thresholdQuote.

## GL-17 conflict
GL-17 is a copy of the Second A&R LPA filed 2025-05-07 with unsigned signature blocks and only the 2021 dates. Its text does not call itself a copy, so it is AMENDED_AND_RESTATED, effective 2021-01-01 as stated. Compared with GL-14 it changes only GRIL's guidelines: single investment 7.5% to 10.0%, ten largest 40% to 50% of GRIL Surplus, and new GRIL hedge exclusions (currency hedges on non-U.S. dollar securities; other hedges up to 10% of gross exposure with GRIL CFO approval). No date is given for these changes; GL-18 repeats them. The copy still defines the Investment Cap as 0.50, although GL-15 (0.60) and GL-16 (0.70) amended it before the filing and GL-18's recital D confirms those amendments. Everything is recorded as stated. When compiled, GL-17 replaces GL-14 from 2021-01-01 for readers after 2025-05-07, so GRIL's looser limits are backdated to 2021, which nothing supports; the stale 0.50 cap is still overridden by GL-15 and GL-16 on their later dates.

## Compiler observation (not changed)
Compiling this key with `validTimeline` brings GL-11's cash floor back from 2020-07-01 to 2021-01-01 (changeReason EXPIRY) after GL-12 expires. When GL-12 displaces GL-11's temporary row, `ADDS_TEMPORARY` schedules that row to resume at GL-12's end, and `advanceTo` reopens it with `validTo` 9999-12-31 without checking that the row's own period (to 2019-12-31) has already ended. The key is not bent to avoid this.

## Key audit, 2026-12-17 (supersedes the calls above where they differ)
See `evals/key-audit.md`; the pre-audit file is `evals/gold-before-audit/greenlight-re__dme-advisors.json`.
- The bar on buying from or selling to DME-affiliated accounts and on principal transactions without Board consent is no longer a rule (convention C3: consents for conflicts and cross-trade procedures are not portfolio restrictions). Removed in GL-03, GL-05, GL-07, GL-08, GL-09, GL-14, GL-17 and GL-18.
- The Investment Cap rule (GL-14 to GL-18) and Greenlight Re's own 110% cap in GL-18 use subject ALL_INVESTMENTS instead of OTHER (convention C6); keys `BUCKET/ALL_INVESTMENTS/MAX` and `BUCKET/ALL_INVESTMENTS/MAX@greenlight-re`. Value, unit, denominator and quotes are unchanged, and the per-partner caps with no number of their own stay QUALITATIVE.
- Confirmed and kept: the CFTC Rule 4.13(a)(3) legend, the U.S. trade or business covenant, the liquidity bullets, the hedge-exclusion caps as BUCKET, MIN_DISTINCT on ISSUE and the CLIENT_SURPLUS denominators.
