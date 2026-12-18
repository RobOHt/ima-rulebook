import clsx from "clsx";
import { ChevronRight, CircleCheck, CircleX } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { describeSpec, timingLabel, type RuleSpec, type Span } from "@ima/core";
import { Missing } from "../agreement/AgreementPage.tsx";
import { agreementHref } from "../agreement/query.ts";
import type { DocFile, IndexFile } from "../data/files.ts";
import { docRequest, indexRequest, useResource } from "../data/load.ts";
import { longDate } from "../lib/dates.ts";
import { plural, seconds, usd } from "../lib/format.ts";
import { disqualificationLabel, documentKindLabel, effectLabel, provisionClock, provisionKindLabel } from "../lib/labels.ts";
import { ReviewNotes } from "../ui/reviews.tsx";
import { RuleFlags } from "../ui/flags.tsx";
import { useTitle } from "../ui/hooks.ts";
import { Badge, Disclosure, DocChip, ExternalLink, KindBadge, Label, Loaded, NotStated, Page, Segmented, SplitBadge } from "../ui/primitives.tsx";
import { DocumentText } from "./DocumentText.tsx";
import { parseSpanParam, type Mark } from "./segments.ts";

type LayerChoice = "extracted" | "key" | "both";
const LAYERS: ReadonlyArray<{ value: LayerChoice; label: string }> = [
  { value: "extracted", label: "Extracted" },
  { value: "key", label: "Answer key" },
  { value: "both", label: "Both" },
];

const readLayer = (value: string | null): LayerChoice => (value === "key" || value === "both" ? value : "extracted");

export function DocumentPage() {
  const { docId = "" } = useParams();
  const doc = useResource(docId === "" ? null : docRequest(docId));
  const index = useResource(indexRequest);
  useTitle(doc.status === "ready" ? `${doc.data.docId} ${doc.data.title}` : docId);
  return (
    <Page className="pt-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-sm text-stone-500">
        <Link to="/agreements" className="hover:text-stone-800">
          Agreements
        </Link>
        {doc.status === "ready" && (
          <>
            <ChevronRight aria-hidden className="size-3.5" />
            <Link to={agreementHref(doc.data.agreementId)} className="truncate hover:text-stone-800">
              {index.status === "ready" ? (index.data.agreements.find((a) => a.id === doc.data.agreementId)?.title ?? doc.data.agreementId) : doc.data.agreementId}
            </Link>
          </>
        )}
        <ChevronRight aria-hidden className="size-3.5" />
        <span className="text-stone-700">{docId}</span>
      </nav>
      {index.status === "ready" && !index.data.documents.some((d) => d.docId === docId) ? (
        <Missing what="document" id={docId} />
      ) : (
        <Loaded resource={doc} label="Loading the document">
          {(data) => <DocumentView doc={data} index={index.status === "ready" ? index.data : null} />}
        </Loaded>
      )}
    </Page>
  );
}

function DocumentView({ doc, index }: { doc: DocFile; index: IndexFile | null }) {
  const [params, setParams] = useSearchParams();
  const layer = readLayer(params.get("layer"));
  const focus = parseSpanParam(params.get("span"), doc.text.length);
  const [flash, setFlash] = useState(0);
  const showExtracted = layer !== "key";
  const showKey = layer !== "extracted";
  const summary = index?.agreements.find((a) => a.id === doc.agreementId);

  const update = useCallback(
    (patch: Record<string, string | null>) =>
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
      ),
    [setParams],
  );

  const goTo = (span: { start: number; end: number }): void => {
    update({ span: `${span.start}-${span.end}` });
    setFlash((n) => n + 1);
  };

  const marks = useMemo(() => {
    const list: Mark[] = [];
    if (showExtracted) {
      for (const r of doc.rules) {
        list.push({ layer: "rule", start: r.span.start, end: r.span.end, label: `Extracted rule. ${r.title}` });
        if (r.thresholdSpan !== null) list.push({ layer: "threshold", start: r.thresholdSpan.start, end: r.thresholdSpan.end });
      }
    }
    if (showKey && doc.gold !== null) {
      for (const g of doc.gold.rules) if (g.span !== null) list.push({ layer: "key", start: g.span.start, end: g.span.end, label: `Answer key rule. ${g.title}` });
    }
    if (doc.effectSpan !== null) list.push({ layer: "effective", start: doc.effectSpan.start, end: doc.effectSpan.end, label: "Effective date" });
    if (focus !== null) list.push({ layer: "focus", start: focus.start, end: focus.end });
    return list;
  }, [doc, showExtracted, showKey, focus?.start, focus?.end]);

  // Scroll to the focused span on load and whenever a rule is picked, then flash it.
  const focusKey = focus === null ? null : `${focus.start}-${focus.end}`;
  useEffect(() => {
    if (focusKey === null) return;
    const frame = requestAnimationFrame(() => {
      const start = document.querySelector<HTMLElement>("[data-focus-start]");
      if (start === null) return;
      // Glide to a nearby clause; jump to a far one, which a long filing would otherwise take seconds to reach.
      const distance = Math.abs(start.getBoundingClientRect().top - window.innerHeight / 2);
      start.scrollIntoView({ block: "center", behavior: flash === 0 || distance > 2 * window.innerHeight ? "auto" : "smooth" });
      for (const el of document.querySelectorAll<HTMLElement>("[data-focus]")) {
        el.classList.remove("mark-flash");
        void el.offsetWidth;
        el.classList.add("mark-flash");
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [focusKey, flash]);

  // The answer key scores the extraction, so it is compared with the extracted reading, before review.
  const goldEffectiveRight = doc.gold === null ? null : doc.gold.effectiveFrom === doc.extracted.effectiveFrom;
  const goldEffectRight = doc.gold === null ? null : doc.gold.guidelineEffect === doc.extracted.guidelineEffect;
  const reviewedFacts =
    doc.extracted.guidelineEffect !== doc.effect || doc.extracted.effectiveFrom !== doc.effectiveFrom || doc.extracted.effectiveTo !== doc.effectiveTo;
  const focusId = (span: Span | null): boolean => span !== null && focus !== null && span.start === focus.start && span.end === focus.end;

  return (
    <div className="mt-4 grid gap-8 lg:grid-cols-[380px_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-88px)] lg:self-start lg:overflow-y-auto lg:pr-2">
        <div className="flex flex-wrap items-center gap-2">
          <DocChip docId={doc.docId} />
          <span className="text-sm text-stone-600">{documentKindLabel(doc.kind)}</span>
          <SplitBadge split={summary?.split ?? null} />
        </div>
        <h1 className="mt-2 text-xl leading-snug font-semibold tracking-tight text-stone-900">{doc.title}</h1>

        <ReviewNotes reviews={doc.reviews} onQuote={goTo} ruleTitles={new Map(doc.rules.map((r) => [r.key, r.title]))} />
        <dl className="mt-4 divide-y divide-stone-100 border-y border-stone-100">
          <MetaRow label="Effective">
            {doc.effectiveFrom === null ? <NotStated /> : longDate(doc.effectiveFrom)}
            {doc.effectSpan !== null && (
              <button type="button" onClick={() => goTo(doc.effectSpan as Span)} className="mt-1 block text-left font-clause text-[13.5px] leading-6 text-stone-600 hover:text-teal-900">
                <span className="rounded-sm bg-amber-100 px-0.5">“{doc.effectSpan.exact}”</span>
              </button>
            )}
          </MetaRow>
          {doc.effectiveTo !== null && <MetaRow label="Ends">{longDate(doc.effectiveTo)}</MetaRow>}
          <MetaRow label="Dated as of">{doc.datedAsOf === null ? <NotStated /> : longDate(doc.datedAsOf)}</MetaRow>
          <MetaRow label="Filed">{longDate(doc.filedOn)}</MetaRow>
          <MetaRow label="Effect">{effectLabel(doc.effect)}</MetaRow>
          {reviewedFacts && (
            <MetaRow label="Extracted">
              <span className="text-stone-600">
                {effectLabel(doc.extracted.guidelineEffect)}, effective {doc.extracted.effectiveFrom === null ? "not stated" : longDate(doc.extracted.effectiveFrom)}
                {doc.extracted.effectiveTo === null ? ", no end stated" : `, ends ${longDate(doc.extracted.effectiveTo)}`}. A reviewer corrected this reading.
              </span>
            </MetaRow>
          )}
          <MetaRow label="Prior instruments">{doc.priorInstruments === null ? <NotStated /> : doc.priorInstruments}</MetaRow>
          {doc.gold !== null && (
            <MetaRow label="Answer key">
              <KeyCheck right={goldEffectiveRight}>Effective {doc.gold.effectiveFrom === null ? "not stated" : longDate(doc.gold.effectiveFrom)}</KeyCheck>
              <KeyCheck right={goldEffectRight}>{effectLabel(doc.gold.guidelineEffect)}</KeyCheck>
            </MetaRow>
          )}
          <MetaRow label="Sources">
            <div className="flex flex-col gap-1">
              <ExternalLink href={doc.secExhibitUrl}>SEC exhibit</ExternalLink>
              <ExternalLink href={doc.secFilingUrl}>SEC filing index</ExternalLink>
            </div>
          </MetaRow>
          <MetaRow label="File SHA-256">
            <span className="font-mono text-[11px] break-all text-stone-600">{doc.sha256}</span>
          </MetaRow>
          <MetaRow label="Text SHA-256">
            <span className="font-mono text-[11px] break-all text-stone-600">{doc.textSha256}</span>
          </MetaRow>
          <MetaRow label="Extraction">
            <span className="tabular-nums">
              {usd(doc.costUsd)}, {seconds(doc.durationMs)}, {doc.textChars.toLocaleString("en-US")} characters
            </span>
          </MetaRow>
          {doc.flags.length > 0 && (
            <MetaRow label="Document flags">
              <span className="font-mono text-[11px] text-stone-600">{doc.flags.join(", ")}</span>
            </MetaRow>
          )}
        </dl>

        <div className="mt-6 flex items-center justify-between gap-3">
          <Label>Rules</Label>
          <Segmented label="Highlight layer" options={LAYERS} value={layer} onChange={(value) => update({ layer: value === "extracted" ? null : value })} />
        </div>

        {showExtracted && (
          <RuleList
            title={`Extracted (${doc.rules.length})`}
            empty="The extractor kept no rules from this document."
            items={doc.rules.map((r) => ({ id: `${r.key}-${r.span.start}`, title: r.title, spec: r.spec, timing: r.timing, scope: r.accountScope, span: r.span, flags: r.flags, badge: null }))}
            onPick={goTo}
            isFocused={focusId}
          />
        )}
        {showKey &&
          (doc.gold === null ? (
            <p className="mt-4 text-sm text-stone-500">This document has no answer key.</p>
          ) : (
            <RuleList
              title={`Answer key (${doc.gold.rules.length})`}
              empty="The answer key has no rules for this document."
              items={doc.gold.rules.map((g, i) => ({ id: `${g.key}-${i}`, title: g.title, spec: g.spec, timing: g.timing, scope: g.accountScope, span: g.span, flags: [], badge: g.importance }))}
              onPick={goTo}
              isFocused={focusId}
              dashed
            />
          ))}

        {doc.provisions.length > 0 && (
          <Disclosure className="mt-5" summary={`Provisions (${doc.provisions.length})`}>
            <ul className="space-y-2">
              {doc.provisions.map((p, i) => (
                <li key={`${p.kind}-${i}`}>
                  <button type="button" onClick={() => goTo(p.span)} className="w-full rounded-md border border-stone-200 px-3 py-2 text-left text-sm hover:border-teal-600">
                    <span className="font-medium text-stone-900">{provisionKindLabel(p.kind)}</span>
                    {provisionClock(p) !== null && <span className="ml-2 text-xs text-stone-500">{provisionClock(p)}</span>}
                    <span className="mt-0.5 block text-xs leading-5 text-stone-600">{p.statement}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Disclosure>
        )}

        <Disclosure className="mt-4" summary={`Disqualified candidates (${doc.disqualified.length})`}>
          {doc.disqualified.length === 0 ? (
            <p className="text-sm text-stone-500">Every candidate rule quoted words found in the filing and carried its number in them.</p>
          ) : (
            <ul className="space-y-2">
              {doc.disqualified.map((d, i) => (
                <li key={`${d.title}-${i}`} className="rounded-md border border-rose-200 bg-rose-50/50 px-3 py-2 text-sm">
                  <div className="font-medium text-stone-900">{d.title}</div>
                  <div className="mt-0.5 text-xs text-rose-800">
                    {disqualificationLabel(d.reason)}
                    {d.detail !== undefined && `, ${d.detail}`}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Disclosure>
      </aside>

      <article className="min-w-0" aria-label="Document text">
        <div className="sticky top-14 z-10 -mx-1 mb-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-stone-200 bg-stone-50 px-1 py-2.5 text-xs text-stone-600">
          {showExtracted && <Swatch className="mark-rule">Extracted rule</Swatch>}
          {showKey && <Swatch className="mark-key mark-key-start mark-key-end">Answer key rule</Swatch>}
          {showExtracted && <Swatch className="mark-threshold">Threshold words</Swatch>}
          <Swatch className="mark-effective">Effective date</Swatch>
          {focus !== null && <Swatch className="mark-focus">Linked clause</Swatch>}
          {focus !== null && (
            <button type="button" onClick={() => update({ span: null })} className="ml-auto text-teal-700 hover:text-teal-900">
              Clear the linked clause
            </button>
          )}
        </div>
        <div className="rounded-lg border border-stone-200 bg-white px-6 py-6 sm:px-10">
          <DocumentText text={doc.text} marks={marks} />
        </div>
      </article>
    </div>
  );
}

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3 py-2 text-sm">
      <dt className="text-stone-500">{label}</dt>
      <dd className="min-w-0 text-stone-900">{children}</dd>
    </div>
  );
}

function KeyCheck({ right, children }: { right: boolean | null; children: ReactNode }) {
  if (right === null) return <div>{children}</div>;
  return (
    <div className={clsx("flex items-start gap-1.5", right ? "text-stone-800" : "text-rose-800")}>
      {right ? <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-700" /> : <CircleX aria-hidden className="mt-0.5 size-4 shrink-0 text-rose-700" />}
      <span>
        {children}
        <span className="sr-only">{right ? ", the extraction agrees" : ", the extraction differs"}</span>
        {!right && <span className="ml-1 text-xs text-rose-700">(the extraction differs)</span>}
      </span>
    </div>
  );
}

function Swatch({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={clsx("inline-block h-3.5 w-6 rounded-[2px]", className)} />
      {children}
    </span>
  );
}

interface ListItem {
  readonly id: string;
  readonly title: string;
  readonly spec: RuleSpec;
  readonly timing: Parameters<typeof timingLabel>[0];
  readonly scope: string | null;
  readonly span: Span | null;
  readonly flags: readonly string[];
  readonly badge: "KEY" | "MINOR" | null;
}

function RuleList({ title, empty, items, onPick, isFocused, dashed = false }: { title: string; empty: string; items: readonly ListItem[]; onPick: (span: Span) => void; isFocused: (span: Span | null) => boolean; dashed?: boolean }) {
  return (
    <div className="mt-4">
      <div className="mb-2 text-xs font-medium text-stone-700">{title}</div>
      {items.length === 0 ? (
        <p className="text-sm text-stone-500">{empty}</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => {
            const focused = isFocused(item.span);
            const body = (
              <>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-stone-900">{item.title}</span>
                  <KindBadge kind={item.spec.kind} />
                  {item.badge !== null && <Badge tone={item.badge === "KEY" ? "dark" : "neutral"}>{item.badge === "KEY" ? "Key rule" : "Minor"}</Badge>}
                  <RuleFlags flags={item.flags} />
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-stone-600">
                  {describeSpec(item.spec)}, {timingLabel(item.timing)}
                  {item.scope !== null && <span className="text-stone-500">. Account {item.scope}</span>}
                </span>
              </>
            );
            return (
              <li key={item.id}>
                {item.span === null ? (
                  <div className="rounded-md border border-stone-200 px-3 py-2 text-sm">
                    {body}
                    <span className="mt-1 block text-xs text-rose-700">Quote not found in this text</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPick(item.span as Span)}
                    aria-current={focused ? "true" : undefined}
                    className={clsx(
                      "w-full rounded-md border px-3 py-2 text-left text-sm transition-colors",
                      dashed ? "border-dashed" : "",
                      focused ? "border-teal-700 bg-teal-50/70" : "border-stone-200 hover:border-teal-600 hover:bg-white",
                    )}
                  >
                    {body}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
