import { CircleX, Wrench } from "lucide-react";
import { useMemo } from "react";
import { contentRequest, hasTranscript, transcriptRequest, useResource } from "../data/load.ts";
import { isIsoDate, longDate } from "../lib/dates.ts";
import { useTitle } from "../ui/hooks.ts";
import { Markdown } from "../ui/Markdown.tsx";
import { Card, Disclosure, Label, Loaded, Page, SectionHeader } from "../ui/primitives.tsx";
import { normalizeTranscript, trimResult, type ToolCall } from "./transcript.ts";

export function ConnectorPage() {
  useTitle("Connector");
  const content = useResource(contentRequest("connector"));
  return (
    <Page className="pt-10">
      <article className="max-w-3xl">
        <Loaded resource={content} label="Loading the connector notes">
          {(markdown) => <Markdown source={markdown} />}
        </Loaded>
      </article>
      {hasTranscript && (
        <section className="mt-14 max-w-4xl" aria-labelledby="transcript">
          <SectionHeader id="transcript" title="A recorded session" description="A question asked through the MCP server, each tool call with its input and a trimmed result, and the answer." />
          <TranscriptView />
        </section>
      )}
    </Page>
  );
}

function TranscriptView() {
  const raw = useResource(transcriptRequest);
  return <Loaded resource={raw} label="Loading the transcript">{(data) => <TranscriptBody raw={data} />}</Loaded>;
}

function TranscriptBody({ raw }: { raw: unknown }) {
  const transcript = useMemo(() => normalizeTranscript(raw), [raw]);
  if (transcript === null) {
    return (
      <Card className="p-4 text-sm text-stone-600">
        <p>The transcript file is in a shape this page does not read, so it is shown as recorded.</p>
        <pre className="mt-3 max-h-96 overflow-auto rounded-md bg-stone-900 p-3 font-mono text-xs text-stone-100">{JSON.stringify(raw, null, 2)}</pre>
      </Card>
    );
  }
  return (
    <ol className="space-y-4">
      {(transcript.title !== null || transcript.model !== null || transcript.recordedAt !== null) && (
        <li className="text-sm text-stone-500">
          {transcript.title !== null && <div className="font-medium text-stone-700">{transcript.title}</div>}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {transcript.model !== null && (
              <span>
                Model <span className="font-mono text-[13px] text-stone-700">{transcript.model}</span>
              </span>
            )}
            {transcript.recordedAt !== null && <span>Recorded {recordedDate(transcript.recordedAt)}</span>}
          </div>
          {transcript.recordedWith !== null && (
            <Disclosure className="mt-2" summary="How it was recorded">
              <pre className="overflow-x-auto rounded-md bg-stone-50 p-2.5 font-mono text-xs leading-5 whitespace-pre-wrap text-stone-700 ring-1 ring-stone-200 ring-inset">{transcript.recordedWith}</pre>
            </Disclosure>
          )}
        </li>
      )}
      {transcript.question !== null && (
        <li>
          <Card className="p-4">
            <Label>Question</Label>
            <p className="mt-1.5 text-[15px] leading-7 whitespace-pre-wrap text-stone-900">{transcript.question}</p>
          </Card>
        </li>
      )}
      {transcript.steps.map((step, i) =>
        step.kind === "call" ? (
          <li key={i}>
            <CallCard call={step} index={transcript.steps.slice(0, i + 1).filter((s) => s.kind === "call").length} />
          </li>
        ) : (
          <li key={i} className="px-1 text-sm leading-6 whitespace-pre-wrap text-stone-600">
            {step.text}
          </li>
        ),
      )}
      {transcript.answer !== null && (
        <li>
          <Card className="border-l-4 border-l-teal-700 p-4">
            <Label>Answer</Label>
            <div className="mt-1.5 text-[15px] leading-7 text-stone-900">
              <Markdown source={transcript.answer} />
            </div>
          </Card>
        </li>
      )}
    </ol>
  );
}

/** "18 December 2026" from an ISO timestamp, or the text as written. */
function recordedDate(text: string): string {
  const day = text.slice(0, 10);
  return isIsoDate(day) ? longDate(day) : text;
}

function CallCard({ call, index }: { call: ToolCall; index: number }) {
  const result = call.result === null ? null : trimResult(call.result);
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm">
        <Wrench aria-hidden className="size-4 text-stone-500" />
        <span className="text-stone-500">Tool call {index}</span>
        <span className="font-mono text-[13px] font-medium text-stone-900">{call.tool}</span>
        {call.isError && (
          <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-rose-700">
            <CircleX aria-hidden className="size-3.5" />
            The tool returned an error
          </span>
        )}
      </div>
      <div className="mt-3">
        <Label>Input</Label>
        <pre className="mt-1 overflow-x-auto rounded-md bg-stone-50 p-2.5 font-mono text-xs leading-5 break-all whitespace-pre-wrap text-stone-800 ring-1 ring-stone-200 ring-inset">{JSON.stringify(call.input, null, 2)}</pre>
      </div>
      <div className="mt-3">
        <Label>Result</Label>
        {result === null ? (
          <p className="mt-1 text-sm text-stone-500">No result was recorded.</p>
        ) : (
          <>
            <pre className="mt-1 max-h-80 overflow-auto rounded-md bg-stone-900 p-2.5 font-mono text-xs leading-5 break-all whitespace-pre-wrap text-stone-100">{result.text}</pre>
            {result.trimmed > 0 && (
              <Disclosure className="mt-2" summary={`${result.trimmed.toLocaleString("en-US")} more characters`}>
                <pre className="max-h-96 overflow-auto rounded-md bg-stone-900 p-2.5 font-mono text-xs leading-5 break-all whitespace-pre-wrap text-stone-100">{call.result}</pre>
              </Disclosure>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
