// The agreement view keeps all of its state in the URL query, so every view can be linked.
//
//   asOf      the date asked about (default today)
//   knownAt   "as the record stood on" this date; absent means current knowledge
//   compare   present turns the comparison on; a date picks the other side (default six months before asOf)
//   rule      the selected rule key
//   snapshot  the date of the synthetic portfolio snapshot to check

import type { IsoDate } from "@ima/core";
import { addMonths, isIsoDate, longDate } from "../lib/dates.ts";

export interface AgreementQuery {
  readonly asOf: IsoDate;
  readonly knownAt: IsoDate | null;
  readonly compare: IsoDate | null;
  readonly rule: string | null;
  readonly snapshot: IsoDate | null;
  /** Parts of the link that could not be read, said in plain words. */
  readonly notices: readonly string[];
}

export type QueryKey = "asOf" | "knownAt" | "compare" | "rule" | "snapshot";

export function readAgreementQuery(params: URLSearchParams, today: IsoDate): AgreementQuery {
  const notices: string[] = [];

  const rawAsOf = params.get("asOf");
  let asOf = today;
  if (rawAsOf !== null && rawAsOf !== "") {
    if (isIsoDate(rawAsOf)) asOf = rawAsOf;
    else notices.push(`The as of date in the link, "${rawAsOf}", is not a calendar date, so today is shown.`);
  }

  const rawKnownAt = params.get("knownAt");
  let knownAt: IsoDate | null = null;
  if (rawKnownAt !== null && rawKnownAt !== "") {
    if (isIsoDate(rawKnownAt)) knownAt = rawKnownAt;
    else notices.push(`The record date in the link, "${rawKnownAt}", is not a calendar date, so current knowledge is shown.`);
  }

  const rawCompare = params.get("compare");
  let compare: IsoDate | null = null;
  if (rawCompare !== null) {
    if (isIsoDate(rawCompare)) compare = rawCompare;
    else {
      compare = sixMonthsEarlier(asOf);
      if (rawCompare !== "") notices.push(`The comparison date in the link, "${rawCompare}", is not a calendar date, so ${longDate(compare)} is used.`);
    }
  }

  const rawRule = params.get("rule");
  const rule = rawRule === null || rawRule === "" ? null : rawRule;

  const rawSnapshot = params.get("snapshot");
  const snapshot = rawSnapshot !== null && isIsoDate(rawSnapshot) ? rawSnapshot : null;

  return { asOf, knownAt, compare, rule, snapshot, notices };
}

/** A copy of `params` with `patch` applied; null removes a key, other keys are kept as they are. */
export function writeAgreementQuery(params: URLSearchParams, patch: Partial<Record<QueryKey, string | null>>): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) next.delete(key);
    else next.set(key, value);
  }
  return next;
}

export function sixMonthsEarlier(date: IsoDate): IsoDate {
  return addMonths(date, -6);
}

/** A link into the agreement view. */
export function agreementHref(agreementId: string, query: Partial<Record<QueryKey, string | null>> = {}): string {
  const params = writeAgreementQuery(new URLSearchParams(), query);
  const search = params.toString();
  return `/agreement/${encodeURIComponent(agreementId)}${search === "" ? "" : `?${search}`}`;
}
