import { ArrowRight, Equal, Minus, Plus, type LucideIcon } from "lucide-react";
import { describeSpec, timingLabel, type IsoDate, type RuleChange, type RuleVersion } from "@ima/core";
import { longDate } from "../lib/dates.ts";
import { plural } from "../lib/format.ts";
import { Disclosure, DocChip, KindBadge } from "../ui/primitives.tsx";
import { WHOLE_MANDATE } from "./rules.ts";

type ChangeKind = RuleChange["kind"];

function changeStyle(kind: ChangeKind): { label: string; icon: LucideIcon; className: string } {
  switch (kind) {
    case "ADDED":
      return { label: "Added", icon: Plus, className: "text-emerald-800 bg-emerald-50 ring-emerald-200" };
    case "REMOVED":
      return { label: "Removed", icon: Minus, className: "text-rose-800 bg-rose-50 ring-rose-200" };
    case "CHANGED":
      return { label: "Changed", icon: ArrowRight, className: "text-amber-900 bg-amber-50 ring-amber-200" };
    case "UNCHANGED":
      return { label: "Unchanged", icon: Equal, className: "text-stone-700 bg-stone-50 ring-stone-200" };
    default: {
      const unreachable: never = kind;
      throw new Error(`unknown change ${String(unreachable)}`);
    }
  }
}

function ChangeTag({ kind, count }: { kind: ChangeKind; count?: number }) {
  const { label, icon: Icon, className } = changeStyle(kind);
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}>
      <Icon aria-hidden className="size-3.5" />
      {label}
      {count !== undefined && <span className="tabular-nums">{count}</span>}
    </span>
  );
}

const ruleOf = (c: RuleChange): RuleVersion => (c.kind === "ADDED" ? c.after : c.kind === "REMOVED" ? c.before : c.after);

export function ComparePanel({ changes, from, to, onSelect }: { changes: readonly RuleChange[]; from: IsoDate; to: IsoDate; onSelect: (key: string) => void }) {
  const moved = changes.filter((c) => c.kind !== "UNCHANGED");
  const unchanged = changes.filter((c) => c.kind === "UNCHANGED");
  const count = (kind: ChangeKind): number => changes.filter((c) => c.kind === kind).length;
  if (from === to) return <p className="text-sm text-stone-600">Pick a different date to compare with {longDate(to)}.</p>;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm text-stone-700">
          From {longDate(from)} to {longDate(to)}
        </span>
        <ChangeTag kind="ADDED" count={count("ADDED")} />
        <ChangeTag kind="REMOVED" count={count("REMOVED")} />
        <ChangeTag kind="CHANGED" count={count("CHANGED")} />
        <ChangeTag kind="UNCHANGED" count={count("UNCHANGED")} />
      </div>
      {moved.length === 0 ? (
        <p className="mt-4 text-sm text-stone-600">The same rules applied on both dates.</p>
      ) : (
        <ul className="mt-4 divide-y divide-stone-100 rounded-md border border-stone-200">
          {moved.map((c) => {
            const rule = ruleOf(c);
            return (
              <li key={`${c.kind}-${rule.key}`} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <ChangeTag kind={c.kind} />
                  <button type="button" onClick={() => onSelect(rule.key)} className="text-left text-sm font-medium text-stone-900 underline-offset-2 hover:text-teal-900 hover:underline">
                    {rule.title}
                  </button>
                  <KindBadge kind={rule.spec.kind} />
                  <span className="text-xs text-stone-500">{rule.accountScope ?? WHOLE_MANDATE}</span>
                </div>
                {c.kind === "CHANGED" ? (
                  <dl className="mt-2 grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[4rem_minmax(0,1fr)]">
                    <dt className="text-stone-500">Before</dt>
                    <dd className="flex flex-wrap items-center gap-2 text-stone-700">
                      <span>
                        {describeSpec(c.before.spec)}, {timingLabel(c.before.timing)}
                      </span>
                      <DocChip docId={c.before.docId} />
                    </dd>
                    <dt className="text-stone-500">After</dt>
                    <dd className="flex flex-wrap items-center gap-2 text-stone-900">
                      <span>
                        {describeSpec(c.after.spec)}, {timingLabel(c.after.timing)}
                      </span>
                      <DocChip docId={c.after.docId} />
                    </dd>
                  </dl>
                ) : (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-stone-700">
                    <span className={c.kind === "REMOVED" ? "text-stone-500" : undefined}>
                      {describeSpec(rule.spec)}, {timingLabel(rule.timing)}
                    </span>
                    <DocChip docId={rule.docId} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {unchanged.length > 0 && (
        <Disclosure className="mt-4" summary={`${plural(unchanged.length, "unchanged rule")}`}>
          <ul className="grid gap-x-6 gap-y-1 text-sm text-stone-600 md:grid-cols-2">
            {unchanged.map((c) => (
              <li key={c.after.key}>
                <button type="button" onClick={() => onSelect(c.after.key)} className="text-left underline-offset-2 hover:text-teal-900 hover:underline">
                  {c.after.title}
                </button>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  );
}
