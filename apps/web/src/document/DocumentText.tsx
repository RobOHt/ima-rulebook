import clsx from "clsx";
import { memo, useMemo } from "react";
import { blockStarts, segment, type Mark, type Segment } from "./segments.ts";

function classesOf(seg: Segment): string {
  return clsx(
    seg.layers.has("rule") && "mark-rule",
    seg.layers.has("key") && "mark-key",
    seg.layers.has("key") && seg.keyStart && "mark-key-start",
    seg.layers.has("key") && seg.keyEnd && "mark-key-end",
    seg.layers.has("focus") && "mark-focus",
    seg.layers.has("effective") && "mark-effective",
    seg.layers.has("threshold") && "mark-threshold",
  );
}

const LINE_PX = 15.5 * 1.8;
const CHARS_PER_LINE = 92;

/** A first guess at a block's height, until the browser has laid it out once and remembers it. */
function estimateHeight(text: string): number {
  let lines = 0;
  for (const line of text.split("\n")) lines += Math.max(1, Math.ceil(line.length / CHARS_PER_LINE));
  return Math.round(lines * LINE_PX);
}

interface Block {
  readonly start: number;
  readonly segments: readonly Segment[];
  readonly estimate: number;
}

/**
 * The full normalized text with its highlight layers. The text is cut into blocks at paragraph
 * breaks, and each block is skipped by layout and paint while it is off screen, so a 190,000
 * character filing scrolls smoothly. Within a block, plain runs are text nodes and only highlighted
 * runs are elements.
 */
export const DocumentText = memo(function DocumentText({ text, marks }: { text: string; marks: readonly Mark[] }) {
  const starts = useMemo(() => blockStarts(text), [text]);
  const blocks = useMemo((): Block[] => {
    const bounds = [0, ...starts, text.length];
    const grouped: Segment[][] = bounds.slice(0, -1).map(() => []);
    let b = 0;
    for (const seg of segment(text.length, marks, starts)) {
      while (b + 2 < bounds.length && seg.start >= (bounds[b + 1] as number)) b++;
      grouped[b]?.push(seg);
    }
    return grouped.map((segments, i) => {
      const start = bounds[i] as number;
      return { start, segments, estimate: estimateHeight(text.slice(start, bounds[i + 1])) };
    });
  }, [text, marks, starts]);

  let focusSeen = false;
  return (
    <div className="font-clause text-[15.5px] leading-[1.8] break-words whitespace-pre-wrap text-stone-800">
      {blocks.map((block) => (
        <div key={block.start} style={{ contentVisibility: "auto", containIntrinsicSize: `auto ${block.estimate}px` }}>
          {block.segments.map((seg) => {
            const content = text.slice(seg.start, seg.end);
            if (seg.layers.size === 0) return content;
            const focus = seg.layers.has("focus");
            const first = focus && !focusSeen;
            if (focus) focusSeen = true;
            return (
              <span
                key={seg.start}
                className={classesOf(seg)}
                title={seg.labels.length > 0 ? seg.labels.join("\n") : undefined}
                data-focus={focus ? "" : undefined}
                data-focus-start={first ? "" : undefined}
              >
                {content}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
});
