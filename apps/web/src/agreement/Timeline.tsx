import clsx from "clsx";
import { useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { addDays, type DocumentKind, type IsoDate } from "@ima/core";
import type { DocumentMeta } from "../data/files.ts";
import { dayNumber, fromDayNumber, longDate, maxDate, minDate, shortDate } from "../lib/dates.ts";
import { documentKindLabel, effectLabel } from "../lib/labels.ts";
import { useElementWidth } from "../ui/hooks.ts";
import { DocChip } from "../ui/primitives.tsx";
import { assignLanes, dateScale, yearTicks } from "./timeline.ts";

type Shape = "circle" | "diamond" | "bar" | "square";

function shapeOf(kind: DocumentKind): Shape {
  switch (kind) {
    case "BASE":
    case "AMENDED_AND_RESTATED":
      return "circle";
    case "AMENDMENT":
    case "GUIDELINES_SCHEDULE":
      return "diamond";
    case "SIDE_LETTER":
      return "bar";
    case "REFILING":
      return "square";
    default: {
      const unreachable: never = kind;
      throw new Error(`unknown document kind ${String(unreachable)}`);
    }
  }
}

interface Placed {
  readonly doc: DocumentMeta;
  readonly effectiveFrom: IsoDate;
  readonly shape: Shape;
  readonly effX: number;
  readonly fileX: number;
  readonly barEnd: number | null;
  readonly openEnded: boolean;
  readonly labelX: number;
  readonly lane: number;
}

const PAD_X = 18;
const LANE_H = 24;
const R = 5.5;

export interface TimelineProps {
  readonly documents: readonly DocumentMeta[];
  readonly asOf: IsoDate;
  readonly knownAt: IsoDate | null;
  readonly today: IsoDate;
  /** Instruments the rules in force come from. */
  readonly sources: ReadonlySet<string>;
  readonly onPick: (date: IsoDate) => void;
}

export function Timeline({ documents, asOf, knownAt, today, sources, onPick }: TimelineProps) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const [ghost, setGhost] = useState<number | null>(null);

  const placedDocs = useMemo(() => documents.filter((d): d is DocumentMeta & { effectiveFrom: IsoDate } => d.effectiveFrom !== null), [documents]);
  const unplaced = documents.filter((d) => d.effectiveFrom === null);

  const layout = useMemo(() => {
    if (width <= 0 || placedDocs.length === 0) return null;
    const dates = placedDocs.flatMap((d) => [d.effectiveFrom, d.filedOn, ...(d.effectiveTo === null ? [] : [d.effectiveTo])]);
    let from = dates.reduce(minDate, minDate(asOf, today));
    let to = dates.reduce(maxDate, maxDate(asOf, today));
    if (knownAt !== null) {
      from = minDate(from, knownAt);
      to = maxDate(to, knownAt);
    }
    const span = dayNumber(to) - dayNumber(from);
    const pad = Math.max(30, Math.round(span * 0.025));
    const scale = dateScale(fromDayNumber(dayNumber(from) - pad), fromDayNumber(dayNumber(to) + pad), PAD_X, width - PAD_X);

    const geometry = placedDocs.map((doc) => {
      const shape = shapeOf(doc.kind);
      const effX = scale.x(doc.effectiveFrom);
      const fileX = scale.x(doc.filedOn);
      const barEnd = shape === "bar" ? scale.x(doc.effectiveTo === null ? today : addDays(doc.effectiveTo, 1)) : null;
      const right = Math.max(effX, fileX, barEnd ?? effX);
      const labelX = right + 8;
      return { doc, effectiveFrom: doc.effectiveFrom, shape, effX, fileX, barEnd, openEnded: shape === "bar" && doc.effectiveTo === null, labelX, start: Math.min(effX, fileX) - R - 2, end: labelX + doc.docId.length * 6.4 + 2 };
    });
    const lanes = assignLanes(geometry);
    const placed: Placed[] = geometry.map((g, i) => ({ ...g, lane: lanes[i] ?? 0 }));
    const laneCount = Math.max(1, ...lanes.map((l) => l + 1));
    const top = knownAt === null ? 30 : 44;
    const axisY = top + laneCount * LANE_H + 6;
    const todayX = scale.x(today);
    const ticks = yearTicks(scale).filter((t) => Math.abs(t.x - todayX) > 34);
    return { scale, placed, top, axisY, height: axisY + 26, ticks, todayX };
  }, [width, placedDocs, asOf, knownAt, today]);

  const laneY = (lane: number): number => (layout === null ? 0 : layout.top + lane * LANE_H + LANE_H / 2);

  const pickAt = (event: MouseEvent<SVGRectElement>): void => {
    if (layout === null) return;
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (box === undefined) return;
    onPick(layout.scale.date(event.clientX - box.left));
  };

  const hovered = layout?.placed.find((p) => p.doc.docId === hover) ?? null;

  return (
    <div className="flex flex-col gap-4 lg:flex-row">
      <div className="min-w-0 flex-1">
        <div ref={ref} className="relative w-full">
          {layout !== null && (
            <svg width={width} height={layout.height} role="group" aria-label="Timeline of instruments; select one to see the rules in force from its effective date" className="block select-none">
              {/* Background: click anywhere to ask about that date. */}
              <rect
                x={PAD_X}
                y={0}
                width={Math.max(0, width - 2 * PAD_X)}
                height={layout.axisY}
                fill="transparent"
                className="cursor-crosshair"
                onClick={pickAt}
                onMouseMove={(e) => {
                  const box = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
                  if (box !== undefined) setGhost(e.clientX - box.left);
                }}
                onMouseLeave={() => setGhost(null)}
              />
              {/* Lane guides */}
              {Array.from({ length: Math.round((layout.axisY - 6 - layout.top) / LANE_H) }, (_, lane) => (
                <line key={lane} x1={PAD_X} x2={width - PAD_X} y1={laneY(lane)} y2={laneY(lane)} stroke="var(--color-stone-100)" strokeWidth={1} pointerEvents="none" />
              ))}
              {/* Axis */}
              <line x1={PAD_X} x2={width - PAD_X} y1={layout.axisY} y2={layout.axisY} stroke="var(--color-stone-300)" pointerEvents="none" />
              {layout.ticks.map((t) => (
                <g key={t.date} pointerEvents="none">
                  <line x1={t.x} x2={t.x} y1={layout.axisY} y2={layout.axisY + 4} stroke="var(--color-stone-300)" />
                  <text x={t.x} y={layout.axisY + 16} textAnchor="middle" className="fill-stone-500 text-[11px] tabular-nums">
                    {t.label}
                  </text>
                </g>
              ))}
              <g pointerEvents="none">
                <line x1={layout.todayX} x2={layout.todayX} y1={layout.top - 4} y2={layout.axisY} stroke="var(--color-stone-300)" strokeDasharray="2 2" />
                <text x={layout.todayX} y={layout.axisY + 16} textAnchor="middle" className="fill-stone-500 text-[11px]">
                  Today
                </text>
              </g>

              {/* Ghost line under the pointer */}
              {ghost !== null && hover === null && (
                <g pointerEvents="none">
                  <line x1={ghost} x2={ghost} y1={layout.top - 6} y2={layout.axisY} stroke="var(--color-teal-600)" strokeOpacity={0.35} />
                  <text x={ghost + (ghost > width - 150 ? -6 : 6)} y={layout.axisY - 6} textAnchor={ghost > width - 150 ? "end" : "start"} className="fill-teal-800 text-[11px]">
                    Set as of {shortDate(layout.scale.date(ghost))}
                  </text>
                </g>
              )}

              {/* The as of line and the record date, behind the instruments so their labels stay readable */}
              <g pointerEvents="none">
                <line x1={layout.scale.x(asOf)} x2={layout.scale.x(asOf)} y1={16} y2={layout.axisY} stroke="var(--color-teal-700)" strokeWidth={2} />
                {knownAt !== null && (
                  <line x1={layout.scale.x(knownAt)} x2={layout.scale.x(knownAt)} y1={30} y2={layout.axisY} stroke="var(--color-stone-700)" strokeWidth={2} strokeDasharray="0.5 4" strokeLinecap="round" />
                )}
              </g>

              {/* Instruments */}
              {layout.placed.map((p) => {
                const y = laneY(p.lane);
                const later = knownAt !== null && p.doc.filedOn > knownAt;
                const source = sources.has(p.doc.docId);
                const hollow = p.doc.effect === "NO_GUIDELINE_CHANGE";
                const label = `${p.doc.docId}, ${documentKindLabel(p.doc.kind).toLowerCase()}, effective ${longDate(p.effectiveFrom)}, filed ${longDate(p.doc.filedOn)}. ${effectLabel(p.doc.effect)}. Select to ask about its effective date.`;
                const activate = (): void => onPick(p.effectiveFrom);
                return (
                  <g
                    key={p.doc.docId}
                    role="button"
                    tabIndex={0}
                    aria-label={label}
                    opacity={later ? 0.35 : 1}
                    className="cursor-pointer outline-none [&:focus-visible_.focus-ring]:opacity-100"
                    onClick={activate}
                    onKeyDown={(e: KeyboardEvent<SVGGElement>) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        activate();
                      }
                    }}
                    onMouseEnter={() => setHover(p.doc.docId)}
                    onMouseLeave={() => setHover((h) => (h === p.doc.docId ? null : h))}
                    onFocus={() => setHover(p.doc.docId)}
                    onBlur={() => setHover((h) => (h === p.doc.docId ? null : h))}
                  >
                    {/* hit area */}
                    <rect x={Math.min(p.effX, p.fileX) - 9} y={y - 10} width={p.labelX + p.doc.docId.length * 6.4 - Math.min(p.effX, p.fileX) + 9} height={20} fill="transparent" />
                    {Math.abs(p.fileX - p.effX) > 1 && <line x1={p.effX} x2={p.fileX} y1={y} y2={y} stroke="var(--color-stone-400)" strokeDasharray="3 3" />}
                    <line x1={p.fileX} x2={p.fileX} y1={y - 6} y2={y + 6} stroke="var(--color-stone-600)" strokeWidth={1.5} />
                    <Marker p={p} y={y} hollow={hollow} />
                    {source && <SourceRing p={p} y={y} />}
                    <rect className="focus-ring opacity-0" x={Math.min(p.effX, p.fileX) - 9} y={y - 11} width={p.labelX + p.doc.docId.length * 6.4 - Math.min(p.effX, p.fileX) + 11} height={22} rx={4} fill="none" stroke="var(--color-teal-700)" strokeWidth={2} />
                    <text x={p.labelX} y={y + 4} stroke="white" strokeWidth={3} strokeLinejoin="round" paintOrder="stroke" className={clsx("font-mono text-[10.5px]", source ? "fill-teal-800" : "fill-stone-500")}>
                      {p.doc.docId}
                    </text>
                  </g>
                );
              })}

              {/* Labels for the as of line and the record date, above everything */}
              <g pointerEvents="none">
                <EdgeText x={layout.scale.x(asOf)} y={12} width={width} className="fill-teal-800 text-[11px] font-semibold">
                  As of {shortDate(asOf)}
                </EdgeText>
                {knownAt !== null && (
                  <EdgeText x={layout.scale.x(knownAt)} y={26} width={width} className="fill-stone-700 text-[11px] font-medium">
                    As the record stood on {shortDate(knownAt)}
                  </EdgeText>
                )}
              </g>
            </svg>
          )}
          {hovered !== null && layout !== null && <Tooltip placed={hovered} y={laneY(hovered.lane)} width={width} knownAt={knownAt} />}
        </div>
        <Legend knownAt={knownAt} />
      </div>
      {unplaced.length > 0 && (
        <aside className="shrink-0 rounded-md border border-dashed border-stone-300 bg-stone-50 p-3 text-sm lg:w-56" aria-label="Instruments not placed in time">
          <div className="font-medium text-stone-700">Not placed in time</div>
          <p className="mt-1 text-xs leading-5 text-stone-500">No effective date could be read from these, so they are not in the rulebook.</p>
          <ul className="mt-2 space-y-2">
            {unplaced.map((d) => (
              <li key={d.docId} className="flex items-start gap-2">
                <DocChip docId={d.docId} />
                <span className="text-xs leading-5 text-stone-600">
                  {documentKindLabel(d.kind)}, filed {shortDate(d.filedOn)}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
}

function EdgeText({ x, y, width, className, children }: { x: number; y: number; width: number; className: string; children: ReactNode }) {
  const anchor = x < 110 ? "start" : x > width - 130 ? "end" : "middle";
  const dx = anchor === "start" ? -2 : anchor === "end" ? 2 : 0;
  return (
    <text x={x + dx} y={y} textAnchor={anchor} className={className}>
      {children}
    </text>
  );
}

function diamond(x: number, y: number, r: number): string {
  return `M ${x} ${y - r} L ${x + r} ${y} L ${x} ${y + r} L ${x - r} ${y} Z`;
}

function Marker({ p, y, hollow }: { p: Placed; y: number; hollow: boolean }) {
  const fill = hollow ? "white" : "var(--color-stone-700)";
  const stroke = hollow ? "var(--color-stone-500)" : "var(--color-stone-700)";
  switch (p.shape) {
    case "circle":
      return <circle cx={p.effX} cy={y} r={R} fill={fill} stroke={stroke} strokeWidth={1.5} />;
    case "diamond":
      return <path d={diamond(p.effX, y, R + 1)} fill={fill} stroke={stroke} strokeWidth={1.5} />;
    case "square":
      return <rect x={p.effX - R} y={y - R} width={2 * R} height={2 * R} fill={fill} stroke={stroke} strokeWidth={1.5} />;
    case "bar": {
      const end = p.barEnd ?? p.effX + 8;
      return (
        <rect
          x={p.effX}
          y={y - 4.5}
          width={Math.max(6, end - p.effX)}
          height={9}
          rx={2}
          fill={hollow ? "white" : "var(--color-stone-400)"}
          stroke="var(--color-stone-600)"
          strokeWidth={1.25}
          strokeDasharray={p.openEnded ? "4 2" : undefined}
        />
      );
    }
    default: {
      const unreachable: never = p.shape;
      return String(unreachable);
    }
  }
}

function SourceRing({ p, y }: { p: Placed; y: number }) {
  const stroke = "var(--color-teal-600)";
  switch (p.shape) {
    case "circle":
      return <circle cx={p.effX} cy={y} r={R + 3} fill="none" stroke={stroke} strokeWidth={2} />;
    case "diamond":
      return <path d={diamond(p.effX, y, R + 4.5)} fill="none" stroke={stroke} strokeWidth={2} />;
    case "square":
      return <rect x={p.effX - R - 3} y={y - R - 3} width={2 * R + 6} height={2 * R + 6} fill="none" stroke={stroke} strokeWidth={2} />;
    case "bar":
      return <rect x={p.effX - 3} y={y - 7.5} width={Math.max(6, (p.barEnd ?? p.effX + 8) - p.effX) + 6} height={15} rx={4} fill="none" stroke={stroke} strokeWidth={2} />;
    default: {
      const unreachable: never = p.shape;
      return String(unreachable);
    }
  }
}

function Tooltip({ placed, y, width, knownAt }: { placed: Placed; y: number; width: number; knownAt: IsoDate | null }) {
  const doc = placed.doc;
  const left = Math.min(Math.max(8, placed.effX - 150), Math.max(8, width - 316));
  const filedRelation = doc.filedOn > placed.effectiveFrom ? "after it took effect" : doc.filedOn < placed.effectiveFrom ? "before it took effect" : "on its effective date";
  return (
    <div role="tooltip" className="pointer-events-none absolute z-20 w-[300px] rounded-md border border-stone-200 bg-white p-3 text-xs shadow-lg" style={{ left, top: y + 16 }}>
      <div className="flex items-center gap-2">
        <DocChip docId={doc.docId} />
        <span className="text-stone-500">{documentKindLabel(doc.kind)}</span>
      </div>
      <div className="mt-1.5 line-clamp-2 text-[13px] leading-snug font-medium text-stone-900">{doc.title}</div>
      <dl className="mt-2 grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1 text-stone-700 tabular-nums">
        <dt className="text-stone-500">Effective</dt>
        <dd>{longDate(placed.effectiveFrom)}</dd>
        {doc.effectiveTo !== null && (
          <>
            <dt className="text-stone-500">Ends</dt>
            <dd>{longDate(doc.effectiveTo)}</dd>
          </>
        )}
        <dt className="text-stone-500">Filed</dt>
        <dd>
          {longDate(doc.filedOn)}, {filedRelation}
        </dd>
        {doc.datedAsOf !== null && (
          <>
            <dt className="text-stone-500">Dated</dt>
            <dd>{longDate(doc.datedAsOf)}</dd>
          </>
        )}
        <dt className="text-stone-500">Effect</dt>
        <dd>{effectLabel(doc.effect)}</dd>
      </dl>
      {knownAt !== null && doc.filedOn > knownAt && <div className="mt-2 text-stone-500">Not yet in the record on {longDate(knownAt)}.</div>}
    </div>
  );
}

function Legend({ knownAt }: { knownAt: IsoDate | null }) {
  const item = "inline-flex items-center gap-1.5";
  return (
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-stone-600">
      <span className={item}>
        <svg aria-hidden width="12" height="12">
          <circle cx="6" cy="6" r="4.5" fill="var(--color-stone-700)" />
        </svg>
        Base or restatement
      </span>
      <span className={item}>
        <svg aria-hidden width="12" height="12">
          <path d={diamond(6, 6, 5)} fill="var(--color-stone-700)" />
        </svg>
        Amendment
      </span>
      <span className={item}>
        <svg aria-hidden width="18" height="12">
          <rect x="1" y="2.5" width="16" height="7" rx="2" fill="var(--color-stone-400)" stroke="var(--color-stone-600)" />
        </svg>
        Side letter over its period
      </span>
      <span className={item}>
        <svg aria-hidden width="12" height="12">
          <circle cx="6" cy="6" r="4.5" fill="white" stroke="var(--color-stone-500)" strokeWidth="1.5" />
        </svg>
        No guideline change
      </span>
      <span className={item}>
        <svg aria-hidden width="26" height="12">
          <circle cx="5" cy="6" r="3.5" fill="var(--color-stone-700)" />
          <line x1="8" x2="22" y1="6" y2="6" stroke="var(--color-stone-400)" strokeDasharray="3 3" />
          <line x1="23" x2="23" y1="1" y2="11" stroke="var(--color-stone-600)" strokeWidth="1.5" />
        </svg>
        Effective, then filed
      </span>
      <span className={item}>
        <svg aria-hidden width="14" height="14">
          <circle cx="7" cy="7" r="3.5" fill="var(--color-stone-700)" />
          <circle cx="7" cy="7" r="6" fill="none" stroke="var(--color-teal-600)" strokeWidth="1.5" />
        </svg>
        Source of the rules shown
      </span>
      <span className={item}>
        <svg aria-hidden width="6" height="12">
          <line x1="3" x2="3" y1="0" y2="12" stroke="var(--color-teal-700)" strokeWidth="2" />
        </svg>
        As of
      </span>
      {knownAt !== null && (
        <>
          <span className={item}>
            <svg aria-hidden width="6" height="12">
              <line x1="3" x2="3" y1="1" y2="12" stroke="var(--color-stone-700)" strokeWidth="2" strokeDasharray="0.5 3.5" strokeLinecap="round" />
            </svg>
            As the record stood on
          </span>
          <span className={item}>
            <svg aria-hidden width="12" height="12" opacity="0.35">
              <circle cx="6" cy="6" r="4.5" fill="var(--color-stone-700)" />
            </svg>
            Filed after that date
          </span>
        </>
      )}
    </div>
  );
}
