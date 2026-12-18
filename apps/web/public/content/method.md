# Method

IMA Rulebook turns the investment guidelines in public investment management agreements into dated rules. Each rule cites the clause it came from, carries the date it took effect and the date the public record learned of it, and can be tested against a portfolio. This page describes how a filing becomes a rule and how the answers are checked.

## The corpus

The corpus is 51 exhibits from SEC filings, covering seven relationships between a client, mostly an insurer or reinsurer, and the manager that invests its assets, with effective dates from 2006 to 2026. The instruments are grouped into ten agreements, each the chain of documents that governs one account. A chain runs from a base agreement through its amendments, amended and restated agreements, guideline schedules and side letters. The grouping and the reason for it are recorded with each agreement and shown on its page.

Each exhibit is converted from SEC HTML to normalized text. The SHA-256 of the original file and of the normalized text are kept, so every highlighted clause can be traced to the exact bytes it came from.

## From text to rules

Claude Sonnet 5.5 reads each whole document, up to 250,000 characters, and returns its restrictions in a fixed JSON schema. It runs with no tools, and each answer is cached by a hash of the model, the instructions and the document. For each restriction it gives a kind, the terms that decide its outcome, the account it applies to, when it is tested, and the verbatim words it came from.

Nothing the model returns is trusted until it passes validation.

1. **Quote grounding.** The quote must be found in the normalized text, first exactly and then after folding typography such as curly quotes and dashes. A rule whose quote matches nothing is disqualified.
2. **Number grounding.** A rule with a limit must carry that number in the words it quotes.
3. **Complete terms.** The terms must form a complete rule under the schema in `packages/core`. A slot the text leaves open is recorded as not stated rather than filled with a default.

Disqualified candidates are kept with their reason and shown on each document page. The rate of disqualification is reported as an upper bound on how often the extractor makes something up.

Each rule's identity, its canonical key, is computed by code from its terms and its account, never taken from the model. That is how an amendment's new limit is recognized as a new version of the rule it replaces. Account names in the text are resolved against the agreement's list of accounts before keys are computed, and a name that matches no account is flagged.

## Two kinds of time

Every rule version has two periods.

- **Valid time** is when the rule governs the account, from the effective date the instrument states until a later instrument replaces it or its own stated period ends.
- **Record time** is when the record knew of the rule. For this public corpus it is the SEC filing date. A manager's own system would use the date compliance received the document.

The two answer different questions. "What governed this account on 15 November 2019" uses valid time under today's record. "What did the record say on 1 December 2019 about 15 November 2019" fixes record time as well. They differ whenever an instrument was filed after the date it took effect, as with the Fidelity & Guaranty Life restatement that was signed on 31 December 2019, took effect on 1 October 2019 and was filed on 3 January 2020.

## Compiling the rulebook

The compiler replays filings in the order the record learned of them. After each filing it rebuilds the valid time history from every instrument known so far, closes the record period of any version the new history no longer contains, and opens the versions it adds. Earlier beliefs are never overwritten, so each one can still be queried.

How an instrument changes what came before depends on its stated effect.

- **Replaces all.** A base agreement, a restatement, or an amendment that replaces the guidelines in full ends every rule in force and puts its own in their place.
- **Amends listed.** An amendment changes only the rules it states; every other rule carries on.
- **Adds for a period.** A side letter adds rules for its stated period, and the rules it overlays resume when it ends.
- **No guideline change.** An amendment about fees, parties or liability leaves the rulebook as it was.

## Checking a portfolio

The engine evaluates one rule against one portfolio snapshot. Money is held in integer cents and every other measure as an exact fraction, so a holding at exactly 5% passes "no more than 5%" and fails "less than 5%". Each result is pass, fail, approval needed or not evaluable. When the rule needs an input the snapshot lacks, such as the client's surplus or a holding's country, the result is not evaluable with the reason, never a guess. Where the engine does settle something the text leaves open, the result lists it as an assumption.

The portfolios on this site are synthetic. They exist to show the engine at work and describe no real account.

## Measuring the extraction

An answer key was written from the filings in separate passes, then audited on the dev agreements before any tuning. The scorer is deterministic and asks three questions. Was each restriction found? Were its kind, subject, number, comparator and unit right? Does the compiled rulebook give the same rules as the key's rulebook on probe dates? The prompts were tuned on the dev agreements only. The holdout agreements were scored and never inspected, and their figures are reported separately on the Evals page.

## Limits

- The record dates are SEC filing dates, which are often months after the instruments were signed.
- Extraction is measured, not perfect. The Evals page shows every miss and every wrong slot, and each rule links to its clause so it can be checked by eye.
- Nothing here is legal or investment advice.
