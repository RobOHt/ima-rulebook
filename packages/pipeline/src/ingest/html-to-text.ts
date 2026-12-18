// SEC exhibit HTML to normalized text.
//
// The text produced here is the coordinate system for everything downstream: the model reads it,
// quotes are grounded against it, spans index into it and the interface renders it. It must be
// deterministic and readable. Block elements end a line, table cells in a row are joined with
// " | " so that a guideline table stays one row per line, and whitespace inside a line collapses
// to single spaces.

import { parseDocument } from "htmlparser2";
import type { ChildNode, Element } from "domhandler";

const BLOCK = new Set([
  "address", "article", "aside", "blockquote", "br", "center", "dd", "div", "dl", "dt", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li",
  "main", "nav", "ol", "p", "pre", "section", "table", "tbody", "tfoot", "thead", "title", "tr", "ul",
]);
const SKIP = new Set(["script", "style", "head", "noscript", "template"]);
const CELL = new Set(["td", "th"]);
const INVISIBLE = /[­​‌‍⁠﻿]/g;

export function htmlToText(html: string): string {
  const document = parseDocument(html, { decodeEntities: true, lowerCaseTags: true });
  const lines: string[] = [];
  let current: string[] = [];

  const endLine = (): void => {
    const line = current.join("").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
    if (line.length > 0) lines.push(line);
    else if (lines.length > 0 && lines[lines.length - 1] !== "") lines.push("");
    current = [];
  };

  const walk = (nodes: ChildNode[]): void => {
    for (const node of nodes) {
      if (node.type === "text") {
        current.push(node.data);
        continue;
      }
      if (node.type !== "tag" && node.type !== "script" && node.type !== "style") continue;
      const element = node as Element;
      const name = element.name;
      if (SKIP.has(name)) continue;
      if (name === "tr") {
        endLine();
        const cells = element.children.filter((c): c is Element => c.type === "tag" && CELL.has((c as Element).name));
        const texts = cells
          .map((cell) => cellText(cell))
          .filter((t) => t.length > 0);
        if (texts.length > 0) {
          current.push(texts.join(" | "));
          endLine();
        }
        continue;
      }
      const block = BLOCK.has(name);
      if (block) endLine();
      walk(element.children);
      if (block) endLine();
    }
  };

  walk(document.children);
  endLine();

  // Collapse runs of blank lines to one, and drop leading or trailing blank lines.
  const out: string[] = [];
  for (const line of lines) {
    if (line === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(line);
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

function cellText(cell: Element): string {
  const parts: string[] = [];
  const collect = (nodes: ChildNode[]): void => {
    for (const node of nodes) {
      if (node.type === "text") parts.push(node.data);
      else if (node.type === "tag") {
        const element = node as Element;
        if (SKIP.has(element.name)) continue;
        if (BLOCK.has(element.name)) parts.push(" ");
        collect(element.children);
        if (BLOCK.has(element.name)) parts.push(" ");
      }
    }
  };
  collect(cell.children);
  return parts.join("").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
}
