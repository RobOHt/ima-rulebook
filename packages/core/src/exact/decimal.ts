// Exact comparison of measured ratios against written thresholds.
//
// A position of exactly 5.00% must pass "no more than 5%". In floating point, 266230.60 plus
// 3638693.68 over 78098485.60 is 0.05000000000000001 and fails; in integer minor units it is
// exactly one twentieth and passes. Money is therefore held as bigint cents and thresholds as
// decimal text, and every comparison is a cross multiplication.

import type { Comparator, DecimalText } from "../rulebook/schema.ts";

export interface ScaledDecimal {
  readonly digits: bigint; // value * 10^scale
  readonly scale: number;
}

export function parseDecimal(text: DecimalText): ScaledDecimal {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (match === null) throw new Error(`not an unsigned decimal: ${text}`);
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? "";
  return { digits: BigInt(whole + fraction), scale: fraction.length };
}

/** Parse a money amount such as "1234.5" or "1,234.50" into integer cents, rounding half up at the third decimal. */
export function toCents(amount: string): bigint {
  const clean = amount.replace(/,/g, "").trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(clean);
  if (match === null) throw new Error(`not a money amount: ${amount}`);
  const negative = match[1] === "-";
  const whole = BigInt(match[2] ?? "0");
  const fraction = (match[3] ?? "").padEnd(3, "0");
  const cents = BigInt(fraction.slice(0, 2));
  const roundUp = Number(fraction[2]) >= 5 ? 1n : 0n;
  const value = whole * 100n + cents + roundUp;
  return negative ? -value : value;
}

/** Sign of (numerator / denominator) minus (threshold percent / 100). Denominator must be positive. */
export function compareRatioToPercent(numerator: bigint, denominator: bigint, percent: DecimalText): -1 | 0 | 1 {
  if (denominator <= 0n) throw new Error("denominator must be positive");
  const { digits, scale } = parseDecimal(percent);
  const left = numerator * 100n * 10n ** BigInt(scale);
  const right = digits * denominator;
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Sign of value minus threshold, both decimals. */
export function compareDecimals(value: DecimalText, threshold: DecimalText): -1 | 0 | 1 {
  const a = parseDecimal(value);
  const b = parseDecimal(threshold);
  const scale = Math.max(a.scale, b.scale);
  const left = a.digits * 10n ** BigInt(scale - a.scale);
  const right = b.digits * 10n ** BigInt(scale - b.scale);
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Whether a comparison result satisfies the comparator: sign is measured minus limit. */
export function satisfies(sign: -1 | 0 | 1, cmp: Comparator): boolean {
  switch (cmp) {
    case "LT":
      return sign < 0;
    case "LTE":
      return sign <= 0;
    case "GT":
      return sign > 0;
    case "GTE":
      return sign >= 0;
    default: {
      const unreachable: never = cmp;
      throw new Error(`unknown comparator ${String(unreachable)}`);
    }
  }
}

/** Percentage with a fixed number of decimals for display, computed exactly. */
export function formatPercent(numerator: bigint, denominator: bigint, decimals = 2): string {
  if (denominator <= 0n) throw new Error("denominator must be positive");
  const factor = 10n ** BigInt(decimals);
  const scaled = (numerator * 100n * factor * 2n + denominator) / (denominator * 2n); // round half up
  const whole = scaled / factor;
  const fraction = (scaled % factor).toString().padStart(decimals, "0");
  return decimals === 0 ? `${whole}%` : `${whole}.${fraction}%`;
}
