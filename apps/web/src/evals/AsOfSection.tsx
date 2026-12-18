import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { agreementHref } from "../agreement/query.ts";
import type { AgreementSummary, Probe, RunHeadline } from "../data/files.ts";
import { shortDate } from "../lib/dates.ts";
import { pct, plural } from "../lib/format.ts";
import { Card, SplitBadge } from "../ui/primitives.tsx";
import { describeSignature } from "./signature.ts";

export function AsOfSection({ run, probes, agreements }: { run: RunHeadline; probes: readonly Probe[]; agreements: readonly AgreementSummary[] }) {
  const [filter, setFilter] = useState("all");
  const titleOf = (id: string): string => agreements.find((a) => a.id === id)?.title ?? id;
  const perAgreement = useMemo(
    () =>
      agreements
        .map((a) => {
          const own = probes.filter((p) => p.agreementId === a.id);
          return { agreement: a, total: own.length, exact: own.filter((p) => p.exact).length };
        })
        .filter((row) => row.total > 0),
    [agreements, probes],
  );
  const failing = probes.filter((p) => !p.exact && (filter === "all" || p.agreementId === filter));
  const groups = perAgreement.map(({ agreement }) => ({ agreement, probes: failing.filter((p) => p.agreementId === agreement.id) })).filter((g) => g.probes.length > 0);
  const asOf = run.asOf;

  return (
    <div className="space-y-5">
      {asOf !== undefined && (
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Probe dates with the exact rulebook" value={pct(asOf.exact)} detail={`${asOf.probes} probes`} />
          <Stat label="Probes as the record stood" value={pct(asOf.knownAtExact)} detail={`${asOf.knownAtProbes} probes around retroactive filings`} />
          <Stat label="Rules right at probe dates, recall" value={pct(asOf.ruleRecall)} detail="key rules the compiled rulebook has" />
          <Stat label="Rules right at probe dates, precision" value={pct(asOf.rulePrecision)} detail="compiled rules that are in the key" />
        </dl>
      )}

      <Card className="p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-stone-900">Exact rulebooks by agreement</h3>
        <ul className="mt-3 space-y-2.5">
          {perAgreement.map(({ agreement, total, exact }) => {
            const share = total === 0 ? 0 : exact / total;
            return (
              <li key={agreement.id} className="grid items-center gap-x-4 gap-y-1 text-sm md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)_7.5rem]">
                <span className="flex min-w-0 items-center gap-2">
                  <Link to={agreementHref(agreement.id)} className="truncate text-stone-800 underline-offset-2 hover:text-teal-800 hover:underline">
                    {agreement.title}
                  </Link>
                  <SplitBadge split={agreement.split} />
                </span>
                <span className="h-2.5 overflow-hidden rounded-full bg-stone-100" aria-hidden>
                  <span className="block h-full rounded-full bg-stone-700" style={{ width: `${share * 100}%` }} />
                </span>
                <span className="text-right text-stone-700 tabular-nums">
                  {pct(share, 0)} <span className="text-stone-500">({exact} of {total})</span>
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-stone-900">
            Failing probes <span className="font-normal text-stone-500">{plural(failing.length, "probe")}</span>
          </h3>
          <label className="flex min-w-0 items-center gap-2 text-sm text-stone-600">
            Agreement
            <select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 w-full max-w-[13rem] min-w-0 rounded-md border border-stone-300 bg-white px-2 text-sm text-stone-900 sm:max-w-[22rem]">
              <option value="all">All agreements</option>
              {perAgreement.map(({ agreement }) => (
                <option key={agreement.id} value={agreement.id}>
                  {agreement.title}
                </option>
              ))}
            </select>
          </label>
        </div>
        {failing.length === 0 ? (
          <p className="px-4 py-6 text-sm text-stone-600">Every probe for this selection matches the answer key's rulebook exactly.</p>
        ) : (
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead className="sticky top-0 z-10 bg-white">
                <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium">
                    Record as of
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium" title="Rules in force in the key's rulebook, qualitative rules left out">
                    Key
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium" title="Rules in force in the compiled rulebook, qualitative rules left out">
                    Compiled
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium">
                    Missing from the compiled rulebook
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium">
                    Extra in the compiled rulebook
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              {groups.map(({ agreement, probes: own }) => (
                <tbody key={agreement.id}>
                  <tr className="border-b border-stone-200 bg-stone-50">
                    <th scope="colgroup" colSpan={7} className="px-4 py-2 text-left text-xs font-semibold text-stone-700">
                      <span className="inline-flex items-center gap-2">
                        {agreement.title}
                        <SplitBadge split={agreement.split} />
                        <span className="font-normal text-stone-500">{plural(own.length, "failing probe")}</span>
                      </span>
                    </th>
                  </tr>
                {own.map((p) => (
                  <tr key={`${p.agreementId}-${p.date}-${p.knownAt ?? "now"}`} className="border-b border-stone-100 align-top last:border-0 hover:bg-stone-50">
                    <td className="px-4 py-2 whitespace-nowrap text-stone-700 tabular-nums">{shortDate(p.date)}</td>
                    <td className="px-2 py-2 whitespace-nowrap text-stone-600 tabular-nums">{p.knownAt === null ? "today" : shortDate(p.knownAt)}</td>
                    <td className="px-2 py-2 text-right text-stone-700 tabular-nums">{p.goldCount}</td>
                    <td className="px-2 py-2 text-right text-stone-700 tabular-nums">{p.foundCount}</td>
                    <td className="px-2 py-2">
                      <SignatureList items={p.missing} />
                    </td>
                    <td className="px-2 py-2">
                      <SignatureList items={p.extra} />
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <Link
                        to={agreementHref(p.agreementId, { asOf: p.date, knownAt: p.knownAt })}
                        className="inline-flex items-center gap-1 text-teal-700 hover:text-teal-900"
                        aria-label={`Open ${titleOf(p.agreementId)} on ${shortDate(p.date)}`}
                      >
                        Open <ArrowRight aria-hidden className="size-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
        <p className="border-t border-stone-100 px-4 py-2.5 text-xs leading-5 text-stone-500">
          Probes compare rules by kind, subject and bound; qualitative rules are left out of this comparison. Each probe opens the agreement view at its date.
        </p>
      </Card>
    </div>
  );
}

function SignatureList({ items }: { items: readonly string[] }) {
  if (items.length === 0) return <span className="text-stone-400">none</span>;
  const shown = items.slice(0, 4);
  return (
    <ul className="space-y-0.5 text-stone-700">
      {shown.map((s, i) => (
        <li key={`${s}-${i}`} title={s}>
          {describeSignature(s)}
        </li>
      ))}
      {items.length > shown.length && <li className="text-stone-500">and {items.length - shown.length} more</li>}
    </ul>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 tabular-nums">{value}</dd>
      <dd className="text-xs text-stone-500">{detail}</dd>
    </div>
  );
}
