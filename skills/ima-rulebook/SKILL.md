---
name: ima-rulebook
description: Answers questions about investment management agreement (IMA) mandates from the IMA Rulebook MCP tools, which hold effective dated rules compiled from 51 SEC filed agreements, amendments, restatements and side letters (St. Joe and Fairholme, Fidelity & Guaranty Life and Blackstone, Athene and Apollo, Greenlight Re and DME, Third Point, OneBeacon, Watford Re). Use when asked what an investment guideline, limit or restriction was on a date, what changed between dates or replaced a rule, what a clause says, what the public record showed at a time, or whether a portfolio complies. Cites the instrument and verbatim clause for every rule it states.
---

# Answering mandate questions with the IMA Rulebook tools

The tools (`mcp__ima-rulebook__*`) read rules compiled from real SEC filings. Each rule carries the instrument that states it and the exact words of its clause. Your answer is only as good as those citations: state nothing about a mandate that a tool result does not show.

## 1. Identify the agreement

- Call `list_agreements` unless the id is already known. Ids look like `st-joe__fcm`.
- Match the client and the manager. Some clients have more than one agreement: St. Joe has one with Fairholme Capital Management (`st-joe__fcm`) and one with Fairholme Trust Company (`st-joe__ftc`). Pick the one the question names and say which you used; if the question fits both, answer for both or ask.
- If the client or manager is not in the list, say the corpus does not cover it. Do not answer from general knowledge.

## 2. Pin down the date

- "On D" or "as of D" means `asOf: D`. Rules are in force on a closed open period: a rule `since` D governs D, and `endsOn` is the first day it no longer applies.
- For a relative date ("a year before the cash floor ended", "the quarter after the restatement"), first find the anchor: `search_rules` with a few words of the rule, then read its `since` or `endsOn` (or use `rule_history` / `compare_dates`). Compute the date and state the arithmetic in the answer.
- Then call `get_rulebook` for that date and read every rule that bears on the question, not just the first match.

## 3. In force on D versus as the record stood on T

Two different questions, two different calls:

- **What governed the account on D?** `get_rulebook {asOf: D}`. This uses every filing, including ones filed later that took effect earlier.
- **What did the public record show on T?** `get_rulebook {asOf: D, knownAt: T}`. Only instruments filed with the SEC on or before T count. Amendments are often filed after they take effect (Fidelity & Guaranty's 2019 restatement took effect 2019-10-01 and was filed 2020-01-03), so the two answers can differ.

When the user's wording is ambiguous ("what did they know in November 2019"), say which question you answered. When `get_rulebook` returns `currentKnowledge`, the two views differ; mention it.

## 4. Find what changed or what replaced a rule

- `compare_dates {from, to}` lists rules added, removed and changed between two dates, each with instrument and quote.
- `rule_history {ruleKey}` gives every version of one rule key and any superseded beliefs.
- A rule can be replaced by a different rule rather than a new version of itself, for instance when a restatement or amendment ends the earlier restrictions and substitutes others under different keys. Look at both what was removed and what was added on the change date, and quote the amending instrument's own words about the earlier restrictions when `get_clause` shows them.

## 5. Cite every rule you state

For each rule in the answer give:

- the instrument: id, title, effective date and filing date, and its SEC exhibit URL (from `instruments` in the result);
- the verbatim clause in quotation marks, exactly as `quote` returns it.

Use the plain English `description` to explain, but the quote is authoritative. When the quote is a table row or fragment (for example `... | 0% | 15%***`), call `get_clause` with the rule's `clause` offsets to read the surrounding text, such as the footnote that defines the approval level or the base of a percentage, and quote that too.

## 6. Portfolio questions

Use `check_portfolio {agreementId, asOf}` with the synthetic snapshot for that date (dates are in `list_agreements`), or pass the user's own `portfolio` (money as integer cent strings) and, if it covers one named account, `account`.

- Report each relevant status: PASS, FAIL, APPROVAL_REQUIRED (above an approval level, inside the hard limit), NOT_EVALUABLE (give the reason: a missing figure, a base or category the text leaves undefined, a qualitative term), OUT_OF_SCOPE (the rule governs another account).
- Pass on the measured value, limit, headroom and the holdings behind the result, and every assumption the engine lists. In particular, a rule tested at purchase is a breach only if a purchase caused the failure; a snapshot cannot show that.
- For a failure, give the cure, notice or approval provisions the result lists, and say how any deadline was counted (from the snapshot date, weekends skipped, no holiday calendar).
- Synthetic snapshots are invented holdings, not the client's portfolio. Say so whenever you use one.

## 7. Say plainly what the data does not cover

Say so, rather than filling the gap, when:

- no rules are in force on the date (before the first instrument, or between agreements);
- a rule is QUALITATIVE or its category or base is OTHER, so its terms were not captured as numbers;
- a result is NOT_EVALUABLE, or a rule carries flags such as `UNKNOWN_SCOPE` or `AMBIGUITY_NOTED` (the extraction was unsure; read the clause);
- the question needs something outside the filings (actual holdings, unfiled side letters, board approvals given).

## Answer shape

1. The direct answer in a sentence or two, with the date you used and whether it is current knowledge or as recorded on a day.
2. The supporting rules, each with its instrument citation and quoted clause.
3. Caveats: assumptions, gaps, and anything the data cannot settle.
