// Number formatting. A missing figure is shown as missing, never as zero.

export const NOT_REPORTED = "n/a";

/** 0.943 as "94.3%"; null as "n/a". */
export function pct(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined ? NOT_REPORTED : `${(value * 100).toFixed(digits)}%`;
}

/** Dollars with cents, or more decimals for amounts under a dollar ("$0.149"). */
export function usd(value: number): string {
  if (Math.abs(value) >= 100) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (Math.abs(value) >= 1) return `$${value.toFixed(2)}`;
  return `$${value.toFixed(3)}`;
}

/** Milliseconds as seconds, "21.5 s". */
export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** Integer cents as dollars, "$1,234,567.89", keeping the sign. */
export function cents(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}$${whole}.${fraction}`;
}

/** Integer cents as a compact dollar figure, "$12.4m". */
export function compactCents(value: bigint): string {
  const dollars = Number(value / 100n);
  const abs = Math.abs(dollars);
  const sign = dollars < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}bn`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}m`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "a, b and c". */
export function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;
}
