/**
 * Yield Curves data: the tenors, the demo source (./mock) and the small date
 * helpers the panel shares. Replace ./mock with live data when it arrives.
 */
import { monthName } from "../../i18n/format";
import { KEY_TENOR_INDICES, MOCK_COUNTRIES, TENOR_MONTHS, TENORS } from "./mock";
import type { CurveCountry, Tenor } from "./types";

export * from "./live";
export * from "./mock";
export type { CurveCountry, CurveRow, Tenor } from "./types";

export const keyTenorIndices: readonly number[] = KEY_TENOR_INDICES;

export function countryOf(code: string): CurveCountry | undefined {
  return MOCK_COUNTRIES.find((c) => c.code === code);
}

/** The picker's regions in their display order. */
export function countryRegions(): { region: string; countries: CurveCountry[] }[] {
  const order: string[] = [];
  const byRegion = new Map<string, CurveCountry[]>();
  for (const c of MOCK_COUNTRIES) {
    let list = byRegion.get(c.region);
    if (!list) {
      list = [];
      byRegion.set(c.region, list);
      order.push(c.region);
    }
    list.push(c);
  }
  return order.map((region) => ({ region, countries: byRegion.get(region) ?? [] }));
}

/** The months of a tenor index on the chart's time scale. */
export const tenorMonths = (index: number): number => TENOR_MONTHS[index] ?? index;

/** The tenor at `index` (undefined past the end). */
export const tenorAt = (index: number): Tenor | undefined => TENORS[index];

/** "Dec 8, 2026" of an ISO yyyy-mm-dd day, as the reference yield curve shows it. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return y && m && d ? `${monthName(m)} ${d}, ${y}` : day;
}

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function startOfToday(): Date {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

function shifted(date: Date, days: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function shiftedMonths(date: Date, months: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const day = Math.min(date.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
  return new Date(d.getFullYear(), d.getMonth(), day);
}

export type RelativeOption = {
  /** English key the panel translates. */
  label: "Current" | "Yesterday" | "1 week ago" | "1 month ago" | "1 year ago";
  iso: string;
};

/** The quick dates of the date picker's Relative tab. */
export function relativeDates(today = startOfToday()): RelativeOption[] {
  return [
    { label: "Current", iso: isoOf(today) },
    { label: "Yesterday", iso: isoOf(shifted(today, -1)) },
    { label: "1 week ago", iso: isoOf(shifted(today, -7)) },
    { label: "1 month ago", iso: isoOf(shiftedMonths(today, -1)) },
    { label: "1 year ago", iso: isoOf(shiftedMonths(today, -12)) },
  ];
}

/** Today as an ISO day. */
export function todayIso(): string {
  return isoOf(startOfToday());
}

/** The four quarters of the value scale the table's heatmap colours use. */
export function heatBucket(values: readonly number[]): (value: number) => number {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = (max - min) / 4 || 1;
  return (value) => 0.2 * (Math.min(3, Math.floor((value - min) / step)) + 1);
}

/** `#3179F5` → "49,121,245" for rgba(). */
export function hexRgb(hex: string): string {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");
}
