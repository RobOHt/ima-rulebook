# Judgment calls: fgl-insurance__blackstone-isg-i

Written from `data/text/FG-0*.txt` and the corpus manifest draft only.

## Scope
- Encoded: every Schedule I / Schedule 1 restriction, plus body Section 9 (derivatives must follow the Company's derivative use plan).
- Not encoded: Iowa-law amendment undertakings (Schedule I preamble, Section 2(b)), Board Oversight, Item 8 FX Exposures (a Company undertaking), Form B reporting, Section 20(d)-(e) cross trade and agency cross permissions, the "statutory book value" measurement basis and the CLO carve-out (both kept in rule notes).

## Dates
- FG-01: only "dated as of November 30, 2017", used as effectiveFrom.
- FG-02: dated December 31, 2019, effective (retroactively) October 1, 2019. effectiveFrom = 2019-10-01.
- FG-04: letter dated March 10, 2023; fee schedules effective 12:01 a.m. Central, March 31, 2023. effectiveFrom = 2023-03-31, NO_GUIDELINE_CHANGE.

## Encoding choices
- Eligible Investments (i)-(xiv) form one ELIGIBILITY ALLOW_ONLY rule. The list is introduced by "including", and the binding bound is Iowa Code 511.8. FG-05's "comply with Section 511.8" uses the same key, with subjects [OTHER].
- "Commercial Mortgage Whole Loans 45%" carries no max/min word. It is read as a cap (LTE) with an unstated base.
- Foreign jurisdiction caps differ by tier and by country:
  - the AAA tier (5%) and the non-AAA tier (2%) are CONCENTRATION/COUNTRY, keys `#1` and `#2`;
  - the United Kingdom (4%) is BUCKET OTHER "United Kingdom".
- "No more than 3% ... in the currency of any foreign jurisdiction" rated below NAIC 1 is read as a per-currency cap (CONCENTRATION/CURRENCY). An aggregate reading is possible.
- Issuer-level limits share CONCENTRATION/ISSUER/MAX, with suffixes in document order:
  - (none) preferred stock 2%;
  - #2 common stock 0.5%;
  - #3 general 3% of admitted assets;
  - #4 RMBS/CMBS 5% per pool;
  - #5 miscellaneous bucket 3%;
  - #6 NAIC 3 1%;
  - #7 NAIC 4-6 0.5%;
  - #8 equipment trust 2% per corporation.
- Universe choices for issuer and parcel limits:
  - The NAIC 3 issuer tier uses universe NAIC_3_TO_6. This is consistent because the stricter NAIC 4-6 tier also applies.
  - The mortgage-loan per-parcel limit is CONCENTRATION/SINGLE_INVESTMENT on "of legal reserve" (denominator OTHER).
- Unlisted common stock (4%) uses PRIVATE_OR_RESTRICTED rather than COMMON_EQUITY, which would collide with the 10% unaffiliated common stock rule.
- Partnership interests (10%) use BUCKET OTHER. INVESTMENT_FUNDS would be broader than "partnership interests".
- Mezzanine loan details are shortened to "real estate mezzanine loans NAIC CM3/CM4". The full phrase slugs to the same 48-character key for CM3 and CM4.
- The repo/lending term ("terminate no later than one year from its inception") is PORTFOLIO_METRIC MAXIMUM_MATURITY ≤ 1 year on universe OTHER.
- The FG-01 Affiliated Fund ≥3% clause (30 days' notice and Commissioner non-disapproval) is QUALITATIVE. It sets no hard cap, so it is not a CONCENTRATION rule with approvalAbove.
- FG-05 sector caps:
  - Barclays Level 2 → CONCENTRATION/SECTOR (50%);
  - Barclays Level 3 → CONCENTRATION/INDUSTRY (15%). Its examples (Banking, Insurance, Electric...) are the industry level, and the two caps need distinct keys.
  - Both are measured on net admitted assets (ADMITTED_ASSETS).
- FG-05 "shall require prior written approval" items are three PROHIBIT rules, each with one subject: securities lending/repo/dollar rolls (OTHER), derivatives (DERIVATIVES) and basket investments (OTHER).
- FG-05 quality "should be at or above A3 or A-" is AVERAGE_QUALITY A- with method and policy UNSTATED.

## Key audit, 2026-12-17 (supersedes the calls above where they differ)
See `evals/key-audit.md`; the pre-audit file is `evals/gold-before-audit/fgl-insurance__blackstone-isg-i.json`.
- FG-01 to FG-03 Eligible Investments: subjects are now [OTHER] with Iowa Code 511.8 and the illustrative list in subjectDetail, the same encoding as FG-05 (conventions C4, C10).
- FG-01 Affiliated Fund clause: re-encoded from QUALITATIVE to `CONCENTRATION/SINGLE_INVESTMENT/MAX#2`, LT 3% of admitted assets per Affiliated Fund investment, with the notice and non-disapproval route in notes (convention C9).
- FG-05 prior-approval items: the three PROHIBIT rules now quote the whole item I.D provision, whose lead-in carries the restriction.
- Confirmed and kept: the derivative use plan rule, the Chapter 49 counterparty rule, preferred stock eligibility, unlisted common stock as PRIVATE_OR_RESTRICTED, mezzanine loans and the United Kingdom cap as BUCKET OTHER, RMBS/CMBS per pool as ISSUER, and the Level 3 cap as INDUSTRY.
