import { FlaskConical } from "lucide-react";
import { useMemo } from "react";
import { describeSpec, parsePortfolio, type IsoDate, type RuleVersion } from "@ima/core";
import type { HoldingsFile } from "../data/files.ts";
import { holdingsRequest, useResource } from "../data/load.ts";
import { longDate, shortDate } from "../lib/dates.ts";
import { cents, plural } from "../lib/format.ts";
import { CHECK_STATUSES, StatusLabel } from "../ui/status.tsx";
import { Disclosure, ErrorNote, Loaded } from "../ui/primitives.tsx";
import type { Navigate } from "./DateControls.tsx";
import { checkPortfolio, countStatuses, orderRows, pickSnapshot, readableEngineText, rowStatus, scenarioFor, snapshotRefs, type CheckRow } from "./portfolio.ts";

interface Props {
  readonly agreementId: string;
  readonly accounts: readonly string[];
  readonly rules: readonly RuleVersion[];
  readonly asOf: IsoDate;
  readonly requested: IsoDate | null;
  readonly onNavigate: Navigate;
  readonly onSelect: (key: string) => void;
}

export function PortfolioCheck(props: Props) {
  const holdings = useResource(holdingsRequest(props.agreementId));
  return (
    <Loaded resource={holdings} label="Loading the synthetic portfolio">
      {(file) => <PortfolioBody file={file} {...props} />}
    </Loaded>
  );
}

function PortfolioBody({ file, accounts, rules, asOf, requested, onNavigate, onSelect }: Props & { file: HoldingsFile }) {
  const refs = useMemo(() => snapshotRefs(file.snapshots), [file]);
  const chosen = pickSnapshot(refs, asOf, requested);
  const scenario = chosen === null ? null : scenarioFor(file.scenarios, chosen);
  const account = scenario?.account ?? null;
  const parsed = useMemo(() => (chosen === null ? null : parsePortfolio(file.snapshots[chosen.index])), [file, chosen]);
  const rows = useMemo(() => (parsed !== null && parsed.ok ? orderRows(checkPortfolio(rules, parsed.portfolio, account, accounts)) : []), [parsed, rules, account, accounts]);
  const counts = countStatuses(rows);

  return (
    <div className="rounded-lg border border-stone-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 px-4 py-3">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-1.5 rounded bg-stone-900 px-2 py-0.5 text-xs font-semibold text-white">
            <FlaskConical aria-hidden className="size-3.5" />
            Synthetic portfolio
          </div>
          <p className="mt-2 text-xs leading-5 text-stone-500">{file.note}</p>
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
          Snapshot
          <select
            value={chosen?.asOf ?? ""}
            onChange={(e) => onNavigate({ snapshot: e.target.value === "" ? null : e.target.value })}
            className="h-9 rounded-md border border-stone-300 bg-white px-2 text-sm font-normal text-stone-900 tabular-nums"
          >
            {chosen === null && <option value="">None on or before {shortDate(asOf)}</option>}
            {refs.map((r) => (
              <option key={r.index} value={r.asOf ?? ""} disabled={r.asOf === null}>
                {r.asOf === null ? `Snapshot ${r.index + 1} (no date)` : longDate(r.asOf)}
                {r.asOf !== null && r.asOf > asOf ? " (after the as of date)" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="px-4 py-4">
        {chosen === null ? (
          <p className="text-sm text-stone-600">There is no synthetic snapshot dated on or before {longDate(asOf)}. Pick one from the list to test it against the rules in force on {longDate(asOf)}.</p>
        ) : parsed === null || !parsed.ok ? (
          <div className="space-y-2">
            <ErrorNote message={`The snapshot dated ${chosen.asOf === null ? "without a date" : longDate(chosen.asOf)} did not pass validation, so it is not evaluated.`} />
            {parsed !== null && !parsed.ok && (
              <ul className="list-disc pl-5 font-mono text-xs text-stone-600">
                {parsed.issues.slice(0, 12).map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
            {scenario !== null && (
              <div className="mb-4 max-w-4xl">
                <h3 className="text-[15px] font-semibold text-stone-900">{scenario.title}</h3>
                <p className="mt-1 text-sm leading-6 text-stone-700">{scenario.story}</p>
              </div>
            )}
            <p className="text-sm text-stone-600">
              {plural(rules.length, "rule")} in force on {longDate(asOf)}, tested against the snapshot of {longDate(parsed.portfolio.asOf)}
              {account === null ? " for the whole mandate" : ` for the account ${account}`} ({plural(parsed.portfolio.holdings.length, "holding")}, cash {cents(parsed.portfolio.cashCents)}).
            </p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2" aria-label="Summary">
              {CHECK_STATUSES.filter((status) => status !== "OUT_OF_SCOPE" || counts.OUT_OF_SCOPE > 0).map((status) => (
                <span key={status} className="inline-flex items-center gap-1.5">
                  <StatusLabel status={status} />
                  <span className="text-sm font-semibold text-stone-900 tabular-nums">{counts[status]}</span>
                </span>
              ))}
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[920px] text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                    <th scope="col" className="w-[30%] py-2 pr-3 font-medium">
                      Rule
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Measured
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Limit
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Headroom
                    </th>
                    <th scope="col" className="py-2 pl-3 font-medium">
                      Holdings behind it
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <ResultRow key={row.rule.versionId} row={row} onSelect={onSelect} />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ResultRow({ row, onSelect }: { row: CheckRow; onSelect: (key: string) => void }) {
  const { rule } = row;
  const assumptions = row.tested ? [...row.notes, ...row.result.assumptions].map(readableEngineText) : [];
  return (
    <tr className="border-b border-stone-100 align-top last:border-0">
      <td className="py-3 pr-3">
        <button type="button" onClick={() => onSelect(rule.key)} className="text-left font-medium text-stone-900 underline-offset-2 hover:text-teal-900 hover:underline">
          {rule.title}
        </button>
        <div className="mt-0.5 text-xs leading-5 text-stone-500">{describeSpec(rule.spec)}</div>
        {assumptions.length > 0 && (
          <Disclosure className="mt-1.5 [&_summary]:text-xs [&_summary]:font-normal [&_summary]:text-stone-600" summary={plural(assumptions.length, "assumption")}>
            <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-stone-600">
              {assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </Disclosure>
        )}
      </td>
      <td className="px-3 py-3">
        <StatusLabel status={rowStatus(row)} />
      </td>
      {!row.tested ? (
        <td colSpan={4} className="px-3 py-3 leading-6 text-stone-500">
          {row.reason}.
        </td>
      ) : row.result.status === "NOT_EVALUABLE" ? (
        <>
          <td colSpan={3} className="px-3 py-3 text-stone-600">
            <div className="text-xs text-stone-500 tabular-nums">Limit {readableEngineText(row.result.limit)}</div>
            <div className="mt-0.5 leading-6">{readableEngineText(row.result.reason)}</div>
          </td>
          <Contributors row={row} />
        </>
      ) : (
        <>
          <td className="px-3 py-3 tabular-nums">
            <div className="font-medium text-stone-900">{row.result.measured}</div>
            <div className="text-xs leading-5 text-stone-500">{readableEngineText(row.result.basis)}</div>
          </td>
          <td className="px-3 py-3 text-stone-700 tabular-nums">{readableEngineText(row.result.limit)}</td>
          <td className="px-3 py-3 whitespace-nowrap text-stone-700 tabular-nums">{row.result.headroom ?? <span className="text-stone-400">not applicable</span>}</td>
          <Contributors row={row} />
        </>
      )}
    </tr>
  );
}

function Contributors({ row }: { row: CheckRow }) {
  const contributors = row.tested ? row.result.contributors : [];
  return (
    <td className="py-3 pl-3">
      {contributors.length === 0 ? (
        <span className="text-stone-400">none</span>
      ) : (
        <ul className="space-y-0.5 text-xs leading-5 text-stone-700 tabular-nums">
          {contributors.slice(0, 3).map((c) => (
            <li key={c.holdingId} className="flex justify-between gap-3">
              <span className="truncate" title={c.name}>
                {c.name}
              </span>
              <span className="shrink-0 text-stone-500">{cents(c.marketValueCents)}</span>
            </li>
          ))}
          {contributors.length > 3 && <li className="text-stone-500">and {plural(contributors.length - 3, "more holding")}</li>}
        </ul>
      )}
    </td>
  );
}
