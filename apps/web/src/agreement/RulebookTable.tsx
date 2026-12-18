import clsx from "clsx";
import { describeSpec, timingLabel, type RuleVersion } from "@ima/core";
import type { DocumentMeta } from "../data/files.ts";
import { shortDate } from "../lib/dates.ts";
import { plural } from "../lib/format.ts";
import { documentKindLabel } from "../lib/labels.ts";
import { RuleFlags } from "../ui/flags.tsx";
import { DocChip, KindBadge } from "../ui/primitives.tsx";
import type { ScopeGroup } from "./rules.ts";

export function RulebookTable({
  groups,
  selectedKey,
  onSelect,
  documents,
}: {
  groups: readonly ScopeGroup[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  documents: ReadonlyMap<string, DocumentMeta>;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
            <th scope="col" className="px-4 py-2.5 font-medium">
              Rule
            </th>
            <th scope="col" className="w-[1%] px-3 py-2.5 font-medium whitespace-nowrap">
              Timing
            </th>
            <th scope="col" className="w-[1%] px-4 py-2.5 font-medium whitespace-nowrap">
              In force since
            </th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.label}>
            <tr className="border-b border-stone-200 bg-stone-50">
              <th scope="colgroup" colSpan={3} className="px-4 py-2 text-left text-xs font-semibold text-stone-700">
                {group.label}
                <span className="ml-2 font-normal text-stone-500">{plural(group.rules.length, "rule")}</span>
              </th>
            </tr>
            {group.rules.map((rule) => (
              <RuleRow key={rule.versionId} rule={rule} selected={rule.key === selectedKey} onSelect={onSelect} doc={documents.get(rule.docId)} />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function RuleRow({ rule, selected, onSelect, doc }: { rule: RuleVersion; selected: boolean; onSelect: (key: string) => void; doc: DocumentMeta | undefined }) {
  return (
    <tr
      onClick={() => onSelect(rule.key)}
      className={clsx(
        "cursor-pointer border-b border-stone-100 align-top transition-colors last:border-0",
        selected ? "bg-teal-50/70 shadow-[inset_3px_0_0_var(--color-teal-700)]" : "hover:bg-stone-50",
      )}
    >
      <td className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            aria-pressed={selected}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(rule.key);
            }}
            className={clsx("text-left font-medium underline-offset-2 hover:underline", selected ? "text-teal-900" : "text-stone-900")}
          >
            {rule.title}
          </button>
          <KindBadge kind={rule.spec.kind} />
          <RuleFlags flags={rule.flags} />
        </div>
        <div className="mt-1 leading-6 text-stone-600">{describeSpec(rule.spec)}</div>
      </td>
      <td className="px-3 py-3 whitespace-nowrap text-stone-600">{timingLabel(rule.timing)}</td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2 whitespace-nowrap">
          <span className="text-stone-700 tabular-nums">{shortDate(rule.validFrom)}</span>
          <DocChip docId={rule.docId} title={doc === undefined ? undefined : `${documentKindLabel(doc.kind)}, ${doc.title}`} />
        </div>
      </td>
    </tr>
  );
}
