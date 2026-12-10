/** Values, dates and amounts as the calendar shows them. */
import { monthName, numberText, weekdayText } from "../../i18n/format";

function num(n: number, digits: number | { min: number; max: number }): string {
  return typeof digits === "number"
    ? numberText(n, { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : numberText(n, { minimumFractionDigits: digits.min, maximumFractionDigits: digits.max });
}

function negative(text: string): string {
  return text.startsWith("-") ? text.replace("-", "\u2212") : text;
}

/** A value with its unit: "3.1%", "160K", "1.330M", "2.000B $". */
export function valueText(value: number | null | undefined, unit: string): string {
  if (value == null || Number.isNaN(value)) return "\u2014";
  const n = value;
  switch (unit) {
    case "%":
      return negative(num(n, 1)) + "%";
    case "K":
      return negative(num(n, Number.isInteger(n) ? 0 : 1)) + "K";
    case "M":
      return negative(num(n, 3)) + "M";
    case "B$":
      return negative(num(n, 3)) + "B $";
    case "BARS":
      return negative(num(n, 0)) + "B ARS";
    case "raw0":
      return negative(num(n, 0));
    case "raw":
      return negative(Number.isInteger(n) ? num(n, 0) : num(n, { min: 0, max: 3 }));
    default:
      return negative(num(n, 1));
  }
}

/** A large amount with a short suffix: "1.23 B" (the cell adds the small "usd"). */
export function bigValue(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "\u2014";
  const a = Math.abs(n);
  if (a >= 1e12) return `${num(n / 1e12, 2)} T`;
  if (a >= 1e9) return `${num(n / 1e9, 2)} B`;
  if (a >= 1e6) return `${num(n / 1e6, 2)} M`;
  if (a >= 1e3) return `${num(n / 1e3, 2)} K`;
  return num(n, 2);
}

/** An amount in USD: "1.230usd". */
export function usdValue(n: number | null | undefined, digits = 2): string {
  if (n == null || Number.isNaN(n)) return "\u2014";
  return negative(num(n, digits)) + "usd";
}

/** (actual − estimate) / |estimate| × 100, null when it cannot be told. */
export function surprise(actual: number | null | undefined, estimate: number | null | undefined): number | null {
  if (actual == null || estimate == null || !Number.isFinite(actual) || !Number.isFinite(estimate) || estimate === 0) return null;
  return ((actual - estimate) / Math.abs(estimate)) * 100;
}

/** A surprise with its sign: "+2.50%". */
export function surpriseText(v: number | null): string {
  if (v == null) return "\u2014";
  return `${v > 0 ? "+" : ""}${negative(num(v, 2))}%`;
}

type DayParts = { y: number; m: number; d: number };

function partsOf(key: string): DayParts | null {
  const [y, m, d] = key.split("-").map(Number);
  return y && m && d ? { y, m, d } : null;
}

/** "Dec 7" of an ISO yyyy-mm-dd day. */
export function monthDayLabel(key: string): string {
  const p = partsOf(key);
  return p ? `${monthName(p.m)} ${p.d}` : key;
}

/** "Dec 7, 2026" of an ISO yyyy-mm-dd day. */
export function dateLabel(key: string): string {
  const p = partsOf(key);
  return p ? `${monthName(p.m)} ${p.d}, ${p.y}` : key;
}

/** "Monday, December 7" of an ISO yyyy-mm-dd day. */
export function dayLongLabel(key: string): string {
  const p = partsOf(key);
  if (!p) return key;
  return `${weekdayText(new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay())}, ${monthName(p.m, "long")} ${p.d}`;
}

/** The week title: "Dec 7 — Dec 13, 2026" ("Dec 28, 2026 — Jan 3, 2027" across years). */
export function rangeTitle(days: readonly string[]): string {
  const a = partsOf(days[0] ?? "");
  const b = partsOf(days[days.length - 1] ?? "");
  if (!a || !b) return "";
  return a.y === b.y
    ? `${monthName(a.m)} ${a.d} \u2014 ${monthName(b.m)} ${b.d}, ${b.y}`
    : `${monthName(a.m)} ${a.d}, ${a.y} \u2014 ${monthName(b.m)} ${b.d}, ${b.y}`;
}
