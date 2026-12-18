// Quote grounding.
//
// Every rule carries the verbatim words it came from. A quote is accepted only if it can be found
// in the document's normalized text, first exactly and then after folding typography that models
// routinely change (curly quotes, dashes, non breaking spaces, runs of whitespace). The returned
// offsets always index the original normalized text, so the interface can highlight the source.
// A quote that matches nothing disqualifies its rule; the rate of such quotes is reported as an
// upper bound on fabrication, following Ode's extraction evals.

export type GroundingMethod = "EXACT" | "FOLDED";

export interface Grounded {
  readonly start: number;
  readonly end: number;
  readonly method: GroundingMethod;
  readonly occurrences: number;
}

interface FoldedText {
  readonly text: string;
  readonly origin: Int32Array; // origin[i] = index in the original text of folded character i
}

const FOLD_MAP: Record<string, string> = {
  "‘": "'", "’": "'", "‚": "'", "‛": "'",
  "“": '"', "”": '"', "„": '"', "‟": '"',
  "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "―": "-", "−": "-",
  " ": " ", " ": " ", " ": " ", " ": " ",
};

export function fold(text: string): FoldedText {
  const out: string[] = [];
  const origin: number[] = [];
  let previousWasSpace = true; // drop leading whitespace
  for (let i = 0; i < text.length; i++) {
    const raw = text[i] ?? "";
    const mapped = FOLD_MAP[raw] ?? raw;
    const isSpace = /\s/.test(mapped);
    if (isSpace) {
      if (previousWasSpace) continue;
      out.push(" ");
      origin.push(i);
      previousWasSpace = true;
      continue;
    }
    out.push(mapped);
    origin.push(i);
    previousWasSpace = false;
  }
  while (out.length > 0 && out[out.length - 1] === " ") {
    out.pop();
    origin.pop();
  }
  return { text: out.join(""), origin: Int32Array.from(origin) };
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) count++;
  return count;
}

/**
 * Locate a quote in a document. When it occurs more than once, the occurrence nearest to `near`
 * (an offset the caller expects, such as the section it was extracted from) wins.
 */
export function ground(document: string, quote: string, near = 0, folded?: FoldedText): Grounded | null {
  const trimmed = quote.trim();
  if (trimmed.length === 0) return null;

  const exactHits = countOccurrences(document, trimmed);
  if (exactHits > 0) {
    const start = nearestIndex(document, trimmed, near);
    return { start, end: start + trimmed.length, method: "EXACT", occurrences: exactHits };
  }

  const doc = folded ?? fold(document);
  const needle = fold(trimmed).text;
  if (needle.length === 0) return null;
  const foldedHits = countOccurrences(doc.text, needle);
  if (foldedHits === 0) return null;
  const foldedNear = nearestFoldedIndex(doc, near);
  const at = nearestIndex(doc.text, needle, foldedNear);
  const start = doc.origin[at];
  const last = doc.origin[at + needle.length - 1];
  if (start === undefined || last === undefined) return null;
  return { start, end: last + 1, method: "FOLDED", occurrences: foldedHits };
}

function nearestIndex(haystack: string, needle: string, near: number): number {
  let best = haystack.indexOf(needle);
  for (let at = best; at !== -1; at = haystack.indexOf(needle, at + 1)) {
    if (Math.abs(at - near) < Math.abs(best - near)) best = at;
  }
  return best;
}

function nearestFoldedIndex(doc: FoldedText, near: number): number {
  // origin is increasing, so binary search for the first folded index at or after `near`
  let lo = 0;
  let hi = doc.origin.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((doc.origin[mid] ?? 0) < near) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
