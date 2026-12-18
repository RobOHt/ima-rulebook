import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import type { EvalsFile, IndexFile, PerDocument, RunHeadline } from "../data/files.ts";
import { evalsRequest, indexRequest, useResource } from "../data/load.ts";
import { pct, plural, seconds, usd } from "../lib/format.ts";
import { isRuleKind, ruleKindLabel } from "../lib/labels.ts";
import { useTitle } from "../ui/hooks.ts";
import { Card, Disclosure, Loaded, Page, SectionHeader, Segmented, SplitBadge } from "../ui/primitives.tsx";
import { Markdown } from "../ui/Markdown.tsx";
import { AsOfSection } from "./AsOfSection.tsx";
import { buildDots, type SplitFilter } from "./dots.ts";
import { DotView } from "./DotView.tsx";
import { RunsTable } from "./RunsTable.tsx";
import type { RunScope } from "./runs.ts";

export function EvalsPage() {
  useTitle("Evals");
  const evals = useResource(evalsRequest);
  const index = useResource(indexRequest);
  return (
    <Page className="pt-10">
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Evals</h1>
      <div className="mt-3 max-w-3xl space-y-3 text-[15px] leading-7 text-stone-600">
        <p>
          Every figure here comes from a deterministic scorer that compares the extraction with an answer key. Detection asks whether each restriction in the key was found. Strict asks whether it was
          found with its kind, subject, number, comparator and unit all right. As of accuracy compiles both into rulebooks and asks whether they give the same rules on probe dates, which are every
          effective date, the day before it, the midpoints between instruments and the record dates around retroactive filings.
        </p>
        <p>
          The answer key was written from the filings by separate passes and audited on the dev agreements only, following Ode's method of auditing a key before tuning against it. Prompts were tuned on
          dev; the holdout agreements were scored and never inspected.{" "}
          {evals.status === "ready" ? (
            <>
              The final run is <span className="font-mono text-[13px] text-stone-800">{evals.data.finalRun}</span>.
            </>
          ) : (
            "The final run is marked in the table."
          )}{" "}
          Quote grounding disqualifies any extracted rule whose quote is not found in the filing or whose number is not in the words it quotes.
        </p>
      </div>
      {evals.status === "ready" && index.status === "ready" ? (
        <EvalsBody evals={evals.data} index={index.data} />
      ) : (
        <Loaded resource={evals.status === "ready" ? index : evals} label="Loading the eval results">
          {() => null}
        </Loaded>
      )}
    </Page>
  );
}

const SCOPES: ReadonlyArray<{ value: RunScope; label: string }> = [
  { value: "overall", label: "Overall" },
  { value: "dev", label: "Dev" },
  { value: "holdout", label: "Holdout" },
];

function EvalsBody({ evals, index }: { evals: EvalsFile; index: IndexFile }) {
  const [params, setParams] = useSearchParams();
  const scopeParam = params.get("split");
  const scope: RunScope = scopeParam === "dev" || scopeParam === "holdout" ? scopeParam : "overall";
  const dotsParam = params.get("dots");
  const dotFilter: SplitFilter = dotsParam === "dev" || dotsParam === "holdout" ? dotsParam : "all";
  const selectedDot = params.get("dot");
  const set = (patch: Record<string, string | null>): void =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );

  const final = evals.runs.find((r) => r.run === evals.finalRun) ?? null;
  const splitOf = useMemo(() => {
    const map = new Map(index.agreements.map((a) => [a.id, a.split]));
    return (id: string) => map.get(id) ?? null;
  }, [index]);
  const dots = useMemo(() => buildDots(evals.perDocument, splitOf), [evals, splitOf]);

  return (
    <>
      <section className="mt-12" aria-labelledby="runs">
        <SectionHeader
          id="runs"
          title="Runs"
          description={`${plural(evals.runs.length, "scored run")}. A run with a sample number repeats its prompt version with a fresh sample from the model. Dev and holdout figures are shown for the measures the scorer splits.`}
          actions={<Segmented label="Scope" options={SCOPES} value={scope} onChange={(value) => set({ split: value === "overall" ? null : value })} />}
        />
        <RunsTable runs={evals.runs} finalRun={evals.finalRun} scope={scope} />
      </section>

      {final !== null && (
        <section className="mt-14" aria-labelledby="final">
          <SectionHeader id="final" title="Final run by kind and slot" description={`Run ${final.run}, all ${final.documents} documents.`} />
          <div className="grid gap-5 lg:grid-cols-2">
            <ByKind run={final} />
            <Slots run={final} />
          </div>
        </section>
      )}

      <section className="mt-14" aria-labelledby="dots">
        <SectionHeader
          id="dots"
          title="Every rule in the answer key"
          description="One dot per answer key rule, plus one per extracted rule the key does not have, grouped by the key's kind. Select a dot to compare the two side by side."
        />
        <DotView dots={dots} filter={dotFilter} onFilter={(f) => set({ dots: f === "all" ? null : f })} selectedId={selectedDot} onSelect={(id) => set({ dot: id })} agreements={index.agreements} />
      </section>

      {final !== null && (
        <section className="mt-14" aria-labelledby="asof">
          <SectionHeader
            id="asof"
            title="As of accuracy"
            description="The compiled rulebook against the rulebook compiled from the answer key with the same code, on every probe date of the final run."
          />
          <AsOfSection run={final} probes={evals.probes} agreements={index.agreements} />
        </section>
      )}

      {final !== null && (
        <section className="mt-14" aria-labelledby="cost">
          <SectionHeader id="cost" title="Cost and latency" description="Extraction cost of the final run, from the model's own usage report for each document." />
          <CostSection run={final} perDocument={evals.perDocument} index={index} />
        </section>
      )}

      <section className="mt-14" aria-labelledby="audit">
        <SectionHeader id="audit" title="Answer key audit" description="How the dev answer key was audited before any tuning, every change to it, and the conventions it follows." />
        <AuditDisclosure markdown={evals.keyAuditMarkdown} />
      </section>
    </>
  );
}

function ByKind({ run }: { run: RunHeadline }) {
  const rows = Object.entries(run.byKind ?? {}).sort(([, a], [, b]) => b.gold - a.gold);
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
            <th scope="col" className="px-4 py-2.5 font-medium">
              Kind
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Key rules
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Recall
            </th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">
              Precision
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">
              Strict recall
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([kind, m]) => (
            <tr key={kind} className="border-b border-stone-100 last:border-0">
              <th scope="row" className="px-4 py-2 text-left font-normal text-stone-800">
                {isRuleKind(kind) ? ruleKindLabel(kind) : kind}
              </th>
              <td className="px-3 py-2 text-right text-stone-600">{m.gold}</td>
              <td className="px-3 py-2 text-right">{pct(m.recall)}</td>
              <td className="px-3 py-2 text-right">{pct(m.precision)}</td>
              <td className="px-4 py-2 text-right font-medium">{pct(m.strictRecall)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

const SLOT_ORDER: ReadonlyArray<{ key: string; label: string; strict: boolean }> = [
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

function Slots({ run }: { run: RunHeadline }) {
  const slots = run.slots ?? {};
  const known = SLOT_ORDER.filter((s) => slots[s.key] !== undefined);
  const extra = Object.keys(slots)
    .filter((k) => !SLOT_ORDER.some((s) => s.key === k))
    .map((k) => ({ key: k, label: k, strict: false }));
  return (
    <Card className="p-4">
      <h3 className="text-sm font-semibold text-stone-900">Slot accuracy on matched rules</h3>
      <ul className="mt-3 space-y-2">
        {[...known, ...extra].map((s) => {
          const slot = slots[s.key];
          const accuracy = slot?.accuracy ?? null;
          return (
            <li key={s.key} className="grid grid-cols-[8.5rem_minmax(0,1fr)_7rem] items-center gap-3 text-sm">
              <span className="text-stone-700">
                {s.label}
                {s.strict && <span className="ml-1.5 text-[11px] text-stone-400">strict</span>}
              </span>
              <span className="h-2.5 overflow-hidden rounded-full bg-stone-100" aria-hidden>
                <span className="block h-full rounded-full bg-stone-700" style={{ width: `${(accuracy ?? 0) * 100}%` }} />
              </span>
              <span className="text-right text-stone-800 tabular-nums">
                {pct(accuracy)} <span className="text-xs text-stone-500">n={slot?.n ?? 0}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs leading-5 text-stone-500">
        Each slot is scored only where the key states it, so the number of pairs differs by slot. Account scope and canonical key decide whether an amendment replaces the right rule.
      </p>
    </Card>
  );
}

function CostSection({ run, perDocument, index }: { run: RunHeadline; perDocument: readonly PerDocument[]; index: IndexFile }) {
  const rows = index.agreements
    .map((a) => {
      const docs = perDocument.filter((d) => d.agreementId === a.id);
      const cost = docs.reduce((s, d) => s + d.costUsd, 0);
      const latencies = docs.map((d) => d.durationMs).sort((x, y) => x - y);
      const median = latencies.length === 0 ? null : (latencies[Math.floor((latencies.length - 1) / 2)] ?? null);
      return { agreement: a, documents: docs.length, cost, median };
    })
    .filter((r) => r.documents > 0);
  return (
    <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
        <CostStat label="Total" value={usd(run.cost.totalUsd)} detail={`${run.documents} documents`} />
        <CostStat label="Per document" value={usd(run.cost.perDocumentUsd)} detail="mean" />
        <CostStat label="Median latency" value={seconds(run.cost.medianLatencyMs)} detail="per document" />
      </dl>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
              <th scope="col" className="px-4 py-2.5 font-medium">
                Agreement
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">
                Documents
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">
                Cost
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">
                Per document
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Median latency
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.agreement.id} className="border-b border-stone-100 last:border-0">
                <th scope="row" className="px-4 py-2 text-left font-normal text-stone-800">
                  <span className="inline-flex items-center gap-2">
                    {r.agreement.title}
                    <SplitBadge split={r.agreement.split} />
                  </span>
                </th>
                <td className="px-3 py-2 text-right text-stone-600">{r.documents}</td>
                <td className="px-3 py-2 text-right">{usd(r.cost)}</td>
                <td className="px-3 py-2 text-right">{usd(r.cost / r.documents)}</td>
                <td className="px-4 py-2 text-right">{r.median === null ? "n/a" : seconds(r.median)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function CostStat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
      <dt className="text-xs text-stone-500">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 tabular-nums">{value}</dd>
      <dd className="text-xs text-stone-500">{detail}</dd>
    </div>
  );
}

function AuditDisclosure({ markdown }: { markdown: string }) {
  const [opened, setOpened] = useState(false);
  if (markdown.trim() === "") return <p className="text-sm text-stone-500">The key audit is not in this export.</p>;
  return (
    <Card className="px-4 py-3 sm:px-5">
      <Disclosure summary="Read the key audit" onToggle={(open) => open && setOpened(true)}>
        {opened && <Markdown source={markdown} headingOffset={1} className="pb-4" />}
      </Disclosure>
    </Card>
  );
}
