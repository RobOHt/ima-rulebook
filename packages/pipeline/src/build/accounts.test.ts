import { describe, expect, it } from "vitest";
import { resolveScope } from "./accounts.ts";
import type { AgreementInfo } from "./agreements.ts";

const greenlight: AgreementInfo = {
  id: "greenlight__dme", relationship: "r", title: "t", documents: [], reason: "",
  accounts: [
    { scope: "Greenlight Re", aliases: ["Greenlight Reinsurance, Ltd."] },
    { scope: "GRIL", aliases: ["Greenlight Reinsurance Ireland, Ltd."] },
  ],
  wholeMandateNames: ["Investment Portfolio"],
};

describe("account scope resolution", () => {
  // Invariant: a legal name and a defined short name of one account land on the same scope, so keys
  // agree across documents. Defect caught: an amendment failing to replace its rule because one
  // document says "Greenlight Reinsurance, Ltd." and the other "Greenlight Re".
  it("maps legal names and short names to the account's short name", () => {
    expect(resolveScope(greenlight, "Greenlight Reinsurance, Ltd.").scopes).toEqual(["Greenlight Re"]);
    expect(resolveScope(greenlight, "Greenlight Re").scopes).toEqual(["Greenlight Re"]);
  });

  // Invariant: a longer name claims its text first. Defect caught: "Greenlight Reinsurance Ireland"
  // also counting as Greenlight Re because it contains "Greenlight Reinsurance".
  it("does not let a shorter name claim part of a longer one", () => {
    expect(resolveScope(greenlight, "Greenlight Reinsurance Ireland, Ltd.").scopes).toEqual(["GRIL"]);
  });

  // Invariant: a scope naming several accounts becomes one rule per account, each named once.
  it("splits a scope that names two accounts, including by legal names", () => {
    expect(resolveScope(greenlight, "each of Greenlight Re and GRIL").scopes.sort()).toEqual(["GRIL", "Greenlight Re"]);
    expect(resolveScope(greenlight, "Greenlight Reinsurance, Ltd. and Greenlight Reinsurance Ireland, Ltd.").scopes.sort()).toEqual(["GRIL", "Greenlight Re"]);
  });

  // Invariant: a name for the whole managed account means the whole mandate. Defect caught: a rule on
  // "the Investment Portfolio" becoming a sub account that no amendment of the whole mandate replaces.
  it("treats a whole mandate name as no sub account", () => {
    expect(resolveScope(greenlight, "Investment Portfolio")).toEqual({ scopes: [null], flag: null });
  });

  // Invariant: no fabricated mapping. Defect caught: an unknown scope silently becoming a known account.
  it("keeps and flags a scope it cannot resolve", () => {
    expect(resolveScope(greenlight, "Solasglas Investments, LP")).toEqual({ scopes: ["Solasglas Investments, LP"], flag: "UNKNOWN_SCOPE" });
  });
});
