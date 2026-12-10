/**
 * Demo yield curves.
 *
 * This is the only file to replace or feed when real curve data is added:
 * `curveSeeds()` gives the rows the comparison opens with and `demoHistory()`
 * the curves stored per date. `demoCurve()` builds the curve of a country the
 * user adds in the picker. Everything else in src/data/yield-curves and the
 * panel reads these; they only need CurveRow/CurveCountry.
 */
import type { CurveCountry, CurveRow } from "./types";

export const TENORS = ["1M", "2M", "3M", "4M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"] as const;
/** The same tenors as the chart's x axis writes them. */
export const TENOR_LABELS = ["1 month", "2 months", "3 months", "4 months", "6 months", "1 year", "2 years", "3 years", "5 years", "7 years", "10 years", "20 years", "30 years"] as const;
/** Months of each tenor: the yield curve chart's horizontal scale. */
export const TENOR_MONTHS = [1, 2, 3, 4, 6, 12, 24, 36, 60, 84, 120, 240, 360] as const;
/** The eleven key tenors (2M and 4M left out) the table shows by default. */
export const KEY_TENOR_INDICES = [0, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export const CURVE_COLORS = ["#3179F5", "#4CC675", "#FFA726", "#F23645", "#9C27B0", "#00BCD4", "#E91E63", "#8BC34A"];

/** The sample US curve at 1M, 3M, 6M, 1Y, 2Y, 3Y, 5Y, 7Y, 10Y, 20Y, 30Y. */
const US_CURRENT = [4.168, 4.325, 4.518, 4.668, 4.806, 4.824, 4.855, 4.924, 5.016, 5.421, 5.373];
const US_MONTH_AGO = [3.943, 4.108, 4.256, 4.33, 4.512, 4.582, 4.645, 4.739, 4.859, 5.294, 5.263];
const US_YEAR_AGO = [3.729, 3.708, 3.687, 3.603, 3.564, 3.586, 3.715, 3.905, 4.139, 4.757, 4.793];

/** The eleven key tenors with 2M and 4M placed between them, for the thirteen-tenor chart. */
function fullCurve(key: readonly number[]): number[] {
  const out = [...key];
  out.splice(1, 0, +((out[0] + out[1]) / 2).toFixed(3));
  out.splice(3, 0, +(out[2] + (out[3] - out[2]) / 3).toFixed(3));
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A month `n` months from `date`, its day kept unless the month is shorter. */
function addMonths(date: Date, n: number): Date {
  const y = date.getFullYear();
  const m = date.getMonth() + n;
  const day = Math.min(date.getDate(), new Date(y, m + 1, 0).getDate());
  return new Date(y, m, day);
}

let nextId = 0;
function row(code: string, country: string, name: string, date: Date, values: number[]): CurveRow {
  return { id: `yc_${nextId++}`, code, country, name, date: iso(date), on: true, values };
}

/** The curves the comparison starts with: the US curve today, a month and a year ago. */
export function curveSeeds(today = new Date()): CurveRow[] {
  nextId = 0;
  return [
    row("US", "USA", "Current", today, fullCurve(US_CURRENT)),
    row("US", "USA", "1 month ago", addMonths(today, -1), fullCurve(US_MONTH_AGO)),
    row("US", "USA", "1 year ago", addMonths(today, -12), fullCurve(US_YEAR_AGO)),
  ];
}

/** The curves stored per date (ISO), so a row going back to a known date shows its yields again. */
export function demoHistory(seeds: CurveRow[]): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const r of seeds) out[r.date] = [...r.values];
  return out;
}

/** A smooth demo curve from a short and a long rate, only for countries the picker adds. */
export function demoCurve(name: string, shortRate: number, longRate: number): number[] {
  let seed = 0;
  for (const ch of name) seed += ch.charCodeAt(0);
  return TENOR_MONTHS.map((m, i) => {
    const base = shortRate + (longRate - shortRate) * (1 - Math.exp(-m / 60));
    const noise = (((seed * (i + 7) * 7919) % 1000) / 1000 - 0.5) * Math.max(0.04, Math.abs(longRate - shortRate) * 0.03);
    return +(base + noise).toFixed(3);
  });
}

/** Countries the "Add" picker lists, grouped by region, with the rates of their demo curves. */
export const MOCK_COUNTRIES: CurveCountry[] = [
  { code: "US", name: "USA", region: "North America", shortRate: 4.2, longRate: 5.4 },
  { code: "CA", name: "Canada", region: "North America", shortRate: 2.4, longRate: 3.6 },
  { code: "MX", name: "Mexico", region: "North America", shortRate: 7.0, longRate: 9.2 },
  { code: "BR", name: "Brazil", region: "South America", shortRate: 14.2, longRate: 13.6 },
  { code: "CL", name: "Chile", region: "South America", shortRate: 5.0, longRate: 5.7 },
  { code: "CO", name: "Colombia", region: "South America", shortRate: 9.0, longRate: 11.5 },
  { code: "PE", name: "Peru", region: "South America", shortRate: 5.0, longRate: 6.6 },
  { code: "AT", name: "Austria", region: "Europe", shortRate: 2.0, longRate: 3.2 },
  { code: "BE", name: "Belgium", region: "Europe", shortRate: 2.0, longRate: 3.6 },
  { code: "CH", name: "Switzerland", region: "Europe", shortRate: 0.2, longRate: 0.7 },
  { code: "CZ", name: "Czech Republic", region: "Europe", shortRate: 3.8, longRate: 4.4 },
  { code: "DE", name: "Germany", region: "Europe", shortRate: 1.9, longRate: 3.1 },
  { code: "DK", name: "Denmark", region: "Europe", shortRate: 1.8, longRate: 3.0 },
  { code: "ES", name: "Spain", region: "Europe", shortRate: 2.0, longRate: 3.8 },
  { code: "EU", name: "European Union", region: "Europe", shortRate: 2.1, longRate: 3.3 },
  { code: "FI", name: "Finland", region: "Europe", shortRate: 2.0, longRate: 3.4 },
  { code: "FR", name: "France", region: "Europe", shortRate: 2.0, longRate: 3.9 },
  { code: "GB", name: "United Kingdom", region: "Europe", shortRate: 3.9, longRate: 5.2 },
  { code: "GR", name: "Greece", region: "Europe", shortRate: 2.0, longRate: 4.1 },
  { code: "HU", name: "Hungary", region: "Europe", shortRate: 6.5, longRate: 7.0 },
  { code: "IE", name: "Ireland", region: "Europe", shortRate: 2.0, longRate: 3.4 },
  { code: "IS", name: "Iceland", region: "Europe", shortRate: 7.0, longRate: 6.5 },
  { code: "IT", name: "Italy", region: "Europe", shortRate: 2.1, longRate: 4.4 },
  { code: "LT", name: "Lithuania", region: "Europe", shortRate: 2.0, longRate: 3.6 },
  { code: "NL", name: "Netherlands", region: "Europe", shortRate: 2.0, longRate: 3.2 },
  { code: "NO", name: "Norway", region: "Europe", shortRate: 4.0, longRate: 4.0 },
  { code: "PL", name: "Poland", region: "Europe", shortRate: 5.0, longRate: 5.8 },
  { code: "PT", name: "Portugal", region: "Europe", shortRate: 2.0, longRate: 3.7 },
  { code: "RO", name: "Romania", region: "Europe", shortRate: 6.5, longRate: 7.4 },
  { code: "RU", name: "Russia", region: "Europe", shortRate: 14.0, longRate: 13.0 },
  { code: "SE", name: "Sweden", region: "Europe", shortRate: 2.0, longRate: 3.0 },
  { code: "TR", name: "Turkey", region: "Europe", shortRate: 38.0, longRate: 29.0 },
  { code: "UA", name: "Ukraine", region: "Europe", shortRate: 16.0, longRate: 15.0 },
  { code: "AU", name: "Australia", region: "Asia Pacific", shortRate: 3.6, longRate: 5.0 },
  { code: "CN", name: "China", region: "Asia Pacific", shortRate: 1.4, longRate: 2.4 },
  { code: "HK", name: "Hong Kong", region: "Asia Pacific", shortRate: 3.0, longRate: 3.4 },
  { code: "ID", name: "Indonesia", region: "Asia Pacific", shortRate: 5.5, longRate: 7.0 },
  { code: "IN", name: "India", region: "Asia Pacific", shortRate: 5.7, longRate: 6.9 },
  { code: "JP", name: "Japan", region: "Asia Pacific", shortRate: 0.5, longRate: 3.4 },
  { code: "KR", name: "South Korea", region: "Asia Pacific", shortRate: 2.5, longRate: 2.8 },
  { code: "MY", name: "Malaysia", region: "Asia Pacific", shortRate: 3.1, longRate: 3.9 },
  { code: "NZ", name: "New Zealand", region: "Asia Pacific", shortRate: 3.3, longRate: 5.0 },
  { code: "PH", name: "Philippines", region: "Asia Pacific", shortRate: 5.5, longRate: 6.4 },
  { code: "PK", name: "Pakistan", region: "Asia Pacific", shortRate: 11.0, longRate: 12.0 },
  { code: "SG", name: "Singapore", region: "Asia Pacific", shortRate: 1.6, longRate: 2.7 },
  { code: "TH", name: "Thailand", region: "Asia Pacific", shortRate: 1.6, longRate: 2.8 },
  { code: "TW", name: "Taiwan", region: "Asia Pacific", shortRate: 1.1, longRate: 1.5 },
  { code: "VN", name: "Vietnam", region: "Asia Pacific", shortRate: 1.8, longRate: 3.6 },
  { code: "EG", name: "Egypt", region: "Middle East & Africa", shortRate: 24.0, longRate: 23.0 },
  { code: "IL", name: "Israel", region: "Middle East & Africa", shortRate: 4.0, longRate: 5.0 },
  { code: "KE", name: "Kenya", region: "Middle East & Africa", shortRate: 14.0, longRate: 15.0 },
  { code: "NG", name: "Nigeria", region: "Middle East & Africa", shortRate: 18.0, longRate: 16.0 },
  { code: "SA", name: "Saudi Arabia", region: "Middle East & Africa", shortRate: 5.0, longRate: 5.5 },
  { code: "ZA", name: "South Africa", region: "Middle East & Africa", shortRate: 7.5, longRate: 10.5 },
];
