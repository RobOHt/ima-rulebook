import clsx from "clsx";
import { ChevronRight, GitCompareArrows, Info, MousePointerClick } from "lucide-react";
import { useCallback, useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { diffRulebooks, rulebookAsOf, type IsoDate } from "@ima/core";
import type { AgreementSummary, IndexFile, RulebookFile } from "../data/files.ts";
import { hasHoldings, indexRequest, rulebookRequest, useResource } from "../data/load.ts";
import { finalRunOf } from "../home/facts.ts";
import { isIsoDate, longDate, shortDate } from "../lib/dates.ts";
import { pct, plural } from "../lib/format.ts";
import { useTitle, useToday } from "../ui/hooks.ts";
import { Card, Disclosure, Loaded, NotStated, Page, SectionHeader, SplitBadge } from "../ui/primitives.tsx";
import { answerSentences, isCurrentKnowledge } from "./answer.ts";
import { ComparePanel } from "./ComparePanel.tsx";
import { DateControls, type Navigate } from "./DateControls.tsx";
import { PortfolioCheck } from "./PortfolioCheck.tsx";
import { readAgreementQuery, sixMonthsEarlier, writeAgreementQuery, type AgreementQuery } from "./query.ts";
import { RuleDetail } from "./RuleDetail.tsx";
import { RulebookTable } from "./RulebookTable.tsx";
import { documentMap, groupByScope, sourceDocIds } from "./rules.ts";
import { Timeline } from "./Timeline.tsx";

export function AgreementPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const query = useMemo(() => readAgreementQuery(params, today), [params, today]);
  const book = useResource(id === "" ? null : rulebookRequest(id));
  const index = useResource(indexRequest);
  useTitle(book.status === "ready" ? book.data.agreement.title : "Agreement");

  const navigate: Navigate = useCallback(
    (patch, mode = "push") => setParams((prev) => writeAgreementQuery(prev, patch), { replace: mode === "replace", preventScrollReset: true }),
    [setParams],
  );

  return (
    <Page className="pt-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-sm text-stone-500">
        <Link to="/agreements" className="hover:text-stone-800">
          Agreements
        </Link>
        <ChevronRight aria-hidden className="size-3.5" />
        <span className="truncate text-stone-700">{book.status === "ready" ? book.data.agreement.title : id}</span>
      </nav>
      {index.status === "ready" && !index.data.agreements.some((a) => a.id === id) ? (
        <Missing what="agreement" id={id} />
      ) : (
        <Loaded resource={book} label="Loading the rulebook">
          {(data) => <AgreementView id={id} book={data} index={index.status === "ready" ? index.data : null} query={query} today={today} navigate={navigate} />}
        </Loaded>
      )}
    </Page>
  );
}

/** A link to an id that is not in this export. */
export function Missing({ what, id }: { what: "agreement" | "document"; id: string }) {
  return (
    <div className="mt-8 max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">No {what} with this id</h1>
      <p className="mt-2 text-[15px] leading-7 text-stone-600">
        This export has no {what} called <span className="font-mono text-[14px] text-stone-800">{id}</span>.{" "}
        <Link to="/agreements" className="text-teal-700 underline-offset-2 hover:underline">
          See every agreement and document
        </Link>
        .
      </p>
    </div>
  );
}

function AgreementView({ id, book, index, query, today, navigate }: { id: string; book: RulebookFile; index: IndexFile | null; query: AgreementQuery; today: IsoDate; navigate: Navigate }) {
  const { asOf, knownAt, compare, rule } = query;
  const summary: AgreementSummary | undefined = index?.agreements.find((a) => a.id === id);
  const documents = book.documents;
  const docs = useMemo(() => documentMap(documents), [documents]);
  const accountScopes = useMemo(() => book.agreement.accounts.map((a) => a.scope), [book.agreement.accounts]);
  const versions = book.versions;

  const believed = useMemo(() => rulebookAsOf(versions, id, asOf, knownAt ?? undefined), [versions, id, asOf, knownAt]);
  const current = useMemo(() => (knownAt === null ? believed : rulebookAsOf(versions, id, asOf)), [versions, id, asOf, knownAt, believed]);
  const groups = useMemo(() => groupByScope(believed), [believed]);
  const sources = useMemo(() => sourceDocIds(believed), [believed]);
  const sentences = useMemo(
    () => answerSentences({ asOf, knownAt, today, rules: believed, current, instruments: documents, accountCount: book.agreement.accounts.length }),
    [asOf, knownAt, today, believed, current, documents, book.agreement.accounts.length],
  );
  const changes = useMemo(() => {
    if (compare === null) return null;
    const [earlier, later] = compare <= asOf ? [compare, asOf] : [asOf, compare];
    return {
      earlier,
      later,
      list: diffRulebooks(rulebookAsOf(versions, id, earlier, knownAt ?? undefined), rulebookAsOf(versions, id, later, knownAt ?? undefined)),
    };
  }, [compare, asOf, versions, id, knownAt]);
  const selected = rule === null ? null : (believed.find((v) => v.key === rule) ?? null);
  const final = index === null ? null : finalRunOf(index);
  const probe = final?.asOf?.byAgreement[id];
  const belief = isCurrentKnowledge(knownAt, today) || knownAt === null ? "as the record stands today" : `as the record stood on ${longDate(knownAt)}`;
  const select = (key: string): void => navigate({ rule: key === rule ? null : key });

  return (
    <>
      {query.notices.length > 0 && (
        <div role="status" className="mt-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          <div>
            {query.notices.map((n) => (
              <p key={n}>{n}</p>
            ))}
          </div>
        </div>
      )}

      <header className="mt-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{book.agreement.title}</h1>
          <SplitBadge split={summary?.split ?? null} />
        </div>
        <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm text-stone-600">
          <div className="flex gap-1.5">
            <dt className="text-stone-500">Accounts</dt>
            <dd className="text-stone-800">{book.agreement.accounts.length === 0 ? <NotStated>whole mandate, no named accounts</NotStated> : book.agreement.accounts.map((a) => a.scope).join(", ")}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-stone-500">Documents</dt>
            <dd className="text-stone-800 tabular-nums">{documents.length}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-stone-500">Rule versions</dt>
            <dd className="text-stone-800 tabular-nums">{versions.length}</dd>
          </div>
          {probe !== undefined && (
            <div className="flex gap-1.5">
              <dt className="text-stone-500">As of accuracy</dt>
              <dd className="text-stone-800 tabular-nums">
                <Link to="/evals" className="underline decoration-stone-300 underline-offset-2 hover:text-teal-800 hover:decoration-teal-700" title="Probe dates where this compiled rulebook matches the answer key's rulebook exactly, final run">
                  {pct(probe.exact, 0)} of {probe.probes} probe dates exact
                </Link>
              </dd>
            </div>
          )}
        </dl>
        <Disclosure className="mt-3" summary="How these instruments were grouped">
          <p className="max-w-3xl text-sm leading-6 text-stone-600">{book.agreement.reason}</p>
        </Disclosure>
      </header>

      <Card as="section" className="mt-6 p-4 sm:p-5">
        <h2 className="sr-only">Timeline and dates</h2>
        <Timeline documents={documents} asOf={asOf} knownAt={knownAt} today={today} sources={sources} onPick={(date) => navigate({ asOf: date === today ? null : date })} />
        <div className="mt-5 border-t border-stone-100 pt-4">
          <DateControls asOf={asOf} knownAt={knownAt} today={today} documents={documents} onChange={navigate} />
        </div>
      </Card>

      <section aria-label="Answer" className="mt-6 rounded-lg border border-stone-200 border-l-4 border-l-teal-700 bg-white px-5 py-4">
        {sentences.map((s, i) => (
          <p key={s} className={clsx(i === 0 ? "text-[19px] leading-8 text-stone-900" : "mt-2 text-[15px] leading-7 text-stone-700")}>
            {s}
          </p>
        ))}
      </section>

      <section aria-label="Compare" className="mt-6">
        <Card className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              role="switch"
              aria-checked={compare !== null}
              aria-label="Compare with another date"
              onClick={() => navigate({ compare: compare === null ? sixMonthsEarlier(asOf) : null })}
              className="inline-flex items-center gap-2.5 text-sm font-medium text-stone-800"
            >
              <span className={clsx("relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", compare !== null ? "bg-teal-700" : "bg-stone-300")}>
                <span className={clsx("absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform", compare !== null ? "translate-x-4.5" : "translate-x-0.5")} />
              </span>
              <GitCompareArrows aria-hidden className="size-4 text-stone-500" />
              Compare with another date
            </button>
            {compare !== null && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm text-stone-600">
                  Other date
                  <input
                    type="date"
                    value={compare}
                    onChange={(e) => {
                      if (isIsoDate(e.target.value)) navigate({ compare: e.target.value }, "replace");
                    }}
                    className="h-8 rounded-md border border-stone-300 bg-white px-2 text-sm text-stone-900 tabular-nums focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 focus:outline-none"
                  />
                </label>
                <button type="button" onClick={() => navigate({ compare: sixMonthsEarlier(asOf) })} className="h-8 rounded-full border border-stone-200 bg-white px-2.5 text-xs text-stone-700 hover:bg-stone-50">
                  Six months before {shortDate(asOf)}
                </button>
              </div>
            )}
          </div>
          {changes !== null && (
            <div className="mt-4 border-t border-stone-100 pt-4">
              <ComparePanel changes={changes.list} from={changes.earlier} to={changes.later} onSelect={select} />
            </div>
          )}
        </Card>
      </section>

      <section aria-labelledby="rulebook" className="mt-10">
        <SectionHeader
          id="rulebook"
          title="Rulebook in force"
          description={`${plural(believed.length, "rule")} on ${longDate(asOf)}, ${belief}. Select a rule to see its clause, its history and the provisions that apply.`}
        />
        <div className={clsx("grid gap-5", "xl:grid-cols-[minmax(0,1fr)_420px]")}>
          <div className="min-w-0">
            {believed.length === 0 ? (
              <Card className="px-4 py-8 text-center text-sm text-stone-600">No rules governed this account on {longDate(asOf)}, {belief}.</Card>
            ) : (
              <RulebookTable groups={groups} selectedKey={rule} onSelect={select} documents={docs} />
            )}
          </div>
          <aside aria-label="Rule detail" className="min-w-0 xl:sticky xl:top-[72px] xl:max-h-[calc(100vh-88px)] xl:self-start xl:overflow-y-auto">
            {rule === null ? (
              <div className="flex items-start gap-3 rounded-lg border border-dashed border-stone-300 px-4 py-5 text-sm text-stone-600">
                <MousePointerClick aria-hidden className="mt-0.5 size-4 shrink-0 text-stone-400" />
                <p>Select a rule to read its clause with the threshold words marked, its versions over time, other beliefs about this date and the provisions of its instrument.</p>
              </div>
            ) : (
              <RuleDetail
                agreementId={id}
                ruleKey={rule}
                selected={selected}
                versions={versions}
                asOf={asOf}
                knownAt={knownAt}
                today={today}
                documents={docs}
                provisions={book.provisions}
                onNavigate={navigate}
              />
            )}
          </aside>
        </div>
      </section>

      <section aria-labelledby="portfolio" className="mt-12">
        <SectionHeader
          id="portfolio"
          title="Portfolio check"
          description={`Every rule in force on ${longDate(asOf)}, ${belief}, tested by the engine against a synthetic snapshot. Missing inputs make a rule not evaluable rather than filled with a default.`}
        />
        {hasHoldings(id) ? (
          <PortfolioCheck agreementId={id} accounts={accountScopes} rules={believed} asOf={asOf} requested={query.snapshot} onNavigate={navigate} onSelect={select} />
        ) : (
          <Card className="px-4 py-5 text-sm text-stone-600">No synthetic portfolio has been generated for this agreement.</Card>
        )}
      </section>
    </>
  );
}
