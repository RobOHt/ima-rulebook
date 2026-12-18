# Judgment calls: third-point-re__third-point-llc

Written from `data/text/TP-0*.txt` and the corpus manifest draft only.

## Scope
- Encoded:
  - every Exhibit A guideline (TP-01 to TP-05, TP-07) and the TP-08 Schedule I guidelines;
  - the recurring U.S. trade or business / USRPI clause (Section 4.1(e) or 6.1.2), as a MINOR QUALITATIVE rule;
  - two TP-08 body restrictions: securities lending only within agreed parameters (Section 3(a)(vi)), and no investment opposite an Other TP Account in a different part of a portfolio company's capital structure (Section 22(b)).
- Not encoded:
  - affiliated-transaction procedures: principal trades (TP-01 Section 4.3(e), the TP-02 Exhibit D disclosure, the UCC in Section 6.10/6.9), cross trades (TP-06 Section 18(d), TP-08 Section 22(e)) and nominee/risk-sharing arrangements;
  - the general covenant to follow the Guidelines, exigent-circumstance variations, notify/reduce and cure provisions, reporting, and guideline amendment processes.

## Dates
- TP-01: "Effective Date" means December 22, 2011.
- TP-02: made as of June 22, 2016, but "Effective Date" means December 22, 2016, and the Original Agreement continues until then. effectiveFrom = 2016-12-22.
- TP-03: executed July 31, 2018, "with effect beginning on August 31, 2018".
- TP-04: executed February 28, 2019, effective as of January 1, 2019 (retroactive; Section 13.15).
- TP-05: effective on "consummation of the Merger", which this document does not date. TP-07 defines it as February 26, 2021, so effectiveFrom = 2021-02-26. Section 4.1.3.6 (a 2020 allocation, not a guideline) is effective December 31, 2020.
- TP-06: effective as of the Effective Date defined in the Partnership Agreement (TP-05), so it is the same Merger date: 2021-02-26.
- TP-07: executed as a deed on February 23, 2022 and "shall hereafter govern the Partnership"; no other effective date. effectiveFrom = 2022-02-23.
- TP-08: dated as of February 23, 2022, the Amendment Effective Date.

## The 15% concentration limit
| Doc | groupBy | base (denominator) | multiplier |
|---|---|---|---|
| TP-01 | SINGLE_INVESTMENT | of the portfolio (ACCOUNT_VALUE) | none |
| TP-02 | ISSUER | of the portfolio (ACCOUNT_VALUE) | none |
| TP-03 | ISSUER | total long exposure (LONG_EXPOSURE) | Exposure Multiplier |
| TP-04 | ISSUER | Net Assets (NET_ASSETS) | Exposure Multiplier |
| TP-05, TP-07 | ISSUER | Net Assets (NET_ASSETS) | leverage factor |

The limit value stays "15". The multiplier is recorded in notes. The TP-01 to TP-02 change of groupBy changes the key.

## Encoding choices
- Net exposure is LEVERAGE NET_EXPOSURE with window {maxDays 10, outOfDays 30, TRADING}.
  - TP-01 says only "1.5 times net exposure", so its denominator is UNSTATED.
  - From TP-02 on, the denominator is NET_ASSETS ("net asset value").
- Leverage factor targets (TP-03 on) give two rules on the same quote:
  - LEVERAGE GROSS_EXPOSURE ≤ 1.5x for liquid securities, and ≤ 1x for illiquid securities and ABS (`#2`);
  - each can be raised only with consent: Board → Investment Committee (TP-05) → CIO (TP-07). In TP-07 the Company may also reset it.
  - The floor at Third Point Ultra's leverage factor is a separate QUALITATIVE rule.
- Pari passu mirroring is one QUALITATIVE rule per document, under a stable title. The Non-Parallel Investment approval is its exception process, not a separate rule.
- TP-01/TP-02 prohibitions are PROHIBIT rules, with their consent exceptions in notes:
  - Third Point Funds → AFFILIATED_FUNDS;
  - venture capital/private equity → PRIVATE_OR_RESTRICTED;
  - third-party funds → INVESTMENT_FUNDS.
  - TP-03 no longer states any of these three, so they end there.
- TP-08 rules carry accountScope "TPOC Portfolio". The guidelines govern only that account. Without the scope, the 10% issuer rule would share a key with the Partnership's 15% rule.
- TP-08 "optimized for a target AA rating level under the S&P ... capital adequacy model" is an optimization objective under S&P's capital model. It is not an average-rating floor and is not encoded. The operative principle is the 10-15% S&P capital charge (QUALITATIVE, AT_PURCHASE).

## Unresolved
- TP-06/TP-08 are a separate agreement (an IMA for assets outside the Partnership) from the LPA chain.
  - They are BASE and AMENDED_AND_RESTATED, so their guidelineEffect is REPLACES_ALL, as instructed.
  - A compile that treats the whole relationship as one agreement would let TP-06 (2021-02-26) and TP-08 (2022-02-23) end the Partnership's rules.

## Key audit, 2026-12-17 (supersedes the calls above where they differ)
See `evals/key-audit.md`; the pre-audit file is `evals/gold-before-audit/third-point-re__third-point-llc.json`.
- The leverage factor targets (1.5x for liquid securities, 1x for illiquid securities and ABS) are no longer rules (convention C1: a target is not a restriction). Both LEVERAGE rules are removed from TP-03, TP-04, TP-05 and TP-07. The floor at Third Point Ultra's leverage factor in the same sentence is a bound and stays.
- Confirmed and kept: the TP-08 capital charge principle (a binding Investment Principle, not a target), the exclusion of "target AA" and of cross trades, and the TP-08 PROHIBIT rules.
