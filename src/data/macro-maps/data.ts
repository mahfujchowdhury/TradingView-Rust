/*
 * Macro Maps' data layer. A source (the demo in mock.ts, an HTTP endpoint, or
 * `setData` from a host) gives sparse series per country; `normalize` lays
 * them on the monthly grid, carrying a value forward over gaps up to
 * `maxGapMonths`.
 *
 * Real data: set `CONFIG.source = "http"` and fill `CONFIG.endpoints`, or
 * call `setData(indicatorId, raw)` at any time (raw has the same shape as
 * mockSeries: `{ "USA": [["2026-10", 3.1], ...] }`).
 */
import { createSignal } from "solid-js";
import { idxOf, N } from "./format";
import type { MacroIndicator } from "./indicators";
import { mockSeries } from "./mock";
import type { NormalizedSeries, RawSeries } from "./types";
import { A2N, N2A } from "./world";

export const CONFIG = {
  /** "mock" (the demo in mock.ts) or "http" (an endpoint per indicator). */
  source: "mock" as "mock" | "http",
  /** One URL per indicator id; the JSON is a RawSeries. */
  endpoints: { inflation: "", interest: "", gdp: "", unemployment: "", debt: "" } as Record<string, string>,
  /** A value is carried forward over this many months of missing data. */
  maxGapMonths: 18,
  /** A fetch failed and the demo was used instead (the "MOCK DATA" badge). */
  failed: false,
};

const data: Record<string, NormalizedSeries> = {};
const [revision, setRevision] = createSignal(0);

/** Bumped when a series is loaded or replaced: the panel re-renders its colors. */
export const dataRevision = revision;

/** Sparse points → a value per month of the grid, null outside the series. */
export function normalize(raw: RawSeries): NormalizedSeries {
  const out: NormalizedSeries = {};
  for (const key of Object.keys(raw)) {
    const id = A2N[key] ?? (N2A[key] ? key : null);
    if (!id) continue;
    const grid = new Array<number | null>(N).fill(null);
    for (const [stamp, value] of raw[key]) {
      const i = idxOf(stamp);
      if (i >= 0 && i < N && value != null) grid[i] = +value;
    }
    let last = -1e9;
    let carried: number | null = null;
    for (let t = 0; t < N; t++) {
      if (grid[t] != null) {
        last = t;
        carried = grid[t];
      } else if (t - last <= CONFIG.maxGapMonths) {
        grid[t] = carried;
      }
    }
    out[id] = grid;
  }
  return out;
}

/** Load an indicator's series once, from the configured source. */
export async function loadIndicator(ind: MacroIndicator): Promise<void> {
  if (data[ind.id]) return;
  let raw: RawSeries;
  try {
    if (CONFIG.source === "http") {
      const url = CONFIG.endpoints[ind.id];
      if (!url) throw new Error(`no endpoint for ${ind.id}`);
      raw = (await (await fetch(url)).json()) as RawSeries;
    } else {
      raw = mockSeries(ind);
    }
  } catch (e) {
    console.warn("[macro maps] data load failed, using the demo", e);
    CONFIG.failed = true;
    raw = mockSeries(ind);
  }
  data[ind.id] = normalize(raw);
  setRevision((r) => r + 1);
}

/** The normalized series of an indicator, once loaded. */
export function seriesOf(id: string): NormalizedSeries | undefined {
  return data[id];
}

/** Push a real series (same shape as the demo's): replaces the one cached. */
export function setData(id: string, raw: RawSeries): void {
  data[id] = normalize(raw);
  setRevision((r) => r + 1);
}

/** The badge: the demo again supplied the data. */
export function isMockData(): boolean {
  revision();
  return CONFIG.source === "mock" || CONFIG.failed;
}

/** The newest value of a series (`t` defaults to the last month). */
export function valueAt(series: NormalizedSeries | undefined, id: string, t: number): number | null {
  const s = series?.[id];
  return s ? s[t] : null;
}
