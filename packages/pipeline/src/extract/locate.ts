// Guideline locator.
//
// Some instruments are 190,000 characters of partnership agreement with a one page guidelines
// exhibit. The locator keeps the opening of every document (title, date, parties, recitals), every
// line that speaks about effectiveness or amendment, and the passages dense in guideline language,
// within a character budget. Documents under the budget are sent whole. What it drops is measured:
// the evals report how many answer key quotes fall outside the excerpt (locator recall).

export interface Excerpt {
  readonly text: string; // the excerpt sent to the model, with omissions marked
  readonly ranges: ReadonlyArray<readonly [number, number]>; // [start, end) offsets of the full text that were kept
  readonly whole: boolean;
}

const OMISSION = "\n[... omitted ...]\n";

const LIMIT_WORDS =
  /\b(shall not exceed|not to exceed|no more than|not more than|in excess of|at least|not less than|less than|greater than|minimum|maximum|up to|limited to|limit|cap|floor|prohibited|may not|shall not invest|no investments? in|only)\b/i;
const NUMBER = /(\d+(?:\.\d+)?\s*(?:%|percent|per cent|x\b|times\b|years?\b|days?\b)|\$\s?\d[\d,]*|\b(?:one|two|three|four|five|ten|fifteen|twenty|twenty-five|thirty|forty|fifty)\s+(?:percent|per cent|years?|days?|business days?)\b)/i;
const DOMAIN =
  /\b(issuer|rated|rating|investment grade|below investment grade|NAIC|duration|maturity|leverage|exposure|concentration|net asset value|NAV|surplus|admitted assets|equity|cash equivalents?|treasur(?:y|ies)|derivatives?|currency|country|countries|region|sector|industry|liquidity|illiquid|distressed|high yield|guidelines?|restrictions?|breach|cure|dispose|remed(?:y|iate|ial)|time of (?:purchase|investment|acquisition))\b/i;
const HEADING = /^(?:schedule|exhibit|annex|appendix|attachment)\s+[a-z0-9-]+\b|investment (?:guidelines|restrictions|policy|parameters|limitations)/i;
const EFFECT =
  /\b(effective (?:as of|on|from|date)|made effective|shall become effective|with effect from|dated as of|amended and restated|hereby amended|deleted in its entirety|replaced (?:by|with)|amendment no|supersedes?|terminat(?:e|es|ion))\b/i;

interface Line {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text[i] === "\n") {
      lines.push({ start, end: i, text: text.slice(start, i) });
      start = i + 1;
    }
  }
  return lines;
}

function scoreLine(line: string): number {
  let score = 0;
  const hasNumber = NUMBER.test(line);
  const hasLimit = LIMIT_WORDS.test(line);
  const hasDomain = DOMAIN.test(line);
  if (hasNumber && hasLimit) score += 3;
  if (hasNumber && hasDomain) score += 2;
  if (hasLimit && hasDomain) score += 2;
  if (HEADING.test(line)) score += 3;
  return score;
}

function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && range[0] <= last[1] + 1) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

export function locate(text: string, budget = 250_000): Excerpt {
  if (text.length <= budget) return { text, ranges: [[0, text.length]], whole: true };

  const lines = splitLines(text);
  const opening: [number, number] = [0, Math.min(text.length, 4_000)];
  const effect: Array<[number, number]> = [];
  const windows: Array<{ range: [number, number]; score: number }> = [];

  lines.forEach((line, i) => {
    if (EFFECT.test(line.text)) effect.push([line.start, Math.min(line.end, line.start + 1_500)]);
    const score = scoreLine(line.text);
    if (score < 4) return;
    const from = lines[Math.max(0, i - 3)];
    const to = lines[Math.min(lines.length - 1, i + 3)];
    if (from === undefined || to === undefined) return;
    windows.push({ range: [from.start, to.end], score });
  });

  // Merge overlapping windows into passages and rank them by score per character.
  const passages = mergeRanges(windows.map((w) => w.range)).map((range) => {
    const score = windows.filter((w) => w.range[0] >= range[0] && w.range[1] <= range[1]).reduce((s, w) => s + w.score, 0);
    return { range, density: score / Math.max(1, range[1] - range[0]) * 1_000, score };
  });
  passages.sort((a, b) => b.score - a.score || b.density - a.density);

  const chosen: Array<[number, number]> = [opening, ...effect];
  let used = chosen.reduce((sum, r) => sum + (r[1] - r[0]), 0);
  for (const passage of passages) {
    const size = passage.range[1] - passage.range[0];
    if (used + size > budget) continue;
    chosen.push(passage.range);
    used += size;
  }

  const ranges = mergeRanges(chosen);
  const parts: string[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) parts.push(OMISSION);
    parts.push(text.slice(start, end));
    cursor = end;
  }
  if (cursor < text.length) parts.push(OMISSION);
  return { text: parts.join(""), ranges, whole: false };
}
