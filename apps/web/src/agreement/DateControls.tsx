import clsx from "clsx";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import type { IsoDate } from "@ima/core";
import type { DocumentMeta } from "../data/files.ts";
import { isIsoDate, shortDate } from "../lib/dates.ts";
import type { QueryKey } from "./query.ts";
import { sixMonthsEarlier } from "./query.ts";

export type QueryPatch = Partial<Record<QueryKey, string | null>>;
export type Navigate = (patch: QueryPatch, mode?: "push" | "replace") => void;

export function DateControls({ asOf, knownAt, today, documents, onChange }: { asOf: IsoDate; knownAt: IsoDate | null; today: IsoDate; documents: readonly DocumentMeta[]; onChange: Navigate }) {
  const earlier = sixMonthsEarlier(asOf);
  const instruments = documents
    .filter((d): d is DocumentMeta & { effectiveFrom: IsoDate } => d.effectiveFrom !== null)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.docId.localeCompare(b.docId));
  const setAsOf = (date: IsoDate): void => onChange({ asOf: date === today ? null : date });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <DateField
          label="As of"
          hint="The date asked about"
          value={asOf}
          onChange={(value) => {
            if (value === "") onChange({ asOf: null }, "replace");
            else if (isIsoDate(value)) onChange({ asOf: value }, "replace");
          }}
        />
        <DateField
          label="As the record stood on"
          hint={knownAt === null ? "Empty means current knowledge" : "Only filings made by then are known"}
          value={knownAt ?? ""}
          onChange={(value) => {
            if (value === "") onChange({ knownAt: null }, "replace");
            else if (isIsoDate(value)) onChange({ knownAt: value }, "replace");
          }}
          action={
            knownAt !== null && (
              <button
                type="button"
                onClick={() => onChange({ knownAt: null })}
                className="inline-flex h-9 items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 text-sm text-stone-700 hover:bg-stone-50"
              >
                <X aria-hidden className="size-3.5" />
                Use current knowledge
              </button>
            )
          }
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick dates">
        <DateChip active={asOf === today} onClick={() => setAsOf(today)}>
          Today
        </DateChip>
        <DateChip onClick={() => setAsOf(earlier)} title={`Ask about ${shortDate(earlier)}`}>
          Six months earlier
          <span className="text-stone-500 tabular-nums">{shortDate(earlier)}</span>
        </DateChip>
        <span aria-hidden className="mx-1 h-4 w-px bg-stone-200" />
        {instruments.map((d) => (
          <DateChip key={d.docId} active={asOf === d.effectiveFrom} onClick={() => setAsOf(d.effectiveFrom)} title={`${d.title}, effective ${shortDate(d.effectiveFrom)}`}>
            <span className="font-mono text-[11px]">{d.docId}</span>
            <span className="tabular-nums">{shortDate(d.effectiveFrom)}</span>
          </DateChip>
        ))}
      </div>
    </div>
  );
}

function DateField({ label, hint, value, onChange, action }: { label: string; hint: string; value: string; onChange: (value: string) => void; action?: ReactNode }) {
  return (
    <div className="flex items-end gap-2">
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-stone-700">{label}</span>
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 rounded-md border border-stone-300 bg-white px-2.5 text-sm text-stone-900 tabular-nums shadow-xs focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
        />
        <span className="text-[11px] text-stone-500">{hint}</span>
      </label>
      {action !== undefined && action !== false && <div className="pb-5">{action}</div>}
    </div>
  );
}

function DateChip({ children, onClick, active = false, title }: { children: ReactNode; onClick: () => void; active?: boolean; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={clsx(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors",
        active ? "border-teal-700 bg-teal-700 text-white [&_.text-stone-500]:text-teal-100" : "border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50",
      )}
    >
      {children}
    </button>
  );
}
