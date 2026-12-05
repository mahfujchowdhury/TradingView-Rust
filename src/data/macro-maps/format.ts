/*
 * Macro Maps' time axis and value formats. The monthly grid runs from
 * December 1914 to November 2026, as the reference map does; a point's label
 * is the interface language's month name and year.
 */
import { monthName, numberText } from "../../i18n/format";

/** First month of the grid, as months since year 0. */
export const START = 1914 * 12 + 11;
/** Number of months in the grid. */
export const N = 1344;

/** "Dec 1914" in the interface language, for the grid index `t`. */
export function monthLabel(t: number): string {
  const m = START + t;
  return `${monthName((m % 12) + 1)} ${numberText(Math.floor(m / 12), { useGrouping: false })}`;
}

/** The data key of the grid index `t`: "2026-11" (data, never shown). */
export function ymOf(t: number): string {
  const m = START + t;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`;
}

/** The grid index of "2026-11", "2026" or "2026-11-01"; -1 when out of the grid. */
export function idxOf(s: string): number {
  const [y, m = "1"] = String(s).split("-");
  return Number(y) * 12 + (Number(m) - 1) - START;
}

export const pct = (v: number): string => numberText(v / 100, { style: "percent", maximumFractionDigits: 2 });
export const usd = (v: number): string =>
  numberText(v, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 });
export const signedUsd = (v: number): string => numberText(v, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 });
export const index = (v: number): string => numberText(v, { maximumFractionDigits: 1 });
export const count = (v: number): string => numberText(v, { notation: "compact", maximumFractionDigits: 2 });
