# Answer key audit: dev split

Audited 2026-12-17, before tuning the extractor against `evals/gold/`. It follows Ode's practice: audit a key you did not write before tuning against it, sort every miss into fix the key, fix the judge, or noise, make removals harder than additions, and keep the original key with the changes tracked separately.

**Result.** The audit covered 145 dev cases: 99 missed gold rules, 3 extra extracted rules and 43 non-strict matched pairs. They split into 2 KEY_WRONG, 3 MATCHER_WRONG, 93 EXTRACTOR_WRONG and 47 CONVENTION. The key changed in 31 rules across the four dev files: 16 rules removed, 1 re-encoded, 11 subject changes and 3 quote fixes. Each change has an `audit:` entry in that file's `auditLog`. Dev detection recall went from 75.6% to 78.2%, strict recall from 65.0% to 67.2%, and as of rule recall from 78.3% to 79.6%. Both precisions moved down a little (detection 99.0% to 98.4%, strict 85.2% to 84.5%), because the extractor reports cross-trade consents that the key no longer counts as rules. Details are under "Dev numbers before and after".

## Protocol

1. **Scope.** Only the dev agreements in `packages/pipeline/src/evals/split.ts` were audited. That is 39 documents: SJ-01 to SJ-08, GL-01 to GL-18, FG-01 to FG-05 and TP-01 to TP-08.
   - No holdout document (AT-*, OB-*, WA-*) was opened: not its text, its extraction or its result entry. The helper scripts filtered by document id before reading anything.
   - The holdout gold files are untouched. `check-gold` read them only to print OK.
   - The rescore command scores every document, as instructed, but only its dev lines were displayed.
2. **Cases.** The cases came from `evals/results/claude-sonnet-5-5.json` as scored at 2026-12-18T04:00Z: every dev `missed`, every dev `extra` and every dev `matched` pair with `strict: false`. For each case I read the gold rule, the validated extraction (`data/validated/claude-sonnet-5-5/<docId>.json`) and the clause in `data/text/<docId>.txt`. I also checked how the same clause is keyed and extracted in the other dev documents, then put the case in one pile:
   - **KEY_WRONG:** the key misstates the text, so the key is fixed.
   - **MATCHER_WRONG:** the key and the extraction say the same thing, but the scorer did not pair them or marked a slot wrong. This is recorded only; the scorer is not edited.
   - **EXTRACTOR_WRONG:** the key is right under the text, the prompt and the conventions, and the extractor's reading cannot be defended. This covers a numeric limit missed or mis-encoded, a wrong measure, scope or kind, or a clause type the extractor reports in other dev documents but missed here (a recall failure).
   - **CONVENTION:** the case turns on whether a clause type counts, or which kind or subject encodes it. Either reading was defensible until the convention was written down, and the extractor never handles that clause type the convention's way in any dev document. The key was aligned to the convention: changed in 18 cases, kept as it was in 29. Under the broader reading of KEY_WRONG ("breaks the conventions"), the 18 key-changing cases would count as KEY_WRONG, giving KEY_WRONG 20 and CONVENTION 29.
3. **Removals.** A key rule was removed only when the text, read under a written convention, does not state a limit on the portfolio. The `auditLog` entry quotes the words that show this. Where I was unsure, the rule stayed: the CFTC legend, the Chapter 49 counterparty clause and the preferred stock conditions all stayed.
4. **Edits.** Every edit is in `evals/gold/<relationship>.json` with an `auditLog` entry `{ docId, change }`, whose change starts with `audit: ` and quotes the text. I saved each relationship's file right after its edits. A short addendum at the end of each `evals/gold/notes-*.md` points here. The original dev key files are kept unchanged in `evals/gold-before-audit/`.
5. **Checks.** `npx tsx packages/pipeline/src/evals/check-gold.ts evals/gold/*.json` passes for all seven files. Then `npx tsx packages/pipeline/src/evals/score.ts --model claude-sonnet-5-5` was rerun.

## Conventions

Each convention is applied to the whole dev key, not only to the audited cases. Each one should later go into `packages/pipeline/src/extract/prompt.ts`; the **Prompt** line says what to add.

### C1. Targets are not rules
- **Rule.** A target or objective is not a restriction, even when moving it needs someone's consent. Examples: "will generally target a 'leverage factor' of (a) one and one half times (1.5x) ... as determined by the General Partner in its sole discretion", or "optimized for a target AA rating level".
  - A bound in the same sentence is a restriction: "in no event lower than the leverage factor of Third Point Ultra Master Fund L.P.".
  - So is a limit listed among binding principles, even if worded "will seek to". The TP-08 capital charge of 10-15% is one: the principles are introduced by "shall not make any investments that would cause the TPOC Portfolio to be in violation of any of the following principles".
- **Applied.** Removed the 1.5x and 1x leverage factor rules from TP-03, TP-04, TP-05 and TP-07 (8 rules). Kept the Third Point Ultra floor (4 rules) and the TP-08 capital charge principle. "Target AA" was already not encoded.
- **Prompt.** Add "targets, objectives and optimization goals (for example 'will target a leverage factor of 1.5x', 'target AA') are not restrictions; a bound stated alongside them is" to the not-restrictions list.

### C2. "Each of" means one rule per entity
- **Rule.** A restriction stated for "each of" several named accounts or entities, or for "each Partner", is one rule per entity. Its `accountScope` is the short name the text defines ("Greenlight Re", "GRIL"), and the rules share one quote.
- **Applied.** The key already did this for the GL-11 and GL-12 cash floor and the GL-14 and GL-17 per-partner Investment Portfolio caps. Searching every dev text for "each of" found no other restriction of this form. FG-05's "within each legal entity" has a single party, so it gets no scope.
- **Prompt.** Add this to the `accountScope` bullet, with the example "not less than 50% of the Investment Portfolio of each of A and B" giving two rules.

### C3. Which qualitative clauses are restrictions
- **Include** any clause, wherever it appears (guidelines, body, legend), that limits what the account may hold, buy or do with its assets:
  - Permitted lists and eligibility conditions: closed grants of authority (C10), statutory eligibility such as Iowa Code 511.8, and conditional permissions such as "may invest in preferred shares ... that are either rated NAIC 1-2 or ...".
  - Purpose or use limits: "Derivatives may be used in hedging transactions", repo and lending "for the purpose of bridging short term funding gaps", and derivatives "in accordance with the Company's derivative use plan".
  - Tax-status covenants that bar classes of assets, even under an efforts standard: no U.S. trade or business, no U.S. real property interests.
  - Liquidity requirements, and pari passu mirroring of another fund.
  - Per-asset requirements: LTV, security, collateral.
  - Named regulatory limit sets incorporated by reference: Iowa Chapter 49 counterparty limits, and limits "communicated ... by the CIO".
  - Position limits stated in a legend: "AT ALL TIMES EITHER ... WILL NOT EXCEED 5% ... OR ... 100% ...".
  - Account-type rules that rule out margin: "custodied in cash-only account".
- **Exclude** procedures and terms that do not limit the portfolio:
  - Reporting, monitoring and periodic reviews.
  - Consents for conflicts: cross trades, principal trades and other transactions with affiliated counterparties. These govern who the account trades with, and a missing consent is cured by ratification.
  - Custody mechanics, general duties to follow the guidelines or comply with law, and guideline amendment processes.
  - Cure, notice and approval mechanics; these are provisions.
  - Measurement bases (currency hedges excluded from leverage), fees and definitions.
  - Targets (C1).
  - Covenants about the client's own interest in the vehicle: pledges, transfers, and how much of its assets the client commits.
- **Applied.** Removed the cross-trade and principal-transaction consent rule from GL-03, GL-05, GL-07, GL-08, GL-09, GL-14, GL-17 and GL-18 (8 rules). The TP and FG keys already excluded cross trades. Confirmed and kept:
  - CFTC legend (GL-09, GL-14, GL-17, GL-18).
  - U.S. trade or business covenant (8 GL and 6 TP documents).
  - Liquidity bullets.
  - Derivative use plan (FG-01, FG-02, FG-03, FG-05).
  - Chapter 49 and preferred stock conditions (FG-01 to FG-03).
  - SJ cash-only account (SJ-01 to SJ-04).
  - TP-08 securities lending parameters and the CIO-communicated limits.
- **Prompt.** Replace the one-line "Not restrictions" list with these two lists.

### C4. Equivalent limits get one encoding
- **Rule.** The same limit gets the same kind, subject and unit in every document. An amendment that only restates a defined number keeps the rule's key.
- **Applied.**
  - **Greenlight Investment Cap, GL-14 to GL-18.**
    - The combined cap is one unscoped BUCKET on ALL_INVESTMENTS against CLIENT_SURPLUS ("GLRE Surplus"), at the Investment Cap as written: 0.5, 0.6 or 0.7 MULTIPLE. It quotes the "Additional Investment Ratio" definition. In GL-18 it quotes the explicit "cumulative Investment Portfolio" sentence instead, with the definition's 0.70 as thresholdQuote.
    - A per-partner cap that refers to "the Investment Cap" with no number of its own is QUALITATIVE per partner (GL-14 and GL-17 for both partners, GL-18 for GRIL). GL-15 and GL-16 change the number only in the definition, so a numeric per-partner copy would go stale.
    - A per-partner cap with its own number is a BUCKET at that number against the product: GL-18 Greenlight Re, 110% of Greenlight Re Surplus times the Investment Cap.
    - Six subjects changed (C6).
  - **Iowa Code 511.8 eligibility.** FG-01 to FG-03 and FG-05 are now all ALLOW_ONLY [OTHER] (C10). Three subjects changed.
  - **Non-exchange-traded or unlisted common stock.** SJ-05, SJ-06 and FG-01 to FG-03 now all use PRIVATE_OR_RESTRICTED. Two subjects changed.
  - **Approval-gated limits** follow C9. One rule re-encoded.
- **Prompt.** Add a sentence telling the extractor to encode a defined multiplier that sizes the portfolio the same way in every document that states or amends it (see guidance E10).

### C5. Kind for clauses without a number
- **Rule.**
  - Prohibition wording ("no", "shall not", "will not", "is prohibited", "shall require prior approval") is ELIGIBILITY PROHIBIT, one rule per category. Use the vocabulary subject, or OTHER with a subjectDetail.
  - A clause that narrows one category to a sub-type ("common stock investments shall be limited to exchange-traded common equities") is a PROHIBIT of the excluded part.
  - ALLOW_ONLY is only for the full list of what a whole account, or a named sub-account, may hold.
  - QUALITATIVE is for use or purpose conditions, state-dependent tests ("No new investments ... shall be made when ... exceed ..."), and requirements that are neither a prohibition nor a list.
  - A restriction with a number uses a numeric kind. It is QUALITATIVE only when the number is a condition on each asset or transaction that no kind can express (LTV no greater than 90, cash at least 100% of market value), or when two tests are alternatives (the CFTC legend).
- **Applied.** Confirmed the PROHIBIT rules in SJ-05, SJ-06, TP-08 (two) and FG-05 (three), the QUALITATIVE purpose rules in FG, and the numeric hedge-exclusion caps in GL. There were no kind changes apart from C9.
- **Prompt.** Add to the ELIGIBILITY and QUALITATIVE bullets.

### C6. Subject and measure vocabulary
- **Rule.**
  - Indebtedness for borrowed money, margin leverage and net margin balances are BORROWINGS.
  - "Gross long exposure", or the value of assets held excluding cash, is LONG_EXPOSURE. GROSS_EXPOSURE is long plus short; NET_EXPOSURE is long minus short.
  - A cap on the size of the whole portfolio against an outside figure is a BUCKET on ALL_INVESTMENTS, with the text's defined term in subjectDetail.
  - Unlisted, non-exchange-traded or private securities are PRIVATE_OR_RESTRICTED, with the asset type in subjectDetail.
  - Real-estate-secured loans (mortgage and mezzanine loans) are OTHER. REAL_ESTATE is owned property.
  - A cap on one named country, currency, issuer or sector is a BUCKET for that category, not a CONCENTRATION, which would cap every group.
  - OTHER is only for categories nothing fits.
- **Applied.**
  - Investment Cap subject changed from OTHER to ALL_INVESTMENTS in GL-14 to GL-18, plus the GL-18 Greenlight Re cap (6 rules).
  - SJ-05 and SJ-06 subject changed from OTHER to PRIVATE_OR_RESTRICTED (2 rules).
  - Confirmed: FG mezzanine loans as OTHER, the United Kingdom cap as BUCKET, unlisted common stock as PRIVATE_OR_RESTRICTED, GL BORROWINGS and LONG_EXPOSURE.
- **Prompt.** Add to VOCABULARY and to the LEVERAGE bullet.

### C7. groupBy follows the noun the text counts or caps
- **Rule.**
  - "Securities" is ISSUE.
  - "Investment" or "position" is SINGLE_INVESTMENT.
  - "Issuer", "entity" or "corporation" is ISSUER.
  - A securitization "pool of assets" that the text treats as an issuer ("per single issuer (or pool of assets, in the case of ABS)") is ISSUER.
  - The finer of two sector levels (Barclays Level 3) is INDUSTRY; the coarser (Level 2) is SECTOR.
- **Applied.** Confirmed, no change.
- **Prompt.** Add to the CONCENTRATION and MIN_DISTINCT bullets.

### C8. Denominators
- **Rule.**
  - A capital figure of the client or its parent that sits outside the account (surplus or shareholders' equity: GLRE Surplus, Greenlight Re Surplus, GRIL Surplus) is CLIENT_SURPLUS.
  - "Net admitted assets" is ADMITTED_ASSETS.
  - A defined term that names the managed portfolio is ACCOUNT_VALUE.
- **Applied.** Confirmed, no change.
- **Prompt.** Extend the denominator bullet.

### C9. Approval-gated limits
- **Rule.** A limit or prohibition that applies unless someone approves (a board, committee, CIO, the client, or a regulator's non-disapproval) is encoded as the limit or prohibition itself, with the approval route in notes. `approvalAbove` is used only when a higher hard level is stated, and then value is the highest level allowed with approval.
- **Applied.** FG-01's Affiliated Fund clause ("Any investment in an Affiliated Fund equal to or in excess of three percent of the Company’s admitted assets shall require ... the non-disapproval of the Commissioner") was QUALITATIVE. It is now `CONCENTRATION/SINGLE_INVESTMENT/MAX#2`: per investment, universe AFFILIATED_FUNDS, LT 3% of ADMITTED_ASSETS. Confirmed: the TP-01 and TP-02 consent prohibitions, the TP-08 principles and prohibitions, the FG-05 prior-approval items, and the SJ `approvalAbove` rules.
- **Prompt.** Add next to the `approvalAbove` text.

### C10. Grants of authority and statutory eligibility
- **Rule.**
  - A grant of trading authority that names a closed list of instruments, with no catch-all, is ELIGIBILITY ALLOW_ONLY with those subjects.
  - An open-ended grant is not a rule. Examples: "other securities or investment instruments of every name and nature", "other investments, assets or property selected by the Investment Manager".
  - A requirement that investments be permitted by, or comply with, a named statute section is ALLOW_ONLY [OTHER], with the statute in subjectDetail. A list introduced by "including" is only illustrative and goes in subjectDetail, not subjects.
- **Applied.** FG-01, FG-02 and FG-03 Eligible Investments subjects changed to [OTHER] (3 rules). Kept the SJ-01 and SJ-04 closed grants ("any bond, other fixed-income securities or cash equivalent securities or shares of mutual funds"). The open grants in SJ-06 Section 2(a), FG Section 2(a)(i), TP-06 and TP-08 stay non-rules.
- **Prompt.** Add to "WHAT COUNTS AS A RESTRICTION".

### C11. A quote must contain the words that state the restriction
- **Rule.** For a lead-in followed by a list ("the following types of investment shall require prior written approval from the Company: i. ... ii. ... iii. ..."), quote the lead-in and the list together. All the rules the list produces share that quote.
- **Applied.** FG-05 item I.D (3 rules; KEY_WRONG).
- **Prompt.** Add to QUOTES.

## Key changes

All changes are in the `auditLog` of each file (27 entries). The originals are in `evals/gold-before-audit/`.

| File | Document | Change | Basis |
|---|---|---|---|
| greenlight-re__dme-advisors | GL-03, 05, 07, 08, 09, 14, 17, 18 | removed `QUALITATIVE/no-affiliated-cross-trades-or-principal-transact` (8) | C3 |
| greenlight-re__dme-advisors | GL-14, 15, 16, 17, 18 | Investment Cap subject OTHER -> ALL_INVESTMENTS; key `BUCKET/ALL_INVESTMENTS/MAX` (5) | C4, C6 |
| greenlight-re__dme-advisors | GL-18 | Greenlight Re 110% cap subject OTHER -> ALL_INVESTMENTS; key `BUCKET/ALL_INVESTMENTS/MAX@greenlight-re` (1) | C4, C6 |
| third-point-re__third-point-llc | TP-03, 04, 05, 07 | removed `LEVERAGE/GROSS_EXPOSURE/MAX` and `#2`, the leverage factor targets (8) | C1 |
| fgl-insurance__blackstone-isg-i | FG-01, 02, 03 | Eligible Investments subjects -> [OTHER], statute and illustrative list in subjectDetail (3) | C4, C10 |
| fgl-insurance__blackstone-isg-i | FG-01 | Affiliated Fund clause QUALITATIVE -> `CONCENTRATION/SINGLE_INVESTMENT/MAX#2`, LT 3% of admitted assets (1) | C9 |
| fgl-insurance__blackstone-isg-i | FG-05 | three PROHIBIT rules quote the whole item I.D, not the list item (3) | C11, KEY_WRONG |
| st-joe__fairholme | SJ-05, SJ-06 | exchange-traded common stock prohibition subject OTHER -> PRIVATE_OR_RESTRICTED; key `ELIGIBILITY/PROHIBIT/PRIVATE_OR_RESTRICTED` (2) | C4, C6 |

Notes inside the key were updated to match: the GL-03, GL-07, GL-08 and TP-03 document notes, and the notes of each changed rule. Dev gold rules went from 406 to 390.

## Pile counts

| Pile | Cases | Missed | Extra | Non-strict |
|---|---|---|---|---|
| KEY_WRONG | 2 | 1 | 1 | 0 |
| MATCHER_WRONG | 3 | 1 | 0 | 2 |
| EXTRACTOR_WRONG | 93 | 66 | 1 | 26 |
| CONVENTION | 47 (key changed 18, kept 29) | 31 | 1 | 15 |
| Total | 145 | 99 | 3 | 43 |

No case was left as noise. The 93 EXTRACTOR_WRONG cases fall into these groups:

| Group | Cases |
|---|---|
| Recurring GL and TP guidelines missed in some documents but reported in others: liquidity, the U.S. trade or business covenant, pari passu, the "no new long exposure" test, the leverage factor floor | 34 |
| Numbers in the wrong kind: QUALITATIVE, ABSOLUTE_AMOUNT in PERCENT, LEVERAGE for an exclusion cap, or a candidate without its limit | 12 |
| Wrong leverage measure (BORROWINGS or LONG_EXPOSURE expected) | 10 |
| GRIL's whole exhibit in GL-14, which the extraction skipped after the first exhibit | 9 |
| FG per-asset clauses reported in other FG documents but missed here | 5 |
| Merged or dropped restrictions | 5 |
| "Each of" or "each Partner" without one rule per entity | 5 |
| Investment Cap rules not reported | 4 |
| Pool groupBy | 3 |
| Single-country cap as CONCENTRATION | 2 |
| FG-05 approval list merged into one rule | 2 |
| Category narrowing as ALLOW_ONLY | 1 |
| Client pledge covenant | 1 |

## Audited cases

The table uses the keys as they were scored before the audit. The pile column follows the protocol above; "key changed" or "key kept" says what the audit did to the key.

| # | Doc | Case | Gold or extracted rule (keys as scored before the audit) | Pile | Reason |
|---|---|---|---|---|---|
| 1 | FG-01 | missed | gold `QUALITATIVE/derivatives-only-under-the-company-s-derivative-` | CONVENTION | C3, key kept. Body Section 9 ties derivatives to the plan: "as are permitted pursuant to the Investment Guidelines and in accordance with the Company’s derivative use plan". Never extracted (0 of 4 documents). |
| 2 | FG-01 | missed | gold `ELIGIBILITY/ALLOW_ONLY` | CONVENTION | C10, key changed (subjects [OTHER]). "to the extent permitted by Section 511.8 of the Iowa Insurance Code ..., including as described below": statute bound, list illustrative. Grant-of-authority form never extracted. |
| 3 | FG-01 | missed | gold `QUALITATIVE/first-lien-ltv-no-greater-than-90` | EXTRACTOR_WRONG | "First lien LTV must be no greater than 90" is a per-loan limit in the guidelines; the extractor reports it in FG-03. |
| 4 | FG-01 | missed | gold `QUALITATIVE/second-lien-at-most-70-of-equity-above-first-mor` | EXTRACTOR_WRONG | "Second lien cannot exceed 70% of the amount by which the FMV of the property exceeds ..."; reported in FG-02 and FG-03. |
| 5 | FG-01 | missed | gold `QUALITATIVE/preferred-stock-and-hybrid-eligibility` | CONVENTION | C3, key kept. "The Company may invest in preferred shares and hybrid securities ... that are either rated NAIC 1-2 or ..." admits preferreds only on conditions. Never extracted (0 of 3). |
| 6 | FG-01 | missed | gold `BUCKET/OTHER:united-kingdom/MAX` | EXTRACTOR_WRONG | "Note: Investments in securities of the United Kingdom may not exceed 4%." sits in the quote of the extracted 2% rule but was dropped (one rule per restriction). |
| 7 | FG-01 | missed | gold `QUALITATIVE/repo-securities-lending-and-dollar-rolls-only-to` | EXTRACTOR_WRONG | "... may be utilized for the purpose of bridging short term funding gaps" is a purpose restriction; elsewhere the extractor folds it into the term rule's statement. |
| 8 | FG-01 | missed | gold `QUALITATIVE/dollar-roll-cash-at-least-100-of-market-value` | EXTRACTOR_WRONG | "cash received by the Company must equal at least 100% of the market value of the securities transferred"; reported in FG-02 and FG-03. |
| 9 | FG-01 | missed | gold `QUALITATIVE/derivatives-for-hedging-only` | EXTRACTOR_WRONG | "Derivatives may be used in hedging transactions." (hedging only); reported as QUALITATIVE in FG-03. |
| 10 | FG-01 | missed | gold `QUALITATIVE/counterparty-exposure-per-iowa-chapter-49` | CONVENTION | C3, key kept. "Counterparty exposure limits in hedging transactions are to be calculated in accordance with Chapter 49 of the Iowa Insurance Regulations": a named regulatory limit set incorporated by reference. Never extracted (0 of 3). |
| 11 | FG-01 | missed | gold `QUALITATIVE/equipment-trust-obligations-secured-by-transport` | EXTRACTOR_WRONG | "Must be secured by transportation equipment used in whole or in part in the U.S. or Canada."; reported in FG-02 and FG-03. |
| 12 | FG-01 | nonstrict | gold `BUCKET/PRIVATE_OR_RESTRICTED/MAX` / extracted `BUCKET/COMMON_EQUITY/MAX#2` (wrong: subject,key) | CONVENTION | C6, key kept. "common stock that is not listed on a foreign or U.S. securities exchange": the bucket is defined by not being listed, so PRIVATE_OR_RESTRICTED (detail names common stock), not COMMON_EQUITY#2. |
| 13 | FG-01 | nonstrict | gold `CONCENTRATION/ISSUER/MAX#4` / extracted `CONCENTRATION/ISSUE/MAX` (wrong: subject,key) | EXTRACTOR_WRONG | C7. "5% of admitted assets per pool of assets"; the general limit equates pool and issuer ("per single issuer (or pool of assets, in the case of ABS)"), so ISSUER, not ISSUE. |
| 14 | FG-01 | nonstrict | gold `PORTFOLIO_METRIC/MAXIMUM_MATURITY/MAX` / extracted `QUALITATIVE/reverse-repo-etc-term` (wrong: kind,subject,value,cmp,unit,key) | EXTRACTOR_WRONG | C5. "Any transaction must terminate no later than one year from its inception." is a numeric term limit (MAXIMUM_MATURITY 1 YEARS); the extractor made it QUALITATIVE. |
| 15 | FG-01 | nonstrict | gold `QUALITATIVE/affiliated-fund-investments-of-3-or-more-need-co` / extracted `BUCKET/AFFILIATED_FUNDS/MAX` (wrong: kind,subject,key) | CONVENTION | C9, key changed (QUALITATIVE -> CONCENTRATION per investment, LT 3% of admitted assets, approval in notes). Residual extractor error: "Any investment in an Affiliated Fund" is per investment, not an aggregate BUCKET. |
| 16 | FG-02 | missed | gold `QUALITATIVE/derivatives-only-under-the-company-s-derivative-` | CONVENTION | C3, key kept. Derivative use plan clause (Section 9), as FG-01. |
| 17 | FG-02 | missed | gold `QUALITATIVE/first-lien-ltv-no-greater-than-90` | EXTRACTOR_WRONG | First lien LTV merged into the second-lien rule's statement ("First lien LTV no greater than 90; second lien ..."); one rule per restriction. |
| 18 | FG-02 | missed | gold `QUALITATIVE/preferred-stock-and-hybrid-eligibility` | CONVENTION | C3, key kept. Preferred and hybrid eligibility conditions, as FG-01. |
| 19 | FG-02 | missed | gold `QUALITATIVE/repo-securities-lending-and-dollar-rolls-only-to` | EXTRACTOR_WRONG | Purpose restriction merged into the term rule (statement "... and be used to bridge short-term funding gaps", quote of the term sentence). |
| 20 | FG-02 | missed | gold `QUALITATIVE/derivatives-for-hedging-only` | MATCHER_WRONG | The extracted rule quotes exactly "Derivatives may be used in hedging transactions." but the matcher gave it to the 511.8 rule on the shared key ELIGIBILITY/ALLOW_ONLY. Secondary E: ALLOW_ONLY [DERIVATIVES] is the wrong kind (C5). |
| 21 | FG-02 | missed | gold `QUALITATIVE/counterparty-exposure-per-iowa-chapter-49` | CONVENTION | C3, key kept. Chapter 49 counterparty limits, as FG-01. |
| 22 | FG-02 | nonstrict | gold `ELIGIBILITY/ALLOW_ONLY` / extracted `ELIGIBILITY/ALLOW_ONLY` (wrong: subject) | MATCHER_WRONG | Paired on the generic key ELIGIBILITY/ALLOW_ONLY with no span overlap (the extraction is the hedging-only sentence). The 511.8 clause itself was not extracted (C10; key subjects changed to [OTHER]). |
| 23 | FG-02 | nonstrict | gold `BUCKET/PRIVATE_OR_RESTRICTED/MAX` / extracted `BUCKET/COMMON_EQUITY/MAX#2` (wrong: subject,key) | CONVENTION | C6, key kept. Unlisted common stock is PRIVATE_OR_RESTRICTED, as FG-01. |
| 24 | FG-02 | nonstrict | gold `CONCENTRATION/ISSUER/MAX#4` / extracted `CONCENTRATION/ISSUE/MAX` (wrong: subject,key) | EXTRACTOR_WRONG | C7. RMBS/CMBS per pool is ISSUER, as FG-01. |
| 25 | FG-02 | nonstrict | gold `BUCKET/OTHER:real-estate-mezzanine-loans-naic-cm3/MAX` / extracted `BUCKET/REAL_ESTATE/MAX#2` (wrong: subject,key) | CONVENTION | C6, key kept. "real estate mezzanine loans classified as NAIC CM3" are loans, not owned real estate (REAL_ESTATE); the extractor itself used OTHER in FG-01. |
| 26 | FG-02 | nonstrict | gold `BUCKET/OTHER:real-estate-mezzanine-loans-naic-cm4/MAX` / extracted `BUCKET/REAL_ESTATE/MAX#3` (wrong: subject,key) | CONVENTION | C6, key kept. Mezzanine loans NAIC CM4, as the CM3 row. |
| 27 | FG-02 | nonstrict | gold `BUCKET/OTHER:united-kingdom/MAX` / extracted `CONCENTRATION/COUNTRY/MAX#3` (wrong: kind,subject,key) | EXTRACTOR_WRONG | C6. "Investments in securities of the United Kingdom may not exceed 4%" caps one named country (BUCKET); CONCENTRATION/COUNTRY would cap every country at 4%. |
| 28 | FG-02 | nonstrict | gold `PORTFOLIO_METRIC/MAXIMUM_MATURITY/MAX` / extracted `QUALITATIVE/repo-lending-term-limit` (wrong: kind,subject,value,cmp,unit,key) | EXTRACTOR_WRONG | C5. One-year term limit made QUALITATIVE, as FG-01. |
| 29 | FG-03 | missed | gold `QUALITATIVE/derivatives-only-under-the-company-s-derivative-` | CONVENTION | C3, key kept. Derivative use plan clause, as FG-01. |
| 30 | FG-03 | missed | gold `ELIGIBILITY/ALLOW_ONLY` | CONVENTION | C10, key changed (subjects [OTHER]). 511.8 authority clause, as FG-01. |
| 31 | FG-03 | missed | gold `QUALITATIVE/preferred-stock-and-hybrid-eligibility` | CONVENTION | C3, key kept. Preferred and hybrid eligibility, as FG-01. |
| 32 | FG-03 | missed | gold `QUALITATIVE/repo-securities-lending-and-dollar-rolls-only-to` | EXTRACTOR_WRONG | Purpose restriction for repo, securities lending and dollar rolls not reported, as FG-01. |
| 33 | FG-03 | missed | gold `QUALITATIVE/counterparty-exposure-per-iowa-chapter-49` | CONVENTION | C3, key kept. Chapter 49 counterparty limits, as FG-01. |
| 34 | FG-03 | nonstrict | gold `BUCKET/PRIVATE_OR_RESTRICTED/MAX` / extracted `BUCKET/COMMON_EQUITY/MAX#2` (wrong: subject,key) | CONVENTION | C6, key kept. Unlisted common stock is PRIVATE_OR_RESTRICTED, as FG-01. |
| 35 | FG-03 | nonstrict | gold `CONCENTRATION/ISSUER/MAX#4` / extracted `CONCENTRATION/ISSUE/MAX` (wrong: subject,key) | EXTRACTOR_WRONG | C7. RMBS/CMBS per pool is ISSUER, as FG-01. |
| 36 | FG-03 | nonstrict | gold `BUCKET/OTHER:real-estate-mezzanine-loans-naic-cm3/MAX` / extracted `BUCKET/REAL_ESTATE/MAX#2` (wrong: subject,key) | CONVENTION | C6, key kept. Mezzanine loans are OTHER, as FG-02. |
| 37 | FG-03 | nonstrict | gold `BUCKET/OTHER:real-estate-mezzanine-loans-naic-cm4/MAX` / extracted `BUCKET/REAL_ESTATE/MAX#3` (wrong: subject,key) | CONVENTION | C6, key kept. Mezzanine loans are OTHER, as FG-02. |
| 38 | FG-03 | nonstrict | gold `BUCKET/OTHER:united-kingdom/MAX` / extracted `CONCENTRATION/COUNTRY/MAX#3` (wrong: kind,subject,key) | EXTRACTOR_WRONG | C6. United Kingdom 4% is a BUCKET for one country, as FG-02. |
| 39 | FG-03 | nonstrict | gold `PORTFOLIO_METRIC/MAXIMUM_MATURITY/MAX` / extracted `QUALITATIVE/repo-transaction-term` (wrong: kind,subject,value,cmp,unit,key) | EXTRACTOR_WRONG | C5. One-year term limit made QUALITATIVE, as FG-01. |
| 40 | FG-05 | missed | gold `QUALITATIVE/derivatives-only-under-the-company-s-derivative-` | CONVENTION | C3, key kept. Derivative use plan clause, as FG-01. |
| 41 | FG-05 | missed | gold `ELIGIBILITY/PROHIBIT/OTHER:securities-lending-repurchase-reverse-repurchase` | KEY_WRONG | Gold quote was the list item alone ("Securities lending, repurchase, reverse repurchase, and dollar roll transactions (as contemplated by ...)"), which does not state the restriction; widened to the whole item I.D. Now pairs with the extracted rule. |
| 42 | FG-05 | missed | gold `ELIGIBILITY/PROHIBIT/DERIVATIVES` | EXTRACTOR_WRONG | Key quote widened as for the previous row, but still missed: the extractor merged the three prior-approval items into one QUALITATIVE rule; each item is its own PROHIBIT rule (C5, C9). |
| 43 | FG-05 | missed | gold `ELIGIBILITY/PROHIBIT/OTHER:investments-not-explicitly-authorized-under-the-` | EXTRACTOR_WRONG | As the previous row (basket investments item): merged into one QUALITATIVE rule. |
| 44 | FG-05 | extra | extracted `QUALITATIVE/prior-written-approval-for-certain-investments` | KEY_WRONG | Extra only because the gold quotes missed the lead-in it quotes ("the following types of investment shall require prior written approval from the Company"); pairs after the quote fix. Secondary E: one QUALITATIVE for three prohibitions. |
| 45 | FG-05 | nonstrict | gold `CONCENTRATION/INDUSTRY/MAX` / extracted `CONCENTRATION/SECTOR/MAX#2` (wrong: subject,denominator,key) | CONVENTION | C7, key kept. "Barclays Sector Class 3 or Level 3 ... (i.e. Banking, Basic Industry, Insurance, Electric ...)" is the finer level: INDUSTRY (Level 2 is SECTOR). C8: "net admitted assets" is ADMITTED_ASSETS, not OTHER. |
| 46 | FG-05 | nonstrict | gold `ELIGIBILITY/ALLOW_ONLY` / extracted `QUALITATIVE/iowa-code-511-8-compliance` (wrong: kind,subject,key) | CONVENTION | C10, key kept. "The Investment Manager shall ensure that all investments made on behalf of the Company comply with Section 511.8 of the Iowa Code." is ALLOW_ONLY [OTHER], not QUALITATIVE. |
| 47 | GL-01 | nonstrict | gold `LEVERAGE/BORROWINGS/WITHIN_30/MAX` / extracted `LEVERAGE/NET_EXPOSURE/WITHIN_30/MAX` (wrong: subject,key) | EXTRACTOR_WRONG | C6. "up to 20% net margin leverage for periods of less than 30 days" follows "indebtedness for borrowed money, including net margin balances": BORROWINGS, not NET_EXPOSURE. |
| 48 | GL-03 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-safe-harbor-assets-n` | EXTRACTOR_WRONG | C3. "DME shall use commercially reasonable efforts to avoid ... investing in any asset that (i) does not qualify for the trading safe harbor ..."; the extractor reports this covenant in GL-05, GL-07 and GL-17. |
| 49 | GL-03 | missed | gold `QUALITATIVE/no-affiliated-cross-trades-or-principal-transact` | CONVENTION | C3, key changed (removed). "DME shall not, without the prior written consent of the Board, purchase ... any Asset from, or sell ... any Asset to, DME or any Managed Account": a conflict consent, curable by ratification. |
| 50 | GL-05 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@greenlight-re` | EXTRACTOR_WRONG | "Assets will be invested in such fashion that Greenlight Re has a reasonable expectation that it can meet any of its liabilities as they become due."; reported in GL-01, GL-03, GL-06, GL-07. |
| 51 | GL-05 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@gril` | EXTRACTOR_WRONG | Same liquidity bullet in the GRIL exhibit (C2: one rule per account). |
| 52 | GL-05 | extra | extracted `QUALITATIVE/pledge-limited-to-percentage-interest` | EXTRACTOR_WRONG | C3. "Each of Greenlight Re and GRIL agrees not to pledge more than its percentage interest in any Assets." is a client covenant on financing its own interest (Transfers section), not a limit on the portfolio. |
| 53 | GL-05 | nonstrict | gold `LEVERAGE/BORROWINGS/WITHIN_30/MAX@greenlight-re` / extracted `LEVERAGE/NET_EXPOSURE/WITHIN_30/MAX@greenlight-re` (wrong: subject,key) | EXTRACTOR_WRONG | C6. Net margin leverage is BORROWINGS, as GL-01. |
| 54 | GL-05 | nonstrict | gold `MIN_DISTINCT/ISSUE@gril` / extracted `MIN_DISTINCT/SINGLE_INVESTMENT@gril` (wrong: subject,key) | CONVENTION | C7, key kept. "a minimum of 50 debt or equity securities" counts securities (ISSUE); the extractor itself uses ISSUE for this sentence in GL-07 to GL-18. |
| 55 | GL-05 | nonstrict | gold `LEVERAGE/BORROWINGS/WITHIN_30/MAX@gril` / extracted `LEVERAGE/NET_EXPOSURE/WITHIN_30/MAX@gril` (wrong: subject,key) | EXTRACTOR_WRONG | C6. Net margin leverage is BORROWINGS, as GL-01 (GRIL). |
| 56 | GL-08 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@greenlight-re` | EXTRACTOR_WRONG | Liquidity bullet (Greenlight Re exhibit) not reported. |
| 57 | GL-08 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@gril` | EXTRACTOR_WRONG | Liquidity bullet (GRIL exhibit) not reported. |
| 58 | GL-08 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-safe-harbor-assets-n` | EXTRACTOR_WRONG | U.S. trade or business covenant not reported, as GL-03. |
| 59 | GL-08 | missed | gold `QUALITATIVE/no-affiliated-cross-trades-or-principal-transact` | CONVENTION | C3, key changed (removed). Cross-trade and principal-transaction consent ("... or (ii) cause the venture to enter into any transaction that would constitute a 'principal transaction' ..."). |
| 60 | GL-08 | nonstrict | gold `LEVERAGE/BORROWINGS/WITHIN_30/MAX@gril` / extracted `LEVERAGE/NET_EXPOSURE/WITHIN_30/MAX@gril` (wrong: subject,key) | EXTRACTOR_WRONG | C6. Net margin leverage is BORROWINGS (GRIL). |
| 61 | GL-08 | nonstrict | gold `BUCKET/OTHER:secondary-risk-reducing-investments-excluded-fro/MAX@greenlight-re` / extracted `QUALITATIVE/greenlight-re-cap-on-indebtedness-excluded-from-@greenlight-re` (wrong: kind,subject,value,cmp,unit,denominator,key) | EXTRACTOR_WRONG | C5. "no more than 10% of indebtedness may be excluded from leverage calculations" is a numeric cap: BUCKET (OTHER subject and denominator), not QUALITATIVE. |
| 62 | GL-09 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@greenlight-re` | EXTRACTOR_WRONG | Liquidity bullet (Greenlight Re exhibit) not reported. |
| 63 | GL-09 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@gril` | EXTRACTOR_WRONG | Liquidity bullet (GRIL exhibit) not reported. |
| 64 | GL-09 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-safe-harbor-assets-n` | EXTRACTOR_WRONG | U.S. trade or business covenant (Section 4.1(a)) not reported. |
| 65 | GL-09 | missed | gold `QUALITATIVE/no-affiliated-cross-trades-or-principal-transact` | CONVENTION | C3, key changed (removed). "the Partnership shall not, without the prior written consent of the applicable Board, either (i) purchase any Asset from the General Partner ..." (Certain Transactions). |
| 66 | GL-09 | missed | gold `QUALITATIVE/cftc-rule-4-13-a-3-de-minimis-commodity-interest` | CONVENTION | C3, key kept. Cover legend: "AT ALL TIMES EITHER (A) ... WILL NOT EXCEED 5% OF THE LIQUIDATION VALUE ...; OR (B) ... WILL NOT EXCEED 100% ..." limits commodity interest positions. Never extracted (0 of 4). |
| 67 | GL-09 | nonstrict | gold `BUCKET/OTHER:secondary-risk-reducing-investments-excluded-fro/MAX@greenlight-re` / extracted `LEVERAGE/BORROWINGS/MAX@greenlight-re#2` (wrong: kind,subject,denominator,key) | EXTRACTOR_WRONG | C5, C6. The hedge-exclusion cap was made LEVERAGE BORROWINGS <= 10%, a second borrowing limit the text does not state ("no more than 10% of indebtedness may be excluded from leverage calculations"). |
| 68 | GL-11 | missed | gold `BUCKET/CASH_AND_EQUIVALENTS/MIN@gril` | EXTRACTOR_WRONG | C2. "not less than 50% of the Investment Portfolio of each of Greenlight Re and GRIL shall be held in cash": one rule per partner; the single unscoped rule matched Greenlight Re only. |
| 69 | GL-12 | missed | gold `BUCKET/CASH_AND_EQUIVALENTS/MIN@gril` | EXTRACTOR_WRONG | C2. Same "each of Greenlight Re and GRIL" cash floor, extended to June 30, 2020. |
| 70 | GL-13 | nonstrict | gold `LEVERAGE/LONG_EXPOSURE/MAX` / extracted `LEVERAGE/GROSS_EXPOSURE/MAX` (wrong: subject,denominator,key) | EXTRACTOR_WRONG | C6. "Deployed GLRE Investment Portfolio" means "the value of the gross long exposure (delta adjusted ...)": LONG_EXPOSURE, not GROSS_EXPOSURE. C8: GLRE Surplus is CLIENT_SURPLUS. |
| 71 | GL-14 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@greenlight-re` | EXTRACTOR_WRONG | Liquidity bullet (Greenlight Re exhibit) not reported. |
| 72 | GL-14 | missed | gold `BUCKET/OTHER:secondary-risk-reducing-investments-excluded-fro/MAX@greenlight-re` | EXTRACTOR_WRONG | C5. "no more than 10% of gross exposure may be excluded from leverage calculations": the extractor's ABSOLUTE_AMOUNT candidate had no limit and was disqualified. |
| 73 | GL-14 | missed | gold `BUCKET/OTHER:debt-or-equity-securities-including-swaps-of-pub/MIN@gril` | EXTRACTOR_WRONG | Exhibit 4.1(c)-2 (GRIL Guidelines) not extracted at all: the run returned six rules, all from the Greenlight Re exhibit. 80% composition (GRIL). |
| 74 | GL-14 | missed | gold `BUCKET/PRIVATE_OR_RESTRICTED/MAX@gril` | EXTRACTOR_WRONG | GRIL exhibit skipped: "No more than 10% of GRIL Surplus ... will be held in private equity securities." |
| 75 | GL-14 | missed | gold `CONCENTRATION/SINGLE_INVESTMENT/MAX@gril` | EXTRACTOR_WRONG | GRIL exhibit skipped: "no single investment in its Investment Portfolio will constitute more than 7.5% of GRIL Surplus". |
| 76 | GL-14 | missed | gold `TOP_N/SINGLE_INVESTMENT/10@gril` | EXTRACTOR_WRONG | GRIL exhibit skipped: "the 10 largest investments shall not constitute greater than 40% of GRIL Surplus". |
| 77 | GL-14 | missed | gold `MIN_DISTINCT/ISSUE@gril` | EXTRACTOR_WRONG | GRIL exhibit skipped: "a minimum of 50 debt or equity securities". |
| 78 | GL-14 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@gril` | EXTRACTOR_WRONG | GRIL exhibit skipped: liquidity bullet. |
| 79 | GL-14 | missed | gold `ELIGIBILITY/PROHIBIT/DERIVATIVES@gril` | EXTRACTOR_WRONG | GRIL exhibit skipped: "The sale of credit default swaps is prohibited." |
| 80 | GL-14 | missed | gold `QUALITATIVE/no-new-long-exposure-while-assets-exceed-the-inv@gril` | EXTRACTOR_WRONG | GRIL exhibit skipped: "No new investments to increase net long exposure shall be made when GRIL’s pro rata share of Assets ... exceed its Investment Portfolio." |
| 81 | GL-14 | missed | gold `LEVERAGE/LONG_EXPOSURE/MAX@gril` | EXTRACTOR_WRONG | GRIL exhibit skipped: "GRIL’s pro rata share of Assets (excluding cash equivalents) may not exceed 110% of its Investment Portfolio." |
| 82 | GL-14 | missed | gold `BUCKET/OTHER:combined-investment-portfolio-of-greenlight-re-a/MAX` | EXTRACTOR_WRONG | Investment Cap not reported: "the numerator is the product of (a) 0.50 (the “Investment Cap”) multiplied by (b) the GLRE Surplus". Key subject changed to ALL_INVESTMENTS (C4, C6). |
| 83 | GL-14 | missed | gold `QUALITATIVE/investment-portfolio-within-own-surplus-times-th@greenlight-re` | EXTRACTOR_WRONG | C2, C4. "The Investment Portfolio of each Partner will not exceed the product of (a) such Partner’s surplus ... multiplied by (b) the Investment Cap": one QUALITATIVE rule per partner (no number of its own). |
| 84 | GL-14 | missed | gold `QUALITATIVE/investment-portfolio-within-own-surplus-times-th@gril` | EXTRACTOR_WRONG | C2, C4. Same "each Partner" cap for GRIL. |
| 85 | GL-14 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-safe-harbor-assets-n` | EXTRACTOR_WRONG | U.S. trade or business covenant not reported. |
| 86 | GL-14 | missed | gold `QUALITATIVE/no-affiliated-cross-trades-or-principal-transact` | CONVENTION | C3, key changed (removed). Cross-trade and principal-transaction consent, curable by Board ratification. |
| 87 | GL-14 | missed | gold `QUALITATIVE/cftc-rule-4-13-a-3-de-minimis-commodity-interest` | CONVENTION | C3, key kept. CFTC Rule 4.13(a)(3) legend, as GL-09. |
| 88 | GL-14 | nonstrict | gold `LEVERAGE/LONG_EXPOSURE/MAX@greenlight-re` / extracted `LEVERAGE/GROSS_EXPOSURE/MAX@greenlight-re` (wrong: subject,key) | EXTRACTOR_WRONG | C6. "pro rata share of Assets (excluding cash equivalents) may not exceed 110%"; "Assets" means "the assets ... of the Partnership", so LONG_EXPOSURE, not GROSS_EXPOSURE. |
| 89 | GL-15 | nonstrict | gold `BUCKET/OTHER:combined-investment-portfolio-of-greenlight-re-a/MAX` / extracted `BUCKET/ALL_INVESTMENTS/MAX` (wrong: subject,key) | CONVENTION | C4, C6, key changed (subject OTHER -> ALL_INVESTMENTS). The cap sizes the whole combined Investment Portfolio ("0.60 (the “Investment Cap”) multiplied by (b) the GLRE Surplus"); now strict. |
| 90 | GL-16 | nonstrict | gold `BUCKET/OTHER:combined-investment-portfolio-of-greenlight-re-a/MAX` / extracted `BUCKET/ALL_INVESTMENTS/MAX` (wrong: subject,value,unit,key) | MATCHER_WRONG | 0.70 MULTIPLE of GLRE Surplus (gold) and 70 PERCENT of GLRE Surplus (extracted) are the same limit; the scorer marks value and unit wrong. Subject difference fixed by C6 (key changed). |
| 91 | GL-17 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@greenlight-re` | EXTRACTOR_WRONG | Liquidity bullet (Greenlight Re exhibit) not reported. |
| 92 | GL-17 | missed | gold `QUALITATIVE/no-new-long-exposure-while-assets-exceed-the-inv@greenlight-re` | EXTRACTOR_WRONG | "No new investments to increase net long exposure shall be made when Greenlight Re’s pro rata share of Assets ... exceed its Investment Portfolio."; reported in GL-14. |
| 93 | GL-17 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@gril` | EXTRACTOR_WRONG | Liquidity bullet (GRIL exhibit) not reported. |
| 94 | GL-17 | missed | gold `QUALITATIVE/no-new-long-exposure-while-assets-exceed-the-inv@gril` | EXTRACTOR_WRONG | GRIL "no new investments to increase net long exposure" test not reported. |
| 95 | GL-17 | missed | gold `BUCKET/OTHER:combined-investment-portfolio-of-greenlight-re-a/MAX` | EXTRACTOR_WRONG | Investment Cap (0.50 in this copy) not reported; key subject changed to ALL_INVESTMENTS (C4, C6). |
| 96 | GL-17 | missed | gold `QUALITATIVE/investment-portfolio-within-own-surplus-times-th@gril` | EXTRACTOR_WRONG | C2. "The Investment Portfolio of each Partner will not exceed ...": the extractor gave one unscoped rule, so GRIL's has no partner. |
| 97 | GL-17 | missed | gold `QUALITATIVE/cftc-rule-4-13-a-3-de-minimis-commodity-interest` | CONVENTION | C3, key kept. CFTC Rule 4.13(a)(3) legend, as GL-09. |
| 98 | GL-17 | nonstrict | gold `LEVERAGE/LONG_EXPOSURE/MAX@greenlight-re` / extracted `LEVERAGE/GROSS_EXPOSURE/MAX@greenlight-re` (wrong: subject,key) | EXTRACTOR_WRONG | C6. Pro rata Assets cap is LONG_EXPOSURE (Greenlight Re), as GL-14. |
| 99 | GL-17 | nonstrict | gold `LEVERAGE/LONG_EXPOSURE/MAX@gril` / extracted `LEVERAGE/GROSS_EXPOSURE/MAX@gril` (wrong: subject,key) | EXTRACTOR_WRONG | C6. Pro rata Assets cap is LONG_EXPOSURE (GRIL), as GL-14. |
| 100 | GL-17 | nonstrict | gold `BUCKET/OTHER:secondary-risk-reducing-investments-excluded-fro/MAX@greenlight-re` / extracted `QUALITATIVE/greenlight-re-hedge-exclusion-from-leverage-capp@greenlight-re` (wrong: kind,subject,value,cmp,unit,denominator,key) | EXTRACTOR_WRONG | C5. "no more than 10% of gross exposure may be excluded from leverage calculations" is a numeric cap made QUALITATIVE. |
| 101 | GL-17 | nonstrict | gold `BUCKET/OTHER:secondary-risk-reducing-investments-excluded-fro/MAX@gril` / extracted `QUALITATIVE/gril-hedge-exclusion-from-leverage-capped-at-10-@gril` (wrong: kind,subject,value,cmp,unit,denominator,key) | EXTRACTOR_WRONG | C5. Same hedge-exclusion cap in the GRIL exhibit made QUALITATIVE. |
| 102 | GL-17 | nonstrict | gold `QUALITATIVE/investment-portfolio-within-own-surplus-times-th@greenlight-re` / extracted `ABSOLUTE_AMOUNT/ALL_INVESTMENTS` (wrong: kind,subject,key) | EXTRACTOR_WRONG | C2, C4, C5. "each Partner" cap "multiplied by (b) the Investment Cap" became one unscoped ABSOLUTE_AMOUNT at 50 PERCENT; ABSOLUTE_AMOUNT is for USD and the sentence states no number of its own. |
| 103 | GL-18 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@greenlight-re` | EXTRACTOR_WRONG | Liquidity bullet (Greenlight Re exhibit) not reported. |
| 104 | GL-18 | missed | gold `QUALITATIVE/no-new-long-exposure-while-assets-exceed-the-inv@greenlight-re` | EXTRACTOR_WRONG | "No new investments to increase net long exposure" test (Greenlight Re) not reported. |
| 105 | GL-18 | missed | gold `QUALITATIVE/liquidity-to-meet-liabilities-as-they-become-due@gril` | EXTRACTOR_WRONG | Liquidity bullet (GRIL exhibit) not reported. |
| 106 | GL-18 | missed | gold `QUALITATIVE/no-new-long-exposure-while-assets-exceed-the-inv@gril` | EXTRACTOR_WRONG | "No new investments to increase net long exposure" test (GRIL) not reported. |
| 107 | GL-18 | missed | gold `BUCKET/OTHER:combined-investment-portfolio-of-greenlight-re-a/MAX` | EXTRACTOR_WRONG | "The cumulative Investment Portfolio of GRIL and Greenlight Re will not exceed the product of (a) GLRE Surplus multiplied by (b) the Investment Cap." not reported; key subject changed (C4, C6). |
| 108 | GL-18 | missed | gold `QUALITATIVE/investment-portfolio-within-own-surplus-times-th@gril` | EXTRACTOR_WRONG | "The Investment Portfolio of GRIL will not exceed the product of (a) GRIL Surplus multiplied by (b) the Investment Cap": the candidate was an ABSOLUTE_AMOUNT with no limit, disqualified. |
| 109 | GL-18 | missed | gold `BUCKET/OTHER:investment-portfolio-of-greenlight-re-investment/MAX@greenlight-re` | EXTRACTOR_WRONG | "The Investment Portfolio of Greenlight Re will not exceed 110% of the product of ..." not reported; key subject changed to ALL_INVESTMENTS (C4, C6). |
| 110 | GL-18 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-safe-harbor-assets-n` | EXTRACTOR_WRONG | U.S. trade or business covenant not reported. |
| 111 | GL-18 | missed | gold `QUALITATIVE/no-affiliated-cross-trades-or-principal-transact` | CONVENTION | C3, key changed (removed). Cross-trade and principal-transaction consent. |
| 112 | GL-18 | missed | gold `QUALITATIVE/cftc-rule-4-13-a-3-de-minimis-commodity-interest` | CONVENTION | C3, key kept. CFTC Rule 4.13(a)(3) legend, as GL-09. |
| 113 | GL-18 | nonstrict | gold `LEVERAGE/LONG_EXPOSURE/MAX@greenlight-re` / extracted `LEVERAGE/GROSS_EXPOSURE/MAX@greenlight-re` (wrong: subject,key) | EXTRACTOR_WRONG | C6. Pro rata Assets cap is LONG_EXPOSURE (Greenlight Re). |
| 114 | GL-18 | nonstrict | gold `LEVERAGE/LONG_EXPOSURE/MAX@gril` / extracted `LEVERAGE/GROSS_EXPOSURE/MAX@gril` (wrong: subject,key) | EXTRACTOR_WRONG | C6. Pro rata Assets cap is LONG_EXPOSURE (GRIL). |
| 115 | GL-18 | nonstrict | gold `BUCKET/OTHER:secondary-risk-reducing-investments-excluded-fro/MAX@greenlight-re` / extracted `QUALITATIVE/greenlight-re-hedge-exclusion-cap@greenlight-re` (wrong: kind,subject,value,cmp,unit,denominator,key) | EXTRACTOR_WRONG | C5. Hedge-exclusion cap (10% of gross exposure) made QUALITATIVE (Greenlight Re). |
| 116 | GL-18 | nonstrict | gold `BUCKET/OTHER:secondary-risk-reducing-investments-excluded-fro/MAX@gril` / extracted `QUALITATIVE/gril-hedge-exclusion-cap@gril` (wrong: kind,subject,value,cmp,unit,denominator,key) | EXTRACTOR_WRONG | C5. Hedge-exclusion cap made QUALITATIVE (GRIL). |
| 117 | SJ-01 | missed | gold `ELIGIBILITY/ALLOW_ONLY` | CONVENTION | C10, key kept. Authority "to buy, sell, exchange, convert, liquidate or otherwise trade in any bond, other fixed-income securities or cash equivalent securities or shares of mutual funds (other than a fund advised by Manager)" is a closed list. Never extracted (0 of 2). |
| 118 | SJ-04 | missed | gold `ELIGIBILITY/ALLOW_ONLY` | CONVENTION | C10, key kept. Same closed grant of authority (Section 2(b)(ii)), "bond, other fixed-income securities or cash equivalent securities or mutual funds". |
| 119 | SJ-05 | nonstrict | gold `ELIGIBILITY/PROHIBIT/OTHER:common-stock-that-is-not-exchange-traded` / extracted `ELIGIBILITY/ALLOW_ONLY` (wrong: subject,key) | EXTRACTOR_WRONG | C5. An unscoped ALLOW_ONLY [COMMON_EQUITY] says the account may hold only common stock; "common stock investments shall be limited to exchange-traded common equities" narrows one category (PROHIBIT). Key subject aligned to PRIVATE_OR_RESTRICTED (C4, C6). |
| 120 | SJ-06 | nonstrict | gold `ELIGIBILITY/PROHIBIT/OTHER:common-stock-that-is-not-exchange-traded` / extracted `QUALITATIVE/common-stock-limited-to-exchange-traded` (wrong: kind,subject,key) | CONVENTION | C5, key kind kept, subject aligned to PRIVATE_OR_RESTRICTED (C4, C6). The narrowing is a prohibition of non-exchange-traded common stock; QUALITATIVE was the extractor's alternative. |
| 121 | TP-01 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-and-u-s-real-propert` | EXTRACTOR_WRONG | C3. "Third Point shall use commercially reasonable efforts to avoid ... investing in any asset that (i) does not qualify for the trading safe harbor ..."; the same covenant is extracted in other agreements. |
| 122 | TP-01 | missed | gold `QUALITATIVE/pari-passu-with-third-point-funds` | EXTRACTOR_WRONG | "Third Point shall acquire and dispose of investments for the Joint Venture on a pari passu basis ... with the investment decisions made for the Third Point Funds"; reported in TP-04. |
| 123 | TP-02 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-and-u-s-real-propert` | EXTRACTOR_WRONG | U.S. trade or business covenant not reported. |
| 124 | TP-02 | missed | gold `QUALITATIVE/pari-passu-with-third-point-funds` | EXTRACTOR_WRONG | Pari passu guideline not reported. |
| 125 | TP-03 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-and-u-s-real-propert` | EXTRACTOR_WRONG | U.S. trade or business covenant (Section 6.1.2(a)) not reported. |
| 126 | TP-03 | missed | gold `QUALITATIVE/pari-passu-with-third-point-funds` | EXTRACTOR_WRONG | "the Partnership shall generally acquire and dispose of investments on a pari passu basis with the Offshore Master Fund" not reported. |
| 127 | TP-03 | missed | gold `LEVERAGE/GROSS_EXPOSURE/MAX` | CONVENTION | C1, key changed (removed). "The General Partner will generally target a “leverage factor” of (a) one and one half times (1.5x) ... as determined by the General Partner in its sole discretion" is a target. |
| 128 | TP-03 | missed | gold `LEVERAGE/GROSS_EXPOSURE/MAX#2` | CONVENTION | C1, key changed (removed). The 1x target for illiquid securities and ABS in the same sentence. |
| 129 | TP-04 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-and-u-s-real-propert` | EXTRACTOR_WRONG | U.S. trade or business covenant not reported. |
| 130 | TP-04 | missed | gold `LEVERAGE/GROSS_EXPOSURE/MAX` | CONVENTION | C1, key changed (removed). "shall generally target a “leverage factor” of ... (1.5x)". |
| 131 | TP-04 | missed | gold `LEVERAGE/GROSS_EXPOSURE/MAX#2` | CONVENTION | C1, key changed (removed). 1x target. |
| 132 | TP-04 | missed | gold `QUALITATIVE/leverage-factor-not-below-third-point-ultra` | EXTRACTOR_WRONG | "in no event lower than the leverage factor of Third Point Ultra Master Fund L.P. without the prior written consent of the Board" is a bound (kept under C1); reported in TP-03. |
| 133 | TP-05 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-and-u-s-real-propert` | EXTRACTOR_WRONG | U.S. trade or business covenant not reported. |
| 134 | TP-05 | missed | gold `QUALITATIVE/pari-passu-with-third-point-funds` | EXTRACTOR_WRONG | Pari passu guideline not reported. |
| 135 | TP-05 | missed | gold `LEVERAGE/GROSS_EXPOSURE/MAX` | CONVENTION | C1, key changed (removed). 1.5x leverage factor target. |
| 136 | TP-05 | missed | gold `LEVERAGE/GROSS_EXPOSURE/MAX#2` | CONVENTION | C1, key changed (removed). 1x leverage factor target. |
| 137 | TP-05 | missed | gold `QUALITATIVE/leverage-factor-not-below-third-point-ultra` | EXTRACTOR_WRONG | Floor at Third Point Ultra's leverage factor (liquid securities, Investment Committee consent) not reported. |
| 138 | TP-07 | missed | gold `QUALITATIVE/avoid-u-s-trade-or-business-and-u-s-real-propert` | EXTRACTOR_WRONG | U.S. trade or business covenant (Section 6.1.2.1) not reported. |
| 139 | TP-07 | missed | gold `QUALITATIVE/pari-passu-with-third-point-funds` | EXTRACTOR_WRONG | Pari passu guideline not reported. |
| 140 | TP-07 | missed | gold `LEVERAGE/GROSS_EXPOSURE/MAX` | CONVENTION | C1, key changed (removed). 1.5x leverage factor target (the Company may also reset it). |
| 141 | TP-07 | missed | gold `LEVERAGE/GROSS_EXPOSURE/MAX#2` | CONVENTION | C1, key changed (removed). 1x leverage factor target. |
| 142 | TP-07 | missed | gold `QUALITATIVE/leverage-factor-not-below-third-point-ultra` | EXTRACTOR_WRONG | Floor at Third Point Ultra's leverage factor (CIO consent) not reported. |
| 143 | TP-08 | extra | extracted `QUALITATIVE/cross-trades-require-approval` | CONVENTION | C3, key kept (already excluded). "the TPOC Portfolio may, with the prior written approval of the Company in respect of each transaction, purchase securities from or sell securities to Other TP Accounts" is a cross-trade procedure. |
| 144 | TP-08 | nonstrict | gold `ELIGIBILITY/PROHIBIT/OTHER:investments-in-a-portfolio-company-where-an-othe@tpoc-portfolio` / extracted `QUALITATIVE/no-investment-in-different-part-of-capital-struc` (wrong: kind,subject,key) | CONVENTION | C5, key kept. "shall not cause the TPOC Portfolio to make an investment in a portfolio company if an Other TP Account already owns ... a different part of the capital structure" prohibits a screenable category: PROHIBIT OTHER. |
| 145 | TP-08 | nonstrict | gold `ELIGIBILITY/PROHIBIT/OTHER:subscription-based-or-asset-based-credit-facilit@tpoc-portfolio` / extracted `QUALITATIVE/no-credit-facility-leverage-without-approval` (wrong: kind,subject,key) | CONVENTION | C5, key kept. "will not otherwise cause the TPOC Portfolio to utilize any subscription-based credit facilities, asset-based credit facilities ... without the prior approval of the Company": PROHIBIT OTHER with the approval in notes (C9). |

## Extractor guidance (EXTRACTOR_WRONG)

These are general rules for the prompt. Case numbers refer to the table above.

- **E1. Complete coverage.** Extract every guidelines exhibit or schedule in full, including second and later exhibits for other accounts or partners. When each account has its own exhibit, report each exhibit's rules with that account's scope, even when the wording repeats another exhibit word for word. (50, 51, 56, 57, 62, 63, 71, 73-81, 91, 93, 103, 105)
- **E2. Recurring qualitative guidelines.** These are rules in every document where they appear:
  - liquidity requirements ("invested in such fashion that ... can meet any of its liabilities as they become due");
  - pari passu mirroring of another fund;
  - conditional tests ("no new investments ... shall be made when ...");
  - floors relative to another fund's leverage;
  - covenants that bar classes of assets for tax status (U.S. trade or business, U.S. real property interests), including efforts-standard covenants in the body of the agreement.

  (48, 58, 64, 85, 92, 94, 104, 106, 110, 121-126, 129, 132-134, 137-139, 142)
- **E3. One rule per restriction.** A sentence or bullet that states two restrictions gives two rules: a term limit and a purpose limit, a first-lien and a second-lien limit, or a tiered cap followed by a country note. Never fold one restriction into another rule's statement, and never drop a restriction because its words sit inside another rule's quote. (6, 7, 17, 19, 32)
- **E4. A stated number needs a numeric kind.**
  - A share of a base is a BUCKET, with OTHER subject and denominator plus details when nothing else fits.
  - A maximum term is PORTFOLIO_METRIC MAXIMUM_MATURITY.
  - Do not make it QUALITATIVE.
  - Do not use ABSOLUTE_AMOUNT for a percentage; it is for USD.
  - Do not turn a cap on what may be excluded from a leverage test into a second LEVERAGE limit.
  - Do not return a numeric rule without its limit.

  (14, 28, 39, 61, 67, 72, 100-102, 108, 115, 116)
- **E5. Leverage measures.** Indebtedness, borrowed money, margin leverage and net margin balances are BORROWINGS. "Gross long exposure", or the value of assets held excluding cash, is LONG_EXPOSURE. GROSS_EXPOSURE is long plus short; NET_EXPOSURE is long minus short. (47, 53, 55, 60, 70, 88, 98, 99, 113, 114)
- **E6. ALLOW_ONLY is for whole accounts only.** Use it only for the complete list of what a whole account, or a named sub-account, may hold. A clause that narrows one category is a PROHIBIT of the excluded part. A purpose condition such as hedging only is QUALITATIVE. (20, 119)
- **E7. A named single group is a BUCKET.** A cap on one named country, currency, issuer or sector is a BUCKET for that category, with the name in subjectDetail. CONCENTRATION would cap every group at that level. (27, 38)
- **E8. groupBy follows the text's noun.** A securitization "pool of assets" that the text treats as an issuer is ISSUER. "Securities" is ISSUE. "Investment" is SINGLE_INVESTMENT. A threshold on "any investment in" a fund applies per investment, not to an aggregate bucket. (13, 15, 24, 35)
- **E9. One rule per named entity.** "Each of A and B" and "each Partner" give one rule per named entity, with `accountScope` set to its short name and a shared quote. Never return one unscoped rule for them. (68, 69, 83, 84, 96, 102)
- **E10. A defined multiplier that sizes the portfolio is a cap.** An example is a ratio definition whose numerator is a stated multiplier times the client's surplus.
  - Report it as a BUCKET on ALL_INVESTMENTS, with denominator CLIENT_SURPLUS and the value as written (MULTIPLE when written as a multiplier), in every document that states or amends it.
  - Per-entity caps that only refer to the defined multiplier are QUALITATIVE per entity.
  - A per-entity cap with its own number uses that number.

  (82, 95, 107, 109, 83, 84, 96, 108)
- **E11. A client's own interest is not the portfolio.** Covenants about the client's interest in the vehicle, such as pledging or transferring it, are not restrictions on the managed portfolio. (52)
- **E12. Lead-in lists.** A lead-in that applies one restriction to a list ("the following types of investment shall require prior written approval: i. ... ii. ... iii. ...") gives one PROHIBIT rule per item. Quote the lead-in together with the list. (42-44)
- **E13. Exclude conflict procedures.** Consents for buying from or selling to affiliated accounts, cross trades and principal transactions are procedures, not restrictions; do not report them. (143, and the three extras created by the C3 removals)

## Matcher recommendations (MATCHER_WRONG)

The scorer was not edited. These are recommendations only.

- **M1. Do not pair on key alone without span overlap** (cases 20 and 22, FG-02).
  - What happened: the extracted rule quotes exactly the gold sentence "Derivatives may be used in hedging transactions.". But `matchDocument` gives a key match 4 points against overlap at most 1, so the rule went to the Iowa 511.8 rule, whose quote is elsewhere and which shares only the generic key `ELIGIBILITY/ALLOW_ONLY`. The hedging-only gold rule then counted as missed.
  - Fix: match in two passes. First pair candidates whose spans overlap (or are adjacent), then allow key-only pairs among the rules still unpaired. Alternatively, require overlap or proximity for key-only candidates whose key is generic: `ELIGIBILITY/ALLOW_ONLY`, unsuffixed `QUALITATIVE/...` slugs, or `#n` keys.
  - Effect: the pairing becomes right; the counts do not change.
- **M2. Normalize equivalent units** (case 90, GL-16).
  - What happened: 0.70 MULTIPLE of GLRE Surplus (gold) and 70 PERCENT of GLRE Surplus (extracted) are the same limit, but `sameNumber` and the unit check mark both value and unit wrong.
  - Fix: before comparing, convert MULTIPLE to PERCENT (x times 100) when both sides have the same denominator, or at least for BUCKET and LEVERAGE.
  - Effect: GL-16 becomes strict, so dev strict recall goes to 67.4% and strict precision to 84.8%.
- **M3. Robustness: treat a list and its lead-in as one clause.** For overlap, count a lead-in sentence that ends with ":" and the list items that follow it as one span. Then a quote of the lead-in pairs with quotes of the items. The KEY_WRONG fix in FG-05 removes the current failure, but another key could quote the items again.
- **Observations, not pile cases.**
  - `accountScope` is not part of `strict`. An unscoped extraction counted as strict against a scoped gold rule in GL-06, GL-11 and GL-12; consider a scope slot.
  - Identical sentences in two exhibits ground to the first occurrence for both gold and extraction (the GL-17 and GL-18 hedge caps). So the span cannot tell which exhibit a rule came from; only the key's scope can.

## Dev numbers before and after

Both rows use the same extraction; only the key changed. The "before" row is the score handed over for the audit; I recomputed its counts from the saved result.

| Dev split (39 documents) | Before | After |
|---|---|---|
| Gold rules / extracted rules | 406 / 310 | 390 / 310 |
| Matched / strict / missed / extra | 307 / 264 / 99 / 3 | 305 / 262 / 85 / 5 |
| Detection recall / precision | 75.6% / 99.0% | **78.2% / 98.4%** |
| Strict recall / precision | 65.0% / 85.2% | **67.2% / 84.5%** |
| As of: rules right at probe dates, recall / precision | 78.3% / 88.0% | **79.6% / 88.3%** |
| As of: probes exact (172 probes) | 32.6% | 41.3% |
| Effective date right | 92.3% | 92.3% |

As of exact by agreement is unchanged except third-point__partnership, which went from 37.5% to 100%. The leverage factor targets were its only difference.

Why the numbers moved:
- 16 gold rules are gone: 8 targets, which the extractor had not reported, and 8 cross-trade consents, which it had reported in only 3 documents.
- Matched pairs fell by 2. The 3 cross-trade pairs became extras, and the FG-05 lead-in rule now pairs with one gold rule.
- Strict pairs fell by 2. The 3 cross-trade pairs were lost, and GL-15 became strict.
- Extras rose from 3 to 5: the 3 cross-trade rules the extractor reports became extras, and the FG-05 extra now pairs. That is why detection precision fell. Adding the C3 exclusions to the prompt should remove these extras, and the TP-08 cross-trade and GL-05 pledge extras too.

## Left as is

- **GL-17 conflict and compiler observation.** These are recorded in `notes-greenlight-re__dme-advisors.md` and are outside this audit. Document dates and guideline effects were not part of the case list.
- **CFTC Rule 4.13(a)(3) legend.** It is kept as a MINOR QUALITATIVE rule. It is phrased as the General Partner's expectation ("EXPECTS TO QUALIFY ... ON THE BASIS THAT ... AT ALL TIMES ..."), not a covenant. But it states a limit on positions that holds at all times, so under "when unsure, leave the key rule in" it stays.
- **FG-01 Affiliated Fund rule.** It now carries a hard number (below 3% without the Commissioner's non-disapproval). The approval route is only in notes, as for other approval-gated limits.
