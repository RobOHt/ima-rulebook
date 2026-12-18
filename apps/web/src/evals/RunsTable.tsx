import clsx from "clsx";
import type { RunHeadline } from "../data/files.ts";
import { NOT_REPORTED, pct, seconds, usd } from "../lib/format.ts";
import { Badge } from "../ui/primitives.tsx";
import { parseRunName, runRow, type RunRow, type RunScope, runRank, runNote } from "./runs.ts";

interface Column {
  readonly key: keyof RunRow;
  readonly label: string;
  readonly title: string;
  readonly format: (value: number) => string;
}

const GROUPS: ReadonlyArray<{ label: string; columns: readonly Column[] }> = [
  {
    label: "Detection",
    columns: [
      { key: "detectionRecall", label: "R", title: "Recall, the share of answer key rules that were found", format: (v) => pct(v) },
      { key: "detectionPrecision", label: "P", title: "Precision, the share of extracted rules that are in the key", format: (v) => pct(v) },
      { key: "keyRecall", label: "KEY R", title: "Recall on the rules a compliance reviewer would check first", format: (v) => pct(v) },
    ],
  },
  {
    label: "Strict",
    columns: [
      { key: "strictRecall", label: "R", title: "Found with kind, subject, number, comparator and unit all right", format: (v) => pct(v) },
      { key: "strictPrecision", label: "P", title: "Strict matches as a share of extracted rules", format: (v) => pct(v) },
    ],
  },
  {
    label: "Document facts",
    columns: [
      { key: "effectiveDate", label: "Effective date", title: "Documents whose effective date matches the key", format: (v) => pct(v) },
      { key: "guidelineEffect", label: "Effect", title: "Documents whose effect on the guidelines matches the key", format: (v) => pct(v) },
    ],
  },
  {
    label: "As of",
    columns: [
      { key: "asOfExact", label: "Exact", title: "Probe dates where the compiled rulebook equals the key's rulebook", format: (v) => pct(v) },
      { key: "asOfRuleRecall", label: "Rules R", title: "Rules in force at probe dates that the compiled rulebook has", format: (v) => pct(v) },
      { key: "asOfRulePrecision", label: "Rules P", title: "Rules the compiled rulebook has at probe dates that are in the key's rulebook", format: (v) => pct(v) },
    ],
  },
  {
    label: "Cost",
    columns: [
      { key: "totalUsd", label: "Total", title: "Extraction cost for all documents", format: usd },
      { key: "perDocumentUsd", label: "Per doc", title: "Extraction cost per document", format: usd },
      { key: "medianLatencyMs", label: "Median", title: "Median extraction latency per document", format: seconds },
    ],
  },
];

export function RunsTable({ runs, finalRun, scope }: { runs: readonly RunHeadline[]; finalRun: string; scope: RunScope }) {
  const rows = [...runs].sort((a, b) => runRank(a.run) - runRank(b.run)).map((run) => runRow(run, scope));
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="w-full min-w-[1080px] text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-[11px] text-stone-500">
            <th scope="col" rowSpan={2} className="border-b border-stone-200 px-3 py-2 align-bottom font-medium">
              Run
            </th>
            <th scope="col" rowSpan={2} className="border-b border-stone-200 px-2 py-2 text-right align-bottom font-medium">
              Docs
            </th>
            {GROUPS.map((g) => (
              <th key={g.label} scope="colgroup" colSpan={g.columns.length} className="border-b border-l border-stone-200 px-2 pt-2 pb-1 text-center font-semibold tracking-wide text-stone-600 uppercase">
                {g.label}
              </th>
            ))}
          </tr>
          <tr className="text-right text-[11px] text-stone-500">
            {GROUPS.flatMap((g) =>
              g.columns.map((c, i) => (
                <th key={`${g.label}-${c.key}`} scope="col" title={c.title} className={clsx("border-b border-stone-200 px-2 pb-2 font-medium whitespace-nowrap", i === 0 && "border-l")}>
                  {c.label}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const final = row.run === finalRun;
            const name = parseRunName(row.run);
            return (
              <tr key={row.run} className={clsx("border-b border-stone-100 last:border-0", final ? "bg-teal-50/60" : "hover:bg-stone-50")}>
                <th scope="row" className={clsx("px-3 py-2.5 text-left font-normal", final && "shadow-[inset_3px_0_0_var(--color-teal-700)]")}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[12px] text-stone-900">{row.run}</span>
                    {final && <Badge tone="accent">Final</Badge>}
                    {name.sample !== null && <Badge tone="outline">Sample {name.sample}</Badge>}
                    {runNote(row.run) !== null && <Badge tone="outline">{runNote(row.run)}</Badge>}
                  </div>
                </th>
                <td className="px-2 py-2.5 text-right text-stone-600">{row.documents ?? <Missing />}</td>
                {GROUPS.flatMap((g) =>
                  g.columns.map((c, i) => {
                    const value = row[c.key];
                    return (
                      <td key={`${g.label}-${c.key}`} className={clsx("px-2 py-2.5 text-right", i === 0 && "border-l border-stone-100", final ? "font-medium text-stone-900" : "text-stone-700")}>
                        {typeof value === "number" ? c.format(value) : <Missing />}
                      </td>
                    );
                  }),
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Missing() {
  return (
    <span className="text-stone-400" title="Not reported for this scope">
      {NOT_REPORTED}
    </span>
  );
}
