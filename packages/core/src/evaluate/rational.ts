// Exact rational arithmetic for measures that are not whole cents.
//
// Shares of an account, weighted averages and year fractions are ratios of integers. Holding them as
// a bigint numerator over a positive bigint denominator keeps every comparison against a written
// threshold exact (a cross multiplication, the same move compareRatioToPercent makes), and display
// text is rounded from the exact value only at the very end. No float appears in this module.

export interface Rational {
  readonly n: bigint; // carries the sign
  readonly d: bigint; // always positive, and coprime with n
}

const abs = (x: bigint): bigint => (x < 0n ? -x : x);

function gcd(a: bigint, b: bigint): bigint {
  let x = abs(a);
  let y = abs(b);
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

export function ratio(numerator: bigint, denominator = 1n): Rational {
  if (denominator === 0n) throw new Error("ratio with a zero denominator");
  const flip = denominator < 0n ? -1n : 1n;
  const g = gcd(numerator, denominator);
  return { n: (flip * numerator) / g, d: (flip * denominator) / g };
}

export const ZERO: Rational = ratio(0n);

/** A signed decimal written as text, such as "5", "-0.25" or "12.500". */
export function decimal(text: string): Rational {
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (match === null) throw new Error(`not a decimal: ${text}`);
  const fraction = match[3] ?? "";
  const digits = BigInt((match[2] ?? "0") + fraction);
  return ratio(match[1] === "-" ? -digits : digits, 10n ** BigInt(fraction.length));
}

export const add = (a: Rational, b: Rational): Rational => ratio(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Rational, b: Rational): Rational => ratio(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Rational, b: Rational): Rational => ratio(a.n * b.n, a.d * b.d);

/** Sign of a minus b, by cross multiplication (both denominators are positive). */
export function compare(a: Rational, b: Rational): -1 | 0 | 1 {
  const left = a.n * b.d;
  const right = b.n * a.d;
  return left < right ? -1 : left > right ? 1 : 0;
}

/** The largest integer not above the value. */
export function floor(value: Rational): bigint {
  const q = value.n / value.d; // truncates toward zero
  return value.n < 0n && q * value.d !== value.n ? q - 1n : q;
}

/** Fixed decimals, rounding half away from zero. */
export function fixed(value: Rational, decimals: number): string {
  const factor = 10n ** BigInt(decimals);
  const scaled = abs(value.n) * factor;
  let units = scaled / value.d;
  if ((scaled % value.d) * 2n >= value.d) units += 1n;
  const digits = units.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const body = decimals === 0 ? whole : `${whole}.${digits.slice(digits.length - decimals)}`;
  return value.n < 0n && units !== 0n ? `-${body}` : body;
}

/**
 * At least `min` decimals, and as many more as it takes for the text to differ from each reference's
 * whenever the values differ. A share of 5.004% beside a 5% limit reads "5.004", never "5.00", so a
 * failing figure can never print as if it sat on the limit. Rounding is monotone, so the order of two
 * texts is the order of their values.
 */
export function fixedBeside(value: Rational, references: readonly Rational[], min: number): string {
  for (let decimals = min; decimals < 60; decimals++) {
    const text = fixed(value, decimals);
    if (references.every((reference) => compare(value, reference) === 0 || fixed(reference, decimals) !== text)) return text;
  }
  return fixed(value, 60);
}
