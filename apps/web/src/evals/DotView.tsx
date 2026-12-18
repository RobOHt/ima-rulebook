import clsx from "clsx";
import { CircleCheck, CircleMinus, CircleX, FileText, X } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { describeSpec, timingLabel, type RuleSpec, type Span, type Timing } from "@ima/core";
import { ClauseQuote } from "../agreement/RuleDetail.tsx";
import type { AgreementSummary, DocFile } from "../data/files.ts";
import { docRequest, useResource } from "../data/load.ts";
import { plural } from "../lib/format.ts";
import { ruleKindLabel } from "../lib/labels.ts";
import { Badge, DocChip, KindBadge, Label, Loaded, Segmented } from "../ui/primitives.tsx";
import { countOutcomes, groupDots, OUTCOMES, type Dot, type Outcome, type SplitFilter } from "./dots.ts";

export function outcomeLabel(outcome: Outcome): string {
  switch (outcome) {
    case "STRICT":
      return "Strict match";
    case "SLOT_ERRORS":
      return "Matched with slot errors";
    case "MISSED":
      return "Missed";
    case "EXTRA":
      return "Extra";
    default: {
      const unreachable: never = outcome;
      return String(unreachable);
    }
  }
}

/** Each outcome has its own shape as well as its own color, so it reads without color. */
export function OutcomeGlyph({ outcome, size = 12 }: { outcome: Outcome; size?: number }) {
  const c = size / 2;
  switch (outcome) {
    case "STRICT":
      return (
        <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={c} cy={c} r={c - 0.5} fill="var(--color-emerald-700)" />
        </svg>
      );
    case "SLOT_ERRORS":
      return (
        <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={c} cy={c} r={c - 1.25} fill="white" stroke="var(--color-amber-600)" strokeWidth={2} />
          <circle cx={c} cy={c} r={c / 2.6} fill="var(--color-amber-600)" />
        </svg>
      );
    case "MISSED":
      return (
        <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={c} cy={c} r={c - 1.25} fill="white" stroke="var(--color-rose-700)" strokeWidth={2} />
        </svg>
      );
    case "EXTRA":
      return (
        <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <path d={`M ${c} 0.5 L ${size - 0.5} ${c} L ${c} ${size - 0.5} L 0.5 ${c} Z`} fill="var(--color-stone-500)" />
        </svg>
      );
    default: {
      const unreachable: never = outcome;
      return String(unreachable);
    }
  }
}

const FILTERS: ReadonlyArray<{ value: SplitFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "dev", label: "Dev" },
  { value: "holdout", label: "Holdout" },
];

export function DotView({
  dots,
  filter,
  onFilter,
  selectedId,
  onSelect,
  agreements,
}: {
  dots: readonly Dot[];
  filter: SplitFilter;
  onFilter: (filter: SplitFilter) => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  agreements: readonly AgreementSummary[];
}) {
  const groups = useMemo(() => groupDots(dots, filter), [dots, filter]);
  const totals = countOutcomes(groups.flatMap((g) => g.dots));
  const selected = dots.find((d) => d.id === selectedId) ?? null;
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0 rounded-lg border border-stone-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ul className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Legend">
            {OUTCOMES.map((o) => (
              <li key={o} className="inline-flex items-center gap-1.5 text-sm text-stone-700">
                <OutcomeGlyph outcome={o} />
                {outcomeLabel(o)}
                <span className="font-semibold text-stone-900 tabular-nums">{totals[o]}</span>
              </li>
            ))}
          </ul>
          <Segmented label="Agreements shown" options={FILTERS} value={filter} onChange={onFilter} />
        </div>
        <div className="mt-5 space-y-4">
          {groups.map((group) => (
            <div key={group.kind ?? "unknown"} className="grid gap-x-4 gap-y-1.5 md:grid-cols-[11rem_minmax(0,1fr)]">
              <div className="text-sm">
                <div className="font-medium text-stone-900">{group.kind === null ? "Unknown kind" : ruleKindLabel(group.kind)}</div>
                <div className="text-xs text-stone-500 tabular-nums">
                  {plural(group.keyRules, "key rule")}
                  {group.counts.EXTRA > 0 && `, ${group.counts.EXTRA} extra`}
                </div>
              </div>
              <div className="flex flex-wrap gap-[3px]" role="group" aria-label={group.kind === null ? "Unknown kind" : ruleKindLabel(group.kind)}>
                {group.dots.map((dot) => {
                  const label = `${outcomeLabel(dot.outcome)}, ${dot.docId}, ${dot.title ?? dot.goldKey ?? dot.foundKey ?? ""}`;
                  return (
                    <button
                      key={dot.id}
                      type="button"
                      aria-label={label}
                      title={label}
                      aria-pressed={dot.id === selectedId}
                      onClick={() => onSelect(dot.id === selectedId ? null : dot.id)}
                      className={clsx("flex size-[15px] items-center justify-center rounded-full", dot.id === selectedId ? "ring-2 ring-teal-700 ring-offset-1" : "hover:ring-1 hover:ring-stone-400")}
                    >
                      <OutcomeGlyph outcome={dot.outcome} size={11} />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <aside aria-label="Rule comparison" className="min-w-0 xl:sticky xl:top-[72px] xl:max-h-[calc(100vh-88px)] xl:self-start xl:overflow-y-auto">
        {selected === null ? (
          <div className="rounded-lg border border-dashed border-stone-300 px-4 py-5 text-sm text-stone-600">
            Select a dot to compare the answer key rule with what the extractor produced, slot by slot, with both quotes and a link to the clause.
          </div>
        ) : (
          <DotDetail dot={selected} agreement={agreements.find((a) => a.id === selected.agreementId)} onClose={() => onSelect(null)} />
        )}
      </aside>
    </div>
  );
}

const SLOT_NAMES: ReadonlyArray<{ key: string; label: string; strict: boolean }> = [
  { key: "kind", label: "Kind", strict: true },
  { key: "subject", label: "Subject", strict: true },
  { key: "value", label: "Number", strict: true },
  { key: "cmp", label: "Comparator", strict: true },
  { key: "unit", label: "Unit", strict: true },
  { key: "denominator", label: "Denominator", strict: false },
  { key: "timing", label: "Timing", strict: false },
  { key: "scope", label: "Account scope", strict: false },
  { key: "key", label: "Canonical key", strict: false },
];

interface Side {
  readonly title: string;
  readonly spec: RuleSpec;
  readonly timing: Timing;
  readonly scope: string | null;
  readonly span: Span | null;
  readonly threshold: Span | null;
  readonly importance: "KEY" | "MINOR" | null;
  readonly key: string;
}

const sameRange = (span: Span | null, range: readonly [number, number] | null): boolean => span !== null && range !== null && span.start === range[0] && span.end === range[1];

function sides(doc: DocFile, dot: Dot): { gold: Side | null; found: Side | null } {
  const goldRules = doc.gold?.rules ?? [];
  const g =
    goldRules.find((r) => r.key === dot.goldKey && sameRange(r.span, dot.goldSpan)) ??
    goldRules.find((r) => sameRange(r.span, dot.goldSpan)) ??
    goldRules.find((r) => r.key === dot.goldKey);
  const f =
    doc.rules.find((r) => r.key === dot.foundKey && sameRange(r.span, dot.foundSpan)) ?? doc.rules.find((r) => sameRange(r.span, dot.foundSpan)) ?? doc.rules.find((r) => r.key === dot.foundKey);
  return {
    gold: dot.goldKey === null || g === undefined ? null : { title: g.title, spec: g.spec, timing: g.timing, scope: g.accountScope, span: g.span, threshold: null, importance: g.importance, key: g.key },
    found: dot.foundKey === null || f === undefined ? null : { title: f.title, spec: f.spec, timing: f.timing, scope: f.accountScope, span: f.span, threshold: f.thresholdSpan, importance: null, key: f.key },
  };
}

function DotDetail({ dot, agreement, onClose }: { dot: Dot; agreement: AgreementSummary | undefined; onClose: () => void }) {
  const doc = useResource(docRequest(dot.docId));
  const span = dot.goldSpan ?? dot.foundSpan;
  return (
    <div className="rounded-lg border border-stone-200 bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-4 py-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-stone-900">
            <OutcomeGlyph outcome={dot.outcome} />
            {outcomeLabel(dot.outcome)}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500">
            <DocChip docId={dot.docId} />
            <span>{agreement?.title ?? dot.agreementId}</span>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close comparison" className="-mr-1 rounded p-1 text-stone-500 hover:bg-stone-100 hover:text-stone-800">
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <div className="px-4 py-4">
        <Loaded resource={doc} label="Loading the document">
          {(data) => {
            const { gold, found } = sides(data, dot);
            return (
              <div className="space-y-5">
                <SideCard heading="Answer key" side={gold} empty={dot.outcome === "EXTRA" ? "The answer key has no rule for this clause." : "Not found in the answer key file."} />
                <SideCard heading="Extraction" side={found} empty={dot.outcome === "MISSED" ? "The extractor kept no rule for this clause." : "Not found in the extraction file."} />
                {dot.slots !== null && (
                  <div>
                    <Label>Slots</Label>
                    <table className="mt-2 w-full text-sm">
                      <tbody>
                        {SLOT_NAMES.map((s) => (
                          <tr key={s.key} className="border-b border-stone-100 last:border-0">
                            <th scope="row" className="py-1.5 text-left font-normal text-stone-600">
                              {s.label}
                              {s.strict && <span className="ml-1.5 text-[11px] text-stone-400">strict</span>}
                            </th>
                            <td className="py-1.5 text-right">
                              <SlotResult value={dot.slots?.[s.key] ?? null} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="mt-2 text-xs leading-5 text-stone-500">A strict match needs every slot marked strict to be right; the other slots are scored separately.</p>
                  </div>
                )}
                {span !== null && (
                  <Link to={`/doc/${encodeURIComponent(dot.docId)}?span=${span[0]}-${span[1]}&layer=both`} className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:text-teal-900">
                    <FileText aria-hidden className="size-4" />
                    Open the clause in the document
                  </Link>
                )}
              </div>
            );
          }}
        </Loaded>
      </div>
    </div>
  );
}

function SideCard({ heading, side, empty }: { heading: string; side: Side | null; empty: string }) {
  return (
    <div>
      <Label>{heading}</Label>
      {side === null ? (
        <p className="mt-1.5 text-sm text-stone-500">{empty}</p>
      ) : (
        <div className="mt-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium text-stone-900">{side.title}</span>
            <KindBadge kind={side.spec.kind} />
            {side.importance !== null && <Badge tone={side.importance === "KEY" ? "dark" : "neutral"}>{side.importance === "KEY" ? "Key rule" : "Minor"}</Badge>}
          </div>
          <p className="mt-1 text-sm leading-6 text-stone-700">
            {describeSpec(side.spec)}, {timingLabel(side.timing)}
            {side.scope !== null && `. Account ${side.scope}`}
          </p>
          <p className="mt-0.5 font-mono text-[11px] break-all text-stone-500">{side.key}</p>
          {side.span !== null && <ClauseQuote span={side.span} threshold={side.threshold} className="mt-2" compact />}
        </div>
      )}
    </div>
  );
}

function SlotResult({ value }: { value: boolean | null }) {
  if (value === null)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-stone-500">
        <CircleMinus aria-hidden className="size-3.5" />
        Not applicable
      </span>
    );
  return value ? (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
      <CircleCheck aria-hidden className="size-3.5" />
      Right
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700">
      <CircleX aria-hidden className="size-3.5" />
      Wrong
    </span>
  );
}
