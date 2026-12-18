import clsx from "clsx";
import { Marked } from "marked";
import { useMemo } from "react";

/** Markdown from this repository (method, connector, key audit), rendered as HTML. */
function render(markdown: string, headingOffset: number): string {
  const marked = new Marked({
    gfm: true,
    walkTokens(token) {
      if (token.type === "heading") token.depth = Math.min(6, token.depth + headingOffset);
    },
  });
  // Links to other sites open in a new tab.
  const html = marked.parse(markdown, { async: false });
  return html.replace(/<a href="(https?:\/\/[^"]+)"/g, '<a href="$1" target="_blank" rel="noreferrer"');
}

export function Markdown({ source, headingOffset = 0, className }: { source: string; headingOffset?: number; className?: string }) {
  const html = useMemo(() => render(source, headingOffset), [source, headingOffset]);
  // The source is this project's own Markdown, not user input.
  return <div className={clsx("prose-doc", className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
