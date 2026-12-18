import { Link } from "react-router";
import type { DocumentMeta, IndexFile } from "../data/files.ts";
import { indexRequest, useResource } from "../data/load.ts";
import { shortDate } from "../lib/dates.ts";
import { pct, plural } from "../lib/format.ts";
import { documentKindLabel, effectLabel } from "../lib/labels.ts";
import { finalRunOf, yearSpan } from "../home/facts.ts";
import { useTitle } from "../ui/hooks.ts";
import { Card, DocChip, Loaded, NotStated, Page, SectionHeader, SplitBadge } from "../ui/primitives.tsx";
import { agreementHref } from "./query.ts";

export function AgreementsPage() {
  useTitle("Agreements");
  const index = useResource(indexRequest);
  return (
    <Page className="pt-10">
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Agreements</h1>
      <p className="mt-2 max-w-3xl text-[15px] leading-7 text-stone-600">
        Each agreement is the chain of instruments that governs one account, grouped from the public filings. Open one to ask what governed it on any date.
      </p>
      <Loaded resource={index}>{(data) => <AgreementsBody index={data} />}</Loaded>
    </Page>
  );
}

function AgreementsBody({ index }: { index: IndexFile }) {
  const final = finalRunOf(index);
  const docsOf = (id: string): DocumentMeta[] =>
    index.documents.filter((d) => d.agreementId === id).sort((a, b) => (a.effectiveFrom ?? "9999").localeCompare(b.effectiveFrom ?? "9999") || a.docId.localeCompare(b.docId));
  return (
    <>
      <Card className="mt-8 overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm tabular-nums">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
              <th scope="col" className="px-4 py-2.5 font-medium">
                Agreement
              </th>
              <th scope="col" className="px-4 py-2.5 font-medium">
                Split
              </th>
              <th scope="col" className="px-4 py-2.5 font-medium">
                Named accounts
              </th>
              <th scope="col" className="px-4 py-2.5 font-medium">
                Effective dates
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Instruments
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Rule versions
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium" title="Probe dates where the compiled rulebook matches the answer key's rulebook exactly, final run">
                As of exact
              </th>
            </tr>
          </thead>
          <tbody>
            {index.agreements.map((a) => {
              const probe = final?.asOf?.byAgreement[a.id];
              return (
                <tr key={a.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                  <td className="px-4 py-3">
                    <Link to={agreementHref(a.id)} className="font-medium text-teal-800 underline-offset-2 hover:underline">
                      {a.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <SplitBadge split={a.split} />
                  </td>
                  <td className="px-4 py-3 text-stone-600">{a.accounts.length === 0 ? <NotStated>whole mandate only</NotStated> : a.accounts.map((x) => x.scope).join(", ")}</td>
                  <td className="px-4 py-3 text-stone-600">{yearSpan(a.firstEffective, a.lastEffective) ?? <NotStated />}</td>
                  <td className="px-4 py-3 text-right">{a.documents.length}</td>
                  <td className="px-4 py-3 text-right">{a.versionCount}</td>
                  <td className="px-4 py-3 text-right">{probe === undefined ? <NotStated>n/a</NotStated> : `${pct(probe.exact, 0)} of ${probe.probes}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <section className="mt-14" aria-labelledby="documents">
        <SectionHeader id="documents" title="Documents" description={`${plural(index.documents.length, "filing")}, each with its normalized text, extracted rules and the answer key rules for the same text.`} />
        <div className="space-y-6">
          {index.agreements.map((a) => (
            <Card key={a.id} as="section" className="overflow-x-auto">
              <h3 className="border-b border-stone-200 px-4 py-2.5 text-sm font-medium text-stone-900">{a.title}</h3>
              <table className="w-full min-w-[860px] text-sm tabular-nums">
                <thead className="sr-only">
                  <tr>
                    <th scope="col">Document</th>
                    <th scope="col">Title</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Effective</th>
                    <th scope="col">Filed</th>
                    <th scope="col">Effect on guidelines</th>
                    <th scope="col">Extracted rules</th>
                  </tr>
                </thead>
                <tbody>
                  {docsOf(a.id).map((d) => (
                    <tr key={d.docId} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                      <td className="w-20 px-4 py-2">
                        <DocChip docId={d.docId} />
                      </td>
                      <td className="px-2 py-2">
                        <Link to={`/doc/${encodeURIComponent(d.docId)}`} className="text-teal-800 underline-offset-2 hover:underline">
                          {d.title}
                        </Link>
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-stone-600">{documentKindLabel(d.kind)}</td>
                      <td className="px-2 py-2 whitespace-nowrap text-stone-600">{d.effectiveFrom === null ? <NotStated>no effective date</NotStated> : `Effective ${shortDate(d.effectiveFrom)}`}</td>
                      <td className="px-2 py-2 whitespace-nowrap text-stone-600">Filed {shortDate(d.filedOn)}</td>
                      <td className="px-2 py-2 whitespace-nowrap text-stone-600">{effectLabel(d.effect)}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap text-stone-600">{plural(d.ruleCount, "rule")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
