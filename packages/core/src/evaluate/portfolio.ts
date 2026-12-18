// Portfolio snapshots, validated once at the boundary.
//
// A snapshot is everything a holdings test reads on one as of date: the positions, the cash balance
// and the figures that live outside the account (net assets, the client's surplus, exposures). Money
// arrives as decimal strings of integer cents and leaves this module as bigint, so no amount is ever a
// float. Optional fields stay absent when the feed does not supply them, and a rule that needs one
// reports NOT_EVALUABLE rather than assuming a value.
//
// Sign convention: a short position carries a negative market value and shortPosition true, so the
// holdings plus cash sum to the account's net value. Outside derivatives, whose marked value and
// direction are independent, a negative value and shortPosition true always go together.

import { z } from "zod";
import { compareDecimals } from "../exact/decimal.ts";
import { DecimalText, IsoDate } from "../rulebook/schema.ts";
import { AgencyRatings } from "./ratings.ts";

/** A closed set of asset classes; subjects.ts says which Subject each one belongs to. */
export const AssetClass = z.enum([
  "CASH_EQUIVALENT", // commercial paper, deposits, Treasury bills, money market funds
  "US_TREASURY",
  "US_AGENCY",
  "CORPORATE_BOND",
  "MUNICIPAL", // US state and local government debt
  "SOVEREIGN_NON_US",
  "STRUCTURED", // asset backed, mortgage backed, CLO
  "COMMON_EQUITY",
  "PREFERRED_EQUITY",
  "CONVERTIBLE", // convertible bonds
  "FUND",
  "AFFILIATED_FUND", // a fund advised by the manager or its affiliates
  "PRIVATE", // private or restricted investments
  "REAL_ESTATE",
  "DERIVATIVE",
  "COMMODITY",
]);
export type AssetClass = z.infer<typeof AssetClass>;

function isCalendarDate(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

const Cents = z.string().regex(/^-?\d+$/, "expected integer cents as a decimal string").transform((text) => BigInt(text));
const UnsignedCents = z.string().regex(/^\d+$/, "expected nonnegative integer cents as a decimal string").transform((text) => BigInt(text));
const Text = z.string().trim().min(1);
const Country = z.string().regex(/^[A-Z]{2}$/, "expected an ISO 3166 two letter country code");
const Currency = z.string().regex(/^[A-Z]{3}$/, "expected an ISO 4217 currency code");
const CalendarDate = IsoDate.refine(isCalendarDate, "not a calendar date");
const SignedDecimal = z.string().regex(/^-?\d+(\.\d+)?$/, "expected a decimal");
const ShareOfOutstanding = DecimalText.refine((value) => compareDecimals(value, "100") <= 0, "a share of outstanding securities is at most 100");

/** Asset classes whose issuer is in the US by definition. */
const US_ISSUED: ReadonlySet<AssetClass> = new Set<AssetClass>(["US_TREASURY", "US_AGENCY", "MUNICIPAL"]);

export const Holding = z
  .strictObject({
    id: Text, // unique within the snapshot; a holding is one position
    name: Text,
    issuerId: Text,
    issuerName: Text,
    issueId: Text, // one security, such as a CUSIP; always of one issuer
    assetClass: AssetClass,
    marketValueCents: Cents,
    sector: Text.optional(),
    industry: Text.optional(),
    country: Country.optional(), // the issuer's country of risk
    region: Text.optional(),
    currency: Currency,
    ratings: AgencyRatings,
    naic: z.number().int().min(1).max(6).optional(),
    durationYears: SignedDecimal.optional(),
    maturityDate: CalendarDate.optional(),
    distressed: z.boolean().optional(),
    exchangeTraded: z.boolean().optional(),
    shortPosition: z.boolean().optional(),
    illiquid: z.boolean().optional(),
    pctOfIssuerOutstanding: ShareOfOutstanding.optional(), // percent of the issue's outstanding securities held
  })
  .superRefine((h, ctx) => {
    if (US_ISSUED.has(h.assetClass)) {
      if (h.country !== undefined && h.country !== "US") ctx.addIssue({ code: "custom", path: ["country"], message: `${h.assetClass} is issued in the US` });
      if (h.currency !== "USD") ctx.addIssue({ code: "custom", path: ["currency"], message: `${h.assetClass} is denominated in USD` });
    }
    if (h.assetClass === "SOVEREIGN_NON_US" && h.country === "US") {
      ctx.addIssue({ code: "custom", path: ["country"], message: "a non US sovereign cannot have country US" });
    }
    if (h.assetClass !== "DERIVATIVE") {
      if (h.shortPosition === true && h.marketValueCents >= 0n) {
        ctx.addIssue({ code: "custom", path: ["marketValueCents"], message: "a short position carries a negative market value" });
      }
      if (h.marketValueCents < 0n && h.shortPosition !== true) {
        ctx.addIssue({ code: "custom", path: ["shortPosition"], message: "a negative market value outside derivatives is a short position" });
      }
    }
  });
export type Holding = z.output<typeof Holding>;

export const Externals = z
  .strictObject({
    netAssetsCents: Cents.optional(),
    clientSurplusCents: Cents.optional(),
    admittedAssetsCents: UnsignedCents.optional(),
    fixedAllocationCents: UnsignedCents.optional(),
    longExposureCents: UnsignedCents.optional(),
    grossExposureCents: UnsignedCents.optional(),
    netExposureCents: Cents.optional(),
    borrowingsCents: UnsignedCents.optional(),
  })
  .superRefine((e, ctx) => {
    // Gross is long plus short and net is long minus short, with long and short as magnitudes.
    const { longExposureCents: long, grossExposureCents: gross, netExposureCents: net } = e;
    if (gross !== undefined && long !== undefined && gross < long) {
      ctx.addIssue({ code: "custom", path: ["grossExposureCents"], message: "gross exposure includes long exposure, so it cannot be smaller" });
    }
    if (gross !== undefined && net !== undefined && (gross < net || gross < -net)) {
      ctx.addIssue({ code: "custom", path: ["grossExposureCents"], message: "gross exposure cannot be smaller than the size of net exposure" });
    }
    if (long !== undefined && net !== undefined && net > long) {
      ctx.addIssue({ code: "custom", path: ["netExposureCents"], message: "net exposure cannot exceed long exposure" });
    }
  });
export type Externals = z.output<typeof Externals>;

export const PortfolioSnapshot = z
  .strictObject({
    agreementId: Text,
    asOf: CalendarDate,
    baseCurrency: Currency,
    baseCountry: Country,
    holdings: z.array(Holding),
    cashCents: Cents, // in the base currency
    externals: Externals,
    // The countries the agreement counts as emerging markets, when it defines them (Athene lists MSCI
    // EM countries plus others). Without it EMERGING_MARKETS cannot be decided.
    emergingMarketCountries: z.array(Country).optional(),
  })
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    const issuerOfIssue = new Map<string, string>();
    p.holdings.forEach((h, index) => {
      if (seen.has(h.id)) ctx.addIssue({ code: "custom", path: ["holdings", index, "id"], message: `duplicate holding id ${h.id}` });
      seen.add(h.id);
      const issuer = issuerOfIssue.get(h.issueId);
      if (issuer !== undefined && issuer !== h.issuerId) {
        ctx.addIssue({ code: "custom", path: ["holdings", index, "issuerId"], message: `issue ${h.issueId} belongs to issuer ${issuer}` });
      }
      issuerOfIssue.set(h.issueId, issuer ?? h.issuerId);
    });
  })
  .brand<"PortfolioSnapshot">();

/** A validated snapshot. The brand means it can only come from PortfolioSnapshot.parse or parsePortfolio. */
export type PortfolioSnapshot = z.output<typeof PortfolioSnapshot>;
export type PortfolioSnapshotInput = z.input<typeof PortfolioSnapshot>;

export type ParsedPortfolio =
  | { readonly ok: true; readonly portfolio: PortfolioSnapshot }
  | { readonly ok: false; readonly issues: readonly string[] };

/** The boundary for untrusted snapshots: a validated snapshot, or every problem found. */
export function parsePortfolio(input: unknown): ParsedPortfolio {
  const result = PortfolioSnapshot.safeParse(input);
  if (result.success) return { ok: true, portfolio: result.data };
  return { ok: false, issues: result.error.issues.map((issue) => `${issue.path.map(String).join(".") || "snapshot"}: ${issue.message}`) };
}
