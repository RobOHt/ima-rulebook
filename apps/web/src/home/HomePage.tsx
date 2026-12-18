import { ArrowRight, BookOpen, ChartColumn, Plug } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Link } from "react-router";
import { diffRulebooks, rulebookAsOf } from "@ima/core";
import { agreementHref } from "../agreement/query.ts";
import type { AgreementSummary, IndexFile, RunHeadline } from "../data/files.ts";
import { indexRequest, rulebookRequest, useResource } from "../data/load.ts";
import { longDate } from "../lib/dates.ts";
import { pct, plural } from "../lib/format.ts";
import { useTitle } from "../ui/hooks.ts";
import { Card, Loaded, Page, SectionHeader, SplitBadge } from "../ui/primitives.tsx";
import { corpusFacts, finalRunOf, yearSpan } from "./facts.ts";

export function HomePage() {
  useTitle(null);
  const index = useResource(indexRequest);
  return (
    <>
      <section className="border-b border-stone-200 bg-white">
        <Page className="py-14">
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900">IMA Rulebook</h1>
          <p className="mt-3 max-w-3xl text-lg leading-8 text-stone-600">
            Investment management agreements compiled into dated rules that cite their clause, so you can ask what governed an account on any day and check a portfolio against it.
          </p>
          <p className="mt-10 max-w-4xl font-clause text-3xl leading-tight text-stone-900 sm:text-[2.6rem]">What was the rule on this portfolio six months ago?</p>
          {index.status === "ready" && (
            <dl className="mt-9 flex flex-wrap gap-x-10 gap-y-4">
              {corpusFacts(index.data).map((fact) => (
                <div key={fact.label} className="flex items-baseline gap-2">
                  <dt className="sr-only">{fact.label}</dt>
                  <dd className="text-2xl font-semibold tracking-tight text-stone-900 tabular-nums">{fact.value}</dd>
                  <span aria-hidden className="text-sm text-stone-500">
                    {fact.label}
                  </span>
                </div>
              ))}
            </dl>
          )}
        </Page>
      </section>
      <Loaded resource={index}>{(data) => <HomeBody index={data} />}</Loaded>
    </>
  );
}

function HomeBody({ index }: { index: IndexFile }) {
  const byId = new Map(index.agreements.map((a) => [a.id, a]));
  const stJoe = byId.get("st-joe__fcm");
  const fgl = byId.get("fgl__blackstone");
  const final = finalRunOf(index);
  return (
    <Page>
      <section className="mt-12" aria-labelledby="examples">
        <SectionHeader id="examples" title="Two questions to start with" description="Each one opens the agreement view at the dates in question, with the rules, their clauses and the filings they come from." />
        <div className="grid gap-4 lg:grid-cols-2">
          {stJoe !== undefined && <StJoeExample agreement={stJoe} />}
          {fgl !== undefined && <FglExample agreement={fgl} />}
        </div>
      </section>

      <section className="mt-14" aria-labelledby="agreements">
        <SectionHeader
          id="agreements"
          title="Agreements"
          description="Each agreement is one account's chain of instruments, from the base agreement through its amendments, restatements and side letters."
          actions={
            <Link to="/agreements" className="inline-flex items-center gap-1 text-sm text-teal-700 hover:text-teal-900">
              All agreements and documents <ArrowRight aria-hidden className="size-4" />
            </Link>
          }
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {index.agreements.map((agreement) => (
            <AgreementCard key={agreement.id} agreement={agreement} />
          ))}
        </div>
      </section>

      <section className="mt-14" aria-labelledby="measured">
        <SectionHeader
          id="measured"
          title="How well the extraction is measured"
          description={
            final === null ? (
              "The final run is not in the index."
            ) : (
              <>
                Final run <span className="font-mono text-[13px]">{final.run}</span>, scored against an answer key written from the filings. Prompts were tuned on dev agreements; holdout agreements were scored and never inspected.
              </>
            )
          }
          actions={
            <Link to="/evals" className="inline-flex items-center gap-1 text-sm text-teal-700 hover:text-teal-900">
              Every run and every rule <ArrowRight aria-hidden className="size-4" />
            </Link>
          }
        />
        {final !== null && <EvalHeadline run={final} />}
      </section>

      <section className="mt-14" aria-labelledby="more">
        <SectionHeader id="more" title="More" />
        <div className="grid gap-3 md:grid-cols-3">
          <MoreLink to="/evals" icon={<ChartColumn aria-hidden className="size-5" />} title="Evals" text="Detection, strict and as of accuracy for every run, a dot for every rule in the answer key, and the key audit." />
          <MoreLink to="/method" icon={<BookOpen aria-hidden className="size-5" />} title="Method" text="How a filing becomes dated rules, and how valid time and record time answer two different questions." />
          <MoreLink to="/connector" icon={<Plug aria-hidden className="size-5" />} title="Connector" text="The same rulebook served to Claude through an MCP server, with the questions it answers." />
        </div>
      </section>
    </Page>
  );
}

function ExampleCard({ eyebrow, heading, body, figures, links }: { eyebrow: string; heading: string; body: string; figures: ReactNode; links: ReactNode }) {
  return (
    <Card className="flex flex-col p-5">
      <div className="text-xs font-medium tracking-wide text-stone-500 uppercase">{eyebrow}</div>
      <h3 className="mt-1.5 text-lg font-semibold tracking-tight text-stone-900">{heading}</h3>
      <p className="mt-2 font-clause text-[15px] leading-7 text-stone-700">{body}</p>
      <div className="mt-4 min-h-6 text-sm text-stone-600 tabular-nums">{figures}</div>
      <div className="mt-auto flex flex-wrap gap-x-5 gap-y-2 pt-5 text-sm">{links}</div>
    </Card>
  );
}

function ExampleLink({ to, children, primary = false }: { to: string; children: ReactNode; primary?: boolean }) {
  return (
    <Link
      to={to}
      className={
        primary
          ? "inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800"
          : "inline-flex items-center gap-1 py-1.5 text-teal-700 underline-offset-2 hover:text-teal-900 hover:underline"
      }
    >
      {children}
      {primary && <ArrowRight aria-hidden className="size-4" />}
    </Link>
  );
}

const SJ = { before: "2020-06-30", after: "2021-06-30" } as const;

function StJoeExample({ agreement }: { agreement: AgreementSummary }) {
  const book = useResource(rulebookRequest(agreement.id));
  const figures = useMemo(() => {
    if (book.status !== "ready") return null;
    const before = rulebookAsOf(book.data.versions, agreement.id, SJ.before).length;
    const after = rulebookAsOf(book.data.versions, agreement.id, SJ.after).length;
    return `${plural(before, "rule")} in force on ${longDate(SJ.before)}, ${plural(after, "rule")} on ${longDate(SJ.after)}.`;
  }, [book, agreement.id]);
  return (
    <ExampleCard
      eyebrow="St. Joe and Fairholme Capital"
      heading={`${longDate(SJ.before)} versus ${longDate(SJ.after)}`}
      body="A February 2021 amendment replaced every restriction with Treasury only purchases."
      figures={figures ?? "Counting rules"}
      links={
        <>
          <ExampleLink primary to={agreementHref(agreement.id, { asOf: SJ.after, compare: SJ.before })}>
            Compare the two dates
          </ExampleLink>
          <ExampleLink to={agreementHref(agreement.id, { asOf: SJ.before })}>{longDate(SJ.before)}</ExampleLink>
          <ExampleLink to={agreementHref(agreement.id, { asOf: SJ.after })}>{longDate(SJ.after)}</ExampleLink>
        </>
      }
    />
  );
}

const FG = { asOf: "2019-11-15", knownAt: "2019-12-01" } as const;

function FglExample({ agreement }: { agreement: AgreementSummary }) {
  const book = useResource(rulebookRequest(agreement.id));
  const figures = useMemo(() => {
    if (book.status !== "ready") return null;
    const then = rulebookAsOf(book.data.versions, agreement.id, FG.asOf, FG.knownAt);
    const now = rulebookAsOf(book.data.versions, agreement.id, FG.asOf);
    const differ = diffRulebooks(then, now).filter((c) => c.kind !== "UNCHANGED").length;
    return `${plural(then.length, "rule")} as the record stood, ${plural(now.length, "rule")} as it stands today, ${differ} of them different.`;
  }, [book, agreement.id]);
  return (
    <ExampleCard
      eyebrow="Fidelity & Guaranty Life and Blackstone ISG-I"
      heading={`${longDate(FG.asOf)}, as the record stood on ${longDate(FG.knownAt)} versus today`}
      body="A restatement signed on 31 December 2019 took effect retroactively on 1 October 2019 and was filed on 3 January 2020."
      figures={figures ?? "Counting rules"}
      links={
        <>
          <ExampleLink primary to={agreementHref(agreement.id, { asOf: FG.asOf, knownAt: FG.knownAt })}>
            As the record stood on {longDate(FG.knownAt)}
          </ExampleLink>
          <ExampleLink to={agreementHref(agreement.id, { asOf: FG.asOf })}>As it stands today</ExampleLink>
        </>
      }
    />
  );
}

export function AgreementCard({ agreement }: { agreement: AgreementSummary }) {
  const years = yearSpan(agreement.firstEffective, agreement.lastEffective);
  return (
    <Link
      to={agreementHref(agreement.id)}
      className="group flex min-w-0 flex-col rounded-lg border border-stone-200 bg-white p-4 transition-colors hover:border-teal-600 hover:bg-teal-50/30"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-[15px] leading-snug font-medium text-stone-900 group-hover:text-teal-900">{agreement.title}</h3>
        <SplitBadge split={agreement.split} />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-600 tabular-nums">
        {years !== null && <span>{years}</span>}
        <span>{plural(agreement.documents.length, "instrument")}</span>
        <span>{plural(agreement.versionCount, "rule version")}</span>
      </div>
      {agreement.accounts.length > 0 && <div className="mt-2 truncate text-xs text-stone-500">{agreement.accounts.map((a) => a.scope).join(", ")}</div>}
    </Link>
  );
}

function EvalHeadline({ run }: { run: RunHeadline }) {
  const rows = (["dev", "holdout"] as const).map((split) => ({ split, metrics: run.splits?.[split] ?? null }));
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm tabular-nums">
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
            <th scope="col" className="px-4 py-2.5 font-medium">
              Split
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Documents
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium" title="Share of answer key rules found">
              Detection recall
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium" title="Share of extracted rules that are in the key">
              Detection precision
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium" title="Found with kind, subject, number, comparator and unit right">
              Strict recall
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Strict precision
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium" title="Rules in force at probe dates that match the key's rulebook">
              Rules right at probe dates
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ split, metrics }) => (
            <tr key={split} className="border-b border-stone-100 last:border-0">
              <th scope="row" className="px-4 py-3 text-left font-medium text-stone-900">
                {split === "dev" ? "Dev" : "Holdout"}
              </th>
              <td className="px-4 py-3 text-stone-600">{metrics?.documents ?? "n/a"}</td>
              <td className="px-4 py-3 font-medium">{pct(metrics?.detection.recall)}</td>
              <td className="px-4 py-3">{pct(metrics?.detection.precision)}</td>
              <td className="px-4 py-3 font-medium">{pct(metrics?.strict.recall)}</td>
              <td className="px-4 py-3">{pct(metrics?.strict.precision)}</td>
              <td className="px-4 py-3">
                {pct(metrics?.asOf.ruleRecall)} recall, {pct(metrics?.asOf.rulePrecision)} precision
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function MoreLink({ to, icon, title, text }: { to: string; icon: ReactNode; title: string; text: string }) {
  return (
    <Link to={to} className="group flex gap-3 rounded-lg border border-stone-200 bg-white p-4 transition-colors hover:border-teal-600">
      <span className="mt-0.5 text-teal-700">{icon}</span>
      <span>
        <span className="block text-[15px] font-medium text-stone-900 group-hover:text-teal-900">{title}</span>
        <span className="mt-1 block text-sm leading-6 text-stone-600">{text}</span>
      </span>
    </Link>
  );
}
