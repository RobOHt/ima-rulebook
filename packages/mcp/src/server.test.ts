import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "./server.ts";

// The server runs over the SDK's in memory transport against the exported data in apps/web/public/data.
let client: Client;

beforeAll(async () => {
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "ima-rulebook-test", version: "0.0.0" });
  await Promise.all([createServer().connect(serverSide), client.connect(clientSide)]);
});

afterAll(async () => {
  await client.close();
});

interface Answer {
  readonly isError: boolean;
  readonly text: string;
}

async function call(name: string, args: Record<string, unknown>): Promise<Answer> {
  const result = await client.callTool({ name, arguments: args });
  const first = (result.content as Array<{ type: string; text?: string }>)[0];
  return { isError: result.isError === true, text: first?.type === "text" ? (first.text ?? "") : "" };
}

async function json(name: string, args: Record<string, unknown>): Promise<any> {
  const answer = await call(name, args);
  if (answer.isError) throw new Error(`${name} failed: ${answer.text}`);
  return JSON.parse(answer.text);
}

describe("IMA Rulebook MCP server", () => {
  // Invariant: the seven tools the skill and the recorded transcript rely on are registered, each
  // with an object input schema. Defect caught: a tool renamed or dropped, which breaks every
  // client that was told to call it.
  it("lists the seven tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["check_portfolio", "compare_dates", "get_clause", "get_rulebook", "list_agreements", "rule_history", "search_rules"]);
    for (const tool of tools) expect(tool.inputSchema.type).toBe("object");
  });

  // Invariant: the rules for a date come from the instrument in force on it, cited with its SEC
  // exhibit and the verbatim clause. Oracle: SJ-07, effective 2021-02-23, terminates the earlier
  // restrictions and leaves one: "Securities for purchase must be issues of the U.S. Treasury or
  // U.S. Treasury Money Market Funds." Defect caught: an inclusive end date letting SJ-06's rules
  // survive into 2021, or an answer that states a rule without its source.
  it("answers 2021-06-30 for St. Joe with the Treasury only rule of SJ-07 alone", async () => {
    const answer = await json("get_rulebook", { agreementId: "st-joe__fcm", asOf: "2021-06-30" });
    expect(answer.rules).toHaveLength(1);
    expect(answer.rules[0]).toMatchObject({
      key: "ELIGIBILITY/ALLOW_ONLY",
      instrument: "SJ-07",
      since: "2021-02-23",
      quote: "Securities for purchase must be issues of the U.S. Treasury or U.S. Treasury Money Market Funds.",
    });
    expect(answer.instruments["SJ-07"]).toMatchObject({ effectiveFrom: "2021-02-23", filedOn: "2021-02-24" });
    expect(answer.instruments["SJ-07"].secExhibitUrl).toMatch(/^https:\/\/www\.sec\.gov\//);
  });

  // Invariant: on 2020-06-30 the August 2019 agreement (SJ-06) governs, including its 10% issuer
  // limit that two committee votes can raise to 15%, and no Treasury only rule yet. As the record
  // stood on 2019-10-29, the day before SJ-06 was filed, the same date read the 2014 schedule
  // (SJ-03). Defect caught: knownAt ignored, so the server claims the public record showed a filing
  // it had not yet received.
  it("answers 2020-06-30 for St. Joe from SJ-06, and from SJ-03 as recorded before SJ-06 was filed", async () => {
    const current = await json("get_rulebook", { agreementId: "st-joe__fcm", asOf: "2020-06-30" });
    expect(new Set(current.rules.map((r: { instrument: string }) => r.instrument))).toEqual(new Set(["SJ-06"]));
    expect(current.rules.map((r: { key: string }) => r.key)).not.toContain("ELIGIBILITY/ALLOW_ONLY@st-joe-investment-portfolio");
    expect(current.rules.find((r: { key: string }) => r.key === "CONCENTRATION/ISSUER/MAX")).toMatchObject({
      description: "Any one issuer: at most 15% of account value, excluding U.S. government and agency securities; approval needed above 10%",
      endsOn: "2021-02-23",
    });
    const recorded = await json("get_rulebook", { agreementId: "st-joe__fcm", asOf: "2020-06-30", knownAt: "2019-10-29" });
    expect(new Set(recorded.rules.map((r: { instrument: string }) => r.instrument))).toEqual(new Set(["SJ-03"]));
    expect(recorded.currentKnowledge).toContain("SJ-06");
  });

  // Invariant: a rule scoped to one account is only tested against that account. Oracle: the
  // Greenlight Re snapshot of 2019-09-30 fails Greenlight Re's 50% cash floor, and GRIL's rules
  // (its own floor, a 10% single investment limit, a 50 security minimum) are out of scope rather
  // than judged against Greenlight Re's holdings. Defect caught: GRIL limits reported as failures of
  // a portfolio they do not govern.
  it("tests account scoped rules only against their own account", async () => {
    const answer = await json("check_portfolio", { agreementId: "greenlight__dme", asOf: "2019-09-30" });
    const byKey = new Map<string, { status: string }>(answer.results.map((r: { key: string; status: string }) => [r.key, r]));
    expect(byKey.get("BUCKET/CASH_AND_EQUIVALENTS/MIN@greenlight-re")).toMatchObject({ status: "FAIL", measured: "45.00%" });
    for (const [key, result] of byKey) if (key.endsWith("@gril")) expect(result.status, key).toBe("OUT_OF_SCOPE");
    expect(answer.portfolio).toMatchObject({ account: "Greenlight Re", source: expect.stringContaining("synthetic") });
  });

  // Invariant: a supplied portfolio is validated at the boundary and never evaluated with gaps
  // filled. Defect caught: a negative position without shortPosition (or any malformed snapshot)
  // being judged instead of rejected with the reason.
  it("rejects a supplied portfolio that fails parsePortfolio, naming the problem", async () => {
    const answer = await call("check_portfolio", {
      agreementId: "st-joe__fcm",
      asOf: "2020-06-30",
      portfolio: {
        agreementId: "st-joe__fcm",
        asOf: "2020-06-30",
        baseCurrency: "USD",
        baseCountry: "US",
        holdings: [{ id: "H1", name: "Short", issuerId: "I1", issuerName: "Issuer", issueId: "I1-1", assetClass: "COMMON_EQUITY", marketValueCents: "-100", currency: "USD", ratings: {} }],
        cashCents: "100000",
        externals: {},
      },
    });
    expect(answer.isError).toBe(true);
    expect(answer.text).toContain("shortPosition");
  });
});
