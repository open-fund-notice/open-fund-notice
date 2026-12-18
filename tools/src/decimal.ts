/**
 * Exact decimal arithmetic for OFN amounts: decimal strings with up to six
 * places, added as integers of millionths. Never floating point.
 */

const SCALE = BigInt(1_000_000);
export const ZERO = BigInt(0);

export function micros(amount: string): bigint {
  const negative = amount.startsWith("-");
  const [whole, frac = ""] = amount.replace(/^-/, "").split(".");
  const value = BigInt(whole || "0") * SCALE + BigInt((frac + "000000").slice(0, 6));
  return negative ? -value : value;
}

/** Millionths back to a decimal string with at least two places. */
export function fromMicros(value: bigint): string {
  const negative = value < ZERO;
  const abs = negative ? -value : value;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(6, "0").replace(/0{1,4}$/, "");
  return `${negative ? "-" : ""}${whole}.${frac.length < 2 ? frac.padEnd(2, "0") : frac}`;
}

export function sum(values: Array<string | undefined | null>): bigint {
  return values.reduce<bigint>((acc, v) => acc + (v != null ? micros(v) : ZERO), ZERO);
}

/**
 * A number from a spreadsheet cell as an OFN amount. Spreadsheet numbers are
 * binary floats, so they are rounded to `places` (two for money).
 */
export function amountFromNumber(n: number, places = 2): string {
  if (!Number.isFinite(n)) throw new Error(`not a number: ${n}`);
  const fixed = Math.abs(n).toFixed(places);
  const s = (n < 0 && Number(fixed) !== 0 ? "-" : "") + fixed;
  return s;
}

/** A fraction such as an ownership share, up to eight places, without trailing zeros. */
export function fractionFromNumber(n: number): string {
  return n.toFixed(8).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}
