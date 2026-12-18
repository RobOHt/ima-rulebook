# Connector

The rulebook is also served to Claude through an MCP server in `packages/mcp`, so the same questions can be asked in a conversation and answered with citations. The server reads the same exported files as this site and uses the same functions from `packages/core`, so a rule reads the same in a chat as it does here.

## What it answers

- Which agreements and accounts are in the rulebook.
- What governed an account on a date, as the record stands today or as it stood on an earlier date.
- How one rule changed over time, and which instrument changed it.
- What changed between two dates.
- Where a rule comes from, with its quoted clause and links to the SEC exhibit and filing.
- How a portfolio snapshot fares against the rules in force on a date.

Every answer carries the clause it rests on, so a reader can check it against the filing rather than take the model's word for it.

## Running it

The server runs locally over stdio. Add it to an MCP client with the command below, run from the repository root with Node 24.

```
npx tsx packages/mcp/src/stdio.ts
```

## Limits

The connector answers only from the compiled rulebook. It does not read new filings, and it shares the extraction's measured error rates, which are on the Evals page.
