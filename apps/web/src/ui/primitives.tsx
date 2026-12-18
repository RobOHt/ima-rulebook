import clsx from "clsx";
import { ChevronRight, ExternalLink as ExternalIcon, LoaderCircle, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { RuleKind } from "@ima/core";
import type { Resource } from "../data/load.ts";
import type { Split } from "../data/files.ts";
import { ruleKindLabel } from "../lib/labels.ts";

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("mx-auto w-full max-w-[1280px] px-5 sm:px-8", className)}>{children}</div>;
}

export function SectionHeader({ title, description, actions, id }: { title: string; description?: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h2 id={id} className="text-lg font-semibold tracking-tight text-stone-900">
          {title}
        </h2>
        {description !== undefined && <div className="mt-1 max-w-3xl text-sm leading-6 text-stone-600">{description}</div>}
      </div>
      {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, className, as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "section" | "aside" }) {
  return <Tag className={clsx("rounded-lg border border-stone-200 bg-white", className)}>{children}</Tag>;
}

export function Label({ children }: { children: ReactNode }) {
  return <div className="text-[11px] font-medium uppercase tracking-wide text-stone-500">{children}</div>;
}

export function Badge({ children, tone = "neutral", className, title }: { children: ReactNode; tone?: "neutral" | "accent" | "outline" | "dark"; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={clsx(
        "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-[11px] font-medium leading-4 whitespace-nowrap",
        tone === "neutral" && "bg-stone-100 text-stone-700",
        tone === "accent" && "bg-teal-50 text-teal-800 ring-1 ring-teal-200 ring-inset",
        tone === "outline" && "text-stone-600 ring-1 ring-stone-300 ring-inset",
        tone === "dark" && "bg-stone-800 text-white",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function KindBadge({ kind }: { kind: RuleKind }) {
  return <Badge tone="outline">{ruleKindLabel(kind)}</Badge>;
}

export function SplitBadge({ split }: { split: Split | null }) {
  if (split === null) return null;
  return (
    <Badge tone={split === "dev" ? "neutral" : "outline"} title={split === "dev" ? "Prompts were tuned on this agreement" : "Scored only; never inspected while tuning"}>
      {split === "dev" ? "Dev" : "Holdout"}
    </Badge>
  );
}

/** A document id chip, such as SJ-06. */
export function DocChip({ docId, title, className }: { docId: string; title?: string; className?: string }) {
  return (
    <span title={title} className={clsx("inline-flex shrink-0 items-center rounded border border-stone-200 bg-stone-50 px-1.5 py-px font-mono text-[11px] leading-4 whitespace-nowrap text-stone-700", className)}>
      {docId}
    </span>
  );
}

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={clsx("inline-flex items-center gap-1 text-teal-700 underline-offset-2 hover:text-teal-900 hover:underline", className)}>
      {children}
      <ExternalIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** A collapsible section built on details and summary, so it works without script and with the keyboard. */
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
  className,
  onToggle,
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  onToggle?: (open: boolean) => void;
}) {
  return (
    <details className={clsx("group", className)} open={defaultOpen} onToggle={(e) => onToggle?.((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-stone-700 select-none hover:text-stone-900">
        <ChevronRight aria-hidden className="size-4 shrink-0 text-stone-400 transition-transform group-open:rotate-90" />
        {summary}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

export interface SegmentOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

/** A row of mutually exclusive choices, read as a radio group. */
export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: readonly SegmentOption<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-stone-200 bg-stone-100 p-0.5">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={clsx(
              "rounded px-2.5 py-1 text-xs font-medium transition-colors",
              active ? "bg-white text-stone-900 shadow-xs ring-1 ring-stone-200" : "text-stone-600 hover:text-stone-900",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-10 text-sm text-stone-500">
      <LoaderCircle aria-hidden className="size-4 animate-spin" />
      {label}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

/** Renders a resource: a loading line, an error, or its data. */
export function Loaded<T>({ resource, label, children }: { resource: Resource<T>; label?: string; children: (data: T) => ReactNode }) {
  switch (resource.status) {
    case "loading":
      return <Loading label={label} />;
    case "error":
      return <ErrorNote message={resource.message} />;
    case "ready":
      return <>{children(resource.data)}</>;
    default: {
      const unreachable: never = resource;
      return String(unreachable);
    }
  }
}

/** A labelled fact in a definition list. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 py-1.5 text-sm">
      <dt className="text-stone-500">{label}</dt>
      <dd className="min-w-0 text-stone-900">{children}</dd>
    </div>
  );
}

export function NotStated({ children = "not stated" }: { children?: ReactNode }) {
  return <span className="text-stone-400 italic">{children}</span>;
}
