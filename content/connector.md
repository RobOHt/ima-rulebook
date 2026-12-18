# Connector

The same rulebook is served to Claude through a Model Context Protocol server, so an analyst can ask a mandate question inside Claude and get an answer that names the instrument and quotes the clause for every rule it states, instead of an answer from memory. Since the Ode acquisition, Casper's work is the skills, connectors and context that put Claude to work inside a client's own systems, and this is what that layer looks like for an IMA rulebook, with a skill that tells Claude how to use the tools and when to say the data does not cover a question.

## Tools

- `list_agreements` lists every account rulebook with its accounts, its date range, its instruments and the dates of its synthetic portfolio snapshots.
- `get_rulebook` takes an agreement, an as of date and optionally the date the record stood on, and returns every rule in force with its plain English terms, its timing, the date it took effect, the instrument with its SEC exhibit and the verbatim clause.
- `rule_history` returns every version of one rule under current knowledge, together with any earlier beliefs that a later filing replaced.
- `compare_dates` returns the rules added, removed and changed between two dates.
- `get_clause` returns the words of a clause with the text around it and links to the filing.
- `search_rules` finds rules by words in their titles, terms and clauses.
- `check_portfolio` evaluates every rule in force on a date against a supplied portfolio or a synthetic snapshot, with measured values, limits, headroom, the largest contributors and every assumption the engine made.

Every result is compact JSON that cites its sources, and a rule scoped to one account is only tested against that account.

## Run it

With Node 24, from a clone of the repository, install the dependencies and register the server with Claude Code, then copy the skill into the project's skills folder so Claude picks it up.

```bash
git clone https://github.com/RobOHt/ima-rulebook
cd ima-rulebook
npm install
claude mcp add ima-rulebook -- npx tsx packages/mcp/src/stdio.ts
mkdir -p .claude/skills && cp -r skills/ima-rulebook .claude/skills/
```

The server reads the exported rulebook in `apps/web/public/data`, or another export when `IMA_DATA_DIR` points at it.

The session below is a real run of Claude Code against the server, recorded with the question and the tool calls exactly as they happened, with each result trimmed for display. The answer was checked against the rulebook by hand.
