import clsx from "clsx";
import { ArrowRight, FileText, X } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Link } from "react-router";
import { OPEN_DATE, addDays, deadline, describeSpec, ruleHistory, timingLabel, type IsoDate, type Provision, type RuleVersion, type Span } from "@ima/core";
import type { DocumentMeta } from "../data/files.ts";
import { segment, thresholdWithin } from "../document/segments.ts";
import { longDate, periodLabel, shortDate } from "../lib/dates.ts";
import { plural } from "../lib/format.ts";
import { changeReasonLabel, documentKindLabel, provisionClock, provisionKindLabel } from "../lib/labels.ts";
import { RuleFlags } from "../ui/flags.tsx";
import { ReviewNotes } from "../ui/reviews.tsx";
import { useElementWidth } from "../ui/hooks.ts";
import { Disclosure, DocChip, ExternalLink, KindBadge, Label } from "../ui/primitives.tsx";
import { isCurrentKnowledge } from "./answer.ts";
import type { Navigate } from "./DateControls.tsx";
import { limitSteps, otherBeliefs, provisionsFor, sameTerms, WHOLE_MANDATE, type LimitPoint } from "./rules.ts";
import { dateScale } from "./timeline.ts";

export interface RuleDetailProps {
  readonly agreementId: string;
  readonly ruleKey: string;
  /** The version in force on asOf under the belief shown, or null when the rule is not in force then. */
  readonly selected: RuleVersion | null;
  readonly versions: readonly RuleVersion[];
  readonly asOf: IsoDate;
  readonly knownAt: IsoDate | null;
  readonly today: IsoDate;
  readonly documents: ReadonlyMap<string, DocumentMeta>;
  readonly provisions: Readonly<Record<string, readonly Provision[]>>;
  readonly onNavigate: Navigate;
}

export function docHref(span: Span, layer: "extracted" | "key" | "both" = "extracted"): string {
  return `/doc/${encodeURIComponent(span.docId)}?span=${span.start}-${span.end}&layer=${layer}`;
}

export function RuleDetail({ agreementId, ruleKey, selected, versions, asOf, knownAt, today, documents, provisions, onNavigate }: RuleDetailProps) {
  const history = useMemo(() => ruleHistory(versions, agreementId, ruleKey), [versions, agreementId, ruleKey]);
  const beliefs = useMemo(() => otherBeliefs(versions, ruleKey, asOf, selected), [versions, ruleKey, asOf, selected]);
  const shown = selected ?? history.at(-1) ?? versions.filter((v) => v.key === ruleKey).at(-1) ?? null;
  const belief = isCurrentKnowledge(knownAt, today) || knownAt === null ? "as the record stands today" : `as the record stood on ${longDate(knownAt)}`;

  if (shown === null) {
    return (
      <PanelShell title="Rule not found" onClose={() => onNavigate({ rule: null })}>
        <p className="text-sm text-stone-600">This agreement has no rule with the key in the link.</p>
      </PanelShell>
    );
  }

  const doc = documents.get(shown.docId);
  const { applying, others } = provisionsFor(shown, provisions[shown.docId] ?? []);

  return (
    <PanelShell title={shown.title} onClose={() => onNavigate({ rule: null })}>
      <div className="flex flex-wrap items-center gap-2">
        <KindBadge kind={shown.spec.kind} />
        <span className="text-xs text-stone-500">{shown.accountScope ?? WHOLE_MANDATE}</span>
      </div>
      {selected === null && (
        <p className="mt-3 rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-700">
          Not in force on {longDate(asOf)}, {belief}. Shown below is its {history.length > 0 ? "latest version" : "last recorded version"}.
        </p>
      )}

      <p className="mt-3 text-[15px] leading-7 text-stone-900">{describeSpec(shown.spec)}</p>
      <p className="text-sm text-stone-600">
        {capitalize(timingLabel(shown.timing))}. {selected !== null ? `In force ${periodLabel(shown.validFrom, shown.validTo)}.` : ""}
      </p>
      {shown.flags.length > 0 && <RuleFlags flags={shown.flags} withLabels className="mt-3" />}
      <ReviewNotes reviews={(doc?.reviews ?? []).filter((r) => shown.flags.includes(`REVIEWED:${r.id}`) || (r.change as { type?: string } | null)?.type === "DOCUMENT")} />

      <section className="mt-5" aria-label="Clause">
        <Label>Clause</Label>
        <ClauseQuote span={shown.span} threshold={shown.thresholdSpan} className="mt-2" />
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-600">
          <DocChip docId={shown.docId} />
          {doc !== undefined && (
            <span>
              {documentKindLabel(doc.kind)}
              {doc.effectiveFrom !== null && `, effective ${shortDate(doc.effectiveFrom)}`}, filed {shortDate(doc.filedOn)}
            </span>
          )}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
          <Link to={docHref(shown.span)} className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900">
            <FileText aria-hidden className="size-4" />
            Open in document
          </Link>
          {doc !== undefined && <ExternalLink href={doc.secExhibitUrl}>SEC exhibit</ExternalLink>}
          {doc !== undefined && <ExternalLink href={doc.secFilingUrl}>SEC filing index</ExternalLink>}
        </div>
      </section>

      <section className="mt-6" aria-label="History">
        <Label>History under current knowledge</Label>
        {history.length === 0 ? (
          <p className="mt-2 text-sm text-stone-600">Today's record has no version of this rule; it was believed only in an earlier record.</p>
        ) : (
          <>
            <StepChart history={history} asOf={asOf} today={today} />
            <ol className="mt-2 divide-y divide-stone-100 rounded-md border border-stone-200">
              {history.map((v) => {
                const current = v.validFrom <= asOf && asOf < v.validTo;
                return (
                  <li key={v.versionId}>
                    <button
                      type="button"
                      onClick={() => onNavigate({ asOf: v.validFrom })}
                      title={`Ask about ${longDate(v.validFrom)}`}
                      className={clsx("block w-full px-3 py-2 text-left text-sm hover:bg-stone-50", current && "bg-teal-50/70")}
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="text-xs font-medium text-stone-700 tabular-nums">
                          {periodLabel(v.validFrom, v.validTo)}
                          {current && <span className="ml-2 font-normal text-teal-800">in force on {shortDate(asOf)}</span>}
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="text-[11px] text-stone-500">{changeReasonLabel(v.changeReason)}</span>
                          <DocChip docId={v.docId} />
                        </span>
                      </span>
                      <span className="mt-0.5 block leading-5 text-stone-800">{describeSpec(v.spec)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </section>

      {beliefs.length > 0 && (
        <section className="mt-6" aria-label="Other beliefs about this date">
          <Label>Other beliefs about {shortDate(asOf)}</Label>
          <ul className="mt-2 space-y-2">
            {beliefs.map((v) => (
              <li key={v.versionId} className="rounded-md border border-dashed border-stone-300 px-3 py-2 text-sm">
                <div className="text-xs font-medium text-stone-700">
                  {v.txTo === OPEN_DATE ? `As the record stands today, since ${longDate(v.txFrom)}` : `As the record stood from ${longDate(v.txFrom)} to ${longDate(addDays(v.txTo, -1))}`}
                </div>
                <div className="mt-1 text-stone-800">{describeSpec(v.spec)}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                  <DocChip docId={v.docId} />
                  <span>valid {periodLabel(v.validFrom, v.validTo)}</span>
                  <span>{shown !== null && sameTerms(v, shown) ? "same terms" : "different terms"}</span>
                </div>
                {v.txTo !== OPEN_DATE && (
                  <button type="button" onClick={() => onNavigate({ knownAt: v.txFrom })} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900">
                    Show the rulebook as it stood then <ArrowRight aria-hidden className="size-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6" aria-label="Provisions">
        <Label>Provisions in {shown.docId} that apply</Label>
        {applying.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500">None of this instrument's provisions apply to all guidelines or name this rule.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {applying.map((p, i) => (
              <ProvisionItem key={`${p.kind}-${i}`} provision={p} asOf={asOf} />
            ))}
          </ul>
        )}
        {others.length > 0 && (
          <Disclosure className="mt-3" summary={`${plural(others.length, "provision")} in ${shown.docId} ${others.length === 1 ? "names" : "name"} other restrictions`}>
            <ul className="space-y-2">
              {others.map((p, i) => (
                <ProvisionItem key={`${p.kind}-o${i}`} provision={p} asOf={asOf} showTarget />
              ))}
            </ul>
          </Disclosure>
        )}
      </section>

      <section className="mt-6" aria-label="What the engine evaluates">
        <Disclosure summary="What the engine evaluates">
          <pre className="overflow-x-auto rounded-md bg-stone-900 p-3 font-mono text-[11.5px] leading-5 text-stone-100">
            {JSON.stringify({ key: shown.key, accountScope: shown.accountScope, timing: shown.timing, spec: shown.spec }, null, 2)}
          </pre>
        </Disclosure>
      </section>
    </PanelShell>
  );
}

const capitalize = (text: string): string => (text === "" ? text : `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`);

function PanelShell({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-4 py-3">
        <h3 className="text-base leading-snug font-semibold text-stone-900">{title}</h3>
        <button type="button" onClick={onClose} aria-label="Close rule detail" className="-mr-1 rounded p-1 text-stone-500 hover:bg-stone-100 hover:text-stone-800">
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <div className="px-4 py-4">{children}</div>
    </div>
  );
}

/** The quoted clause in a serif face, with the words that carry the number highlighted. */
export function ClauseQuote({ span, threshold, className, compact = false }: { span: Span; threshold: Span | null; className?: string; compact?: boolean }) {
  const range = thresholdWithin(span, threshold);
  const parts = segment(span.exact.length, range === null ? [] : [{ layer: "threshold", start: range[0], end: range[1] }]);
  return (
    <blockquote className={clsx("border-l-2 border-stone-300 pl-3 font-clause text-stone-800", compact ? "text-[14px] leading-6" : "text-[15px] leading-7", className)}>
      {parts.map((p) =>
        p.layers.has("threshold") ? (
          <mark key={p.start} className="rounded-sm bg-amber-100 px-0.5 font-semibold text-stone-950">
            {span.exact.slice(p.start, p.end)}
          </mark>
        ) : (
          <span key={p.start}>{span.exact.slice(p.start, p.end)}</span>
        ),
      )}
    </blockquote>
  );
}

function ProvisionItem({ provision, asOf, showTarget = false }: { provision: Provision; asOf: IsoDate; showTarget?: boolean }) {
  const clock = provisionClock(provision);
  const due = provision.kind === "CURE" || provision.kind === "NOTIFY" || provision.kind === "REPORT" ? deadline(asOf, provision, new Set()) : null;
  return (
    <li className="rounded-md border border-stone-200 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-stone-900">{provisionKindLabel(provision.kind)}</span>
        {clock !== null && <span className="text-xs text-stone-600 tabular-nums">{clock}</span>}
        {showTarget && provision.appliesTo !== "ALL_GUIDELINES" && <span className="text-xs text-stone-500">for {provision.appliesTo}</span>}
      </div>
      <p className="mt-1 leading-6 text-stone-700">{provision.statement}</p>
      {due !== null &&
        (due.status === "COMPUTED" ? (
          <p className="mt-1 text-xs text-stone-500 tabular-nums">
            Counted from {longDate(asOf)}, this clock would end on {longDate(due.due)} (weekends skipped, no holiday calendar applied).
          </p>
        ) : (
          <p className="mt-1 text-xs text-stone-500">No deadline is computed, because {lowerFirst(due.reason)}.</p>
        ))}
      <Link to={docHref(provision.span)} className="mt-1 inline-flex items-center gap-1 text-xs text-teal-700 hover:text-teal-900">
        Open the clause <ArrowRight aria-hidden className="size-3" />
      </Link>
    </li>
  );
}

const lowerFirst = (text: string): string => (text === "" ? text : `${text[0]?.toLowerCase() ?? ""}${text.slice(1)}`);

function valueLabel(point: LimitPoint): string {
  switch (point.unit) {
    case "PERCENT":
      return `${point.value}%`;
    case "MULTIPLE":
      return `${point.value}x`;
    case "YEARS":
      return `${point.value}y`;
    case "USD":
      return point.value >= 1e6 ? `$${(point.value / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 })}m` : `$${point.value.toLocaleString("en-US")}`;
    default:
      return String(point.value);
  }
}

/** The limit's value over time, drawn as steps, when every version has a number in the same unit. */
function StepChart({ history, asOf, today }: { history: readonly RuleVersion[]; asOf: IsoDate; today: IsoDate }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const points = limitSteps(history);
  // A flat line says nothing the table does not; draw only when the number changes.
  if (points === null || new Set(points.map((p) => p.value)).size < 2) return null;
  const height = 92;
  const top = 18;
  const bottom = height - 18;
  const first = points[0] as LimitPoint;
  const lastEnd = points.reduce((end, p) => (p.to !== OPEN_DATE && p.to > end ? p.to : end), today > asOf ? today : asOf);
  const scale = dateScale(first.from < asOf ? first.from : asOf, lastEnd, 8, Math.max(9, width - 8));
  const max = Math.max(...points.map((p) => p.value));
  const min = Math.min(0, ...points.map((p) => p.value));
  const y = (value: number): number => bottom - ((value - min) / Math.max(1e-9, max - min)) * (bottom - top);
  return (
    <div ref={ref} className="mt-2">
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`Limit over time, ${points.map((p) => `${valueLabel(p)} from ${shortDate(p.from)}`).join(", ")}`}>
          <line x1={8} x2={width - 8} y1={bottom} y2={bottom} stroke="var(--color-stone-200)" />
          {points.map((p, i) => {
            const x1 = scale.x(p.from);
            const x2 = scale.x(p.to === OPEN_DATE ? lastEnd : p.to);
            const next = points[i + 1];
            return (
              <g key={`${p.from}-${i}`}>
                <line x1={x1} x2={x2} y1={y(p.value)} y2={y(p.value)} stroke="var(--color-stone-700)" strokeWidth={2} />
                {next !== undefined && next.from === p.to && <line x1={x2} x2={x2} y1={y(p.value)} y2={y(next.value)} stroke="var(--color-stone-400)" strokeWidth={1} />}
                {(i === 0 || points[i - 1]?.value !== p.value) && (
                  <text x={Math.min(x1 + 3, width - 40)} y={y(p.value) - 5} className="fill-stone-700 text-[10.5px] tabular-nums">
                    {valueLabel(p)}
                  </text>
                )}
              </g>
            );
          })}
          <line x1={scale.x(asOf)} x2={scale.x(asOf)} y1={top - 10} y2={bottom} stroke="var(--color-teal-700)" strokeWidth={1.5} />
          <text x={8} y={height - 4} className="fill-stone-500 text-[10px] tabular-nums">
            {shortDate(scale.from)}
          </text>
          <text x={width - 8} y={height - 4} textAnchor="end" className="fill-stone-500 text-[10px] tabular-nums">
            {shortDate(scale.to)}
          </text>
        </svg>
      )}
    </div>
  );
}
