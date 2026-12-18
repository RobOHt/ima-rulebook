# IMA Rulebook

Investment management agreements compiled into dated rules that cite their clause, so you can ask what governed an account on any day, as the record stood on any day, and check a portfolio against it.

**Live site** https://roboht.github.io/ima-rulebook/

![The Fidelity & Guaranty Life agreement on 15 November 2019, as the record stood on 1 December 2019 and as it stands today](docs/screenshot.png)

## What it does

Casper Studios' posting for an Investment Compliance Technical Lead describes an asset manager whose teams search investment management agreements by hand and copy critical terms into spreadsheets and trading systems, and it asks for rules that understand effective dates, preserve amendment history, trace back to source clauses and can be tested like code. This project is a working answer to that on public agreements, built so the question "what was the rule on this portfolio six months ago" has an answer you can check.

- **51 SEC exhibits**, filed between 2007 and 2026 by seven manager and client relationships, are kept byte for byte with their hashes and read whole by Claude Sonnet 5.5 through the Claude Code CLI, which returns every investment restriction in a canonical form with a verbatim quote.
- **Every rule is grounded** before it is trusted, because its quote has to be found in the filing and the number it carries has to appear in the words it quotes, and nothing the clause leaves open is filled in with a default.
- **Ten account rulebooks** come out of the compile, holding 797 rule versions with two clocks, the date a rule took effect and the date its filing reached the record, so the site answers both "what governed on 15 November 2019" and "what did the record say on 1 December 2019 about 15 November 2019".
- **A reviewer layer** lets a person correct what the model proposed, and each of the four published corrections cites the words of the filing that justify it and shows on the rules it changed.
- **A pure engine** checks every rule in force against a synthetic portfolio in integer cents, with headroom, the holdings behind each result, cure deadlines in business days, and rules it cannot evaluate marked as such instead of guessed.
- **An MCP connector** serves the same rulebook to Claude through seven tools, with a skill that tells Claude how to use them, and a recorded Claude Code session is on the Connector page.

## Results

The answer key holds 470 rules across the 51 documents and was written by separate passes that never saw the extractor's output. The agreements were split into development and holdout sets before any tuning, prompts were changed only in response to development failures, and the holdout was not inspected until the final prompt was frozen. These numbers score the extraction before review.

| Final prompt (v4) | Development | Holdout |
| --- | --- | --- |
| Documents | 39 | 12 |
| Detection recall | 96.7% | 82.5% |
| Detection precision | 97.7% | 97.1% |
| Strict recall, every slot right | 94.6% | 65.0% |
| Rules in force at probe dates, recall | 90.8% | 71.1% |
| Rules in force at probe dates, precision | 96.0% | 63.4% |
| Effective dates right | 92.3% | 91.7% |

Extraction of all 51 documents costs $7.57 with a median of 21.5 seconds per document. Reading each document whole matters, since a locator that sends only the 60,000 most relevant characters lowers detection recall across the corpus from 94.3% to 86.2%, and Claude Haiku 5.5 with the same prompt reaches 75.7% recall at 84.8% precision for about a ninth of the cost. The holdout drop on rules in force comes mostly from one Athene addendum read as amending listed terms when it replaces the whole schedule, which the published rulebook corrects through review, and the [Method](https://roboht.github.io/ima-rulebook/#/method) page lists what still breaks. The [Evals](https://roboht.github.io/ima-rulebook/#/evals) page has all nine scored runs, every rule and every probe.

## How it was tested

- **Unit and property tests.** 64 tests in 12 files run with `npm test`, including fast-check properties of the engine (a rule that passes at a threshold passes at every looser one, scaling every position leaves percentage outcomes unchanged, and the order of holdings never matters) and of the split rating conventions, along with invariant tests that each name the defect they would catch, such as a temporary side letter that fails to hand back to the standing rule when it ends, or a review whose quote is not in the filing.
- **The compile engine** was checked against a scenario built independently in SQLite with append only triggers.
- **The answer key** is checked by script, so every quote in it is found verbatim in the filing text and every number appears in its quote (`npx tsx packages/pipeline/src/evals/check-gold.ts evals/gold/*.json`), and it was audited on the development agreements with each change logged in `evals/key-audit.md` with the quote that justifies it.
- **Repeat samples** of the final prompt show how much one run moves, since a whole document decision can change between samples, which is why the rulebook carries a review layer.
- **On the live site**, every main flow was driven in a browser with no console errors or failed requests, and the screenshots in `docs/uat` record each one, from the two clocks answer for Fidelity & Guaranty Life (42 rules as the record stood against 41 today, with 7 changed, 7 added and 8 removed) and the St. Joe comparison of June 2020 with June 2021, through the reviewed St. Joe issuer limit needing approval at 12.14% and its clause opened in the filing, to the Athene downgrade failing with its notice and 45 business day cure clocks, the holdout evals, the Greenlight side letter's review note, the connector transcript and the mobile layout.
- **The connector** was run from Claude Code against the server, and the recorded session in `docs/mcp-transcript.md` was checked against the rulebook by hand.

## Run it

With Node 24.

```bash
git clone https://github.com/RobOHt/ima-rulebook
cd ima-rulebook
npm install
npm test
npm run dev -w @ima/web
```

The site opens at http://localhost:5173/ima-rulebook/ and reads the exported JSON in `apps/web/public/data`.

Every model answer is cached under the hash of the model, the prompt and the schema and committed in `data/llm-cache`, so the pipeline replays from the cache without calling a model.

```bash
npx tsx packages/pipeline/src/ingest/run.ts        # SEC exhibits to normalized text with pinned hashes
npx tsx packages/pipeline/src/extract/run.ts       # Claude Code CLI with a JSON schema, cached
npx tsx packages/pipeline/src/validate/run.ts      # quote grounding and the canonical form
npx tsx packages/pipeline/src/evals/score.ts       # scores against the answer key
npx tsx packages/pipeline/src/export/run.ts        # accounts, reviews, compile and the site's JSON
npx tsx packages/pipeline/src/export/holdings.ts   # synthetic portfolio snapshots
```

To use the connector in Claude Code, register the server and copy the skill.

```bash
claude mcp add ima-rulebook -- npx tsx packages/mcp/src/stdio.ts
mkdir -p .claude/skills && cp -r skills/ima-rulebook .claude/skills/
```

## Layout

| Path | Contents |
| --- | --- |
| `packages/core` | The pure core, with the rule schema, canonical keys, the bitemporal compile, as of queries, exact decimals, quote grounding and the portfolio engine |
| `packages/pipeline` | Ingest, extraction, validation, account resolution, reviews, evals and export |
| `packages/mcp` | The MCP server and its seven tools |
| `apps/web` | The site, in React 19, React Router 7, Vite and Tailwind |
| `corpus` | The SEC exhibits with their manifest, the account master in `agreements.json` and the reviewer corrections in `reviews.json` |
| `evals` | The answer key, its audit and every scored run |
| `skills/ima-rulebook` | The skill that tells Claude how to use the connector |

The code follows the house rules in the codebase architecture and stack patterns plugins of Casper Studios' public Claude Code marketplace, which `.claude/settings.json` enables at project scope, and it was written with Claude Code.

## Notes

The agreements are public SEC filings and the portfolios are synthetic, with invented issuers. This is an independent demo by Robin Zhong and is not affiliated with Casper Studios, Ode or any party to these agreements.

MIT License.
