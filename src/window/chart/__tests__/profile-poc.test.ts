import { describe, expect, it, vi } from "vitest";
import type { SymbolSession } from "../../../bindings";

vi.mock("../../../bindings", () => ({ commands: { getSymbolSession: vi.fn() } }));
vi.mock("../../../data/providers", () => ({ defaultExchange: () => "NASDAQ" }));

import { SymbolSessions } from "../../../data/session/symbol-sessions";
import type { TpoChartStyle } from "../../header/chart-settings";
import { toProfile } from "../custom-series";
import { pocOf, valueArea } from "../profiles/vbp-engine";
import type { OHLC } from "../chart-types";
import type { UTCTimestamp } from "lightweight-charts";

const session: SymbolSession = {
  timezone: "America/New_York",
  session: "0930-1600",
  subsessions: [],
  holidays: "",
  corrections: "",
  pricescale: 100,
  minmov: 1,
  variableTickSize: "",
  intervals: [],
};

const t0 = Date.UTC(2026, 10, 2, 15, 0) / 1000;
const bar = (i: number, low: number, high: number): OHLC => ({
  time: (t0 + i * 60) as UTCTimestamp,
  open: low,
  high,
  low,
  close: high,
});

/** The row counts of a TPO block, laid out from its first row. */
function blockCounts(t: { rows: { index: number; periods: number[] }[] }): { counts: number[]; firstRow: number } {
  const firstRow = t.rows[0].index;
  const lastRow = t.rows[t.rows.length - 1].index;
  const counts = new Array<number>(lastRow - firstRow + 1).fill(0);
  for (const row of t.rows) counts[row.index - firstRow] = row.periods.length;
  return { counts, firstRow };
}

describe("chart-type TPO block profile", () => {
  it("puts POC and the value area on the studies' row rules", () => {
    // One period, one bar: every row it spans holds one block.
    const [first] = toProfile([bar(0, 100, 124)], "tpo", undefined, new SymbolSessions(session));
    const t = first.tpo!;
    expect(t.periods.length).toBe(1);
    const { counts, firstRow } = blockCounts(t);
    const poc = pocOf(counts);
    const [lo, hi] = valueArea(counts, poc, 70);
    expect(t.poc).toBeCloseTo(t.gridLow + (firstRow + poc + 0.5) * t.rowSize, 8);
    expect(t.val).toBeCloseTo(t.gridLow + (firstRow + lo) * t.rowSize, 8);
    expect(t.vah).toBeCloseTo(t.gridLow + (firstRow + hi + 1) * t.rowSize, 8);
  });

  it("matches pocOf / valueArea on an uneven profile", () => {
    const bars = [bar(0, 100, 124), bar(1, 104, 110), bar(2, 106, 112), bar(3, 101, 103), bar(4, 115, 120)];
    const [first] = toProfile(bars, "tpo", undefined, new SymbolSessions(session));
    const t = first.tpo!;
    const { counts, firstRow } = blockCounts(t);
    const poc = pocOf(counts);
    const [lo, hi] = valueArea(counts, poc, 70);
    expect(t.poc).toBeCloseTo(t.gridLow + (firstRow + poc + 0.5) * t.rowSize, 8);
    expect(t.val).toBeCloseTo(t.gridLow + (firstRow + lo) * t.rowSize, 8);
    expect(t.vah).toBeCloseTo(t.gridLow + (firstRow + hi + 1) * t.rowSize, 8);
  });

  it("groups bars into fixed-length block periods", () => {
    // 150 one-minute bars: 0-59, 60-119 and 120-149 are three one-hour blocks.
    const bars = Array.from({ length: 150 }, (_, i) => bar(i, 100, 124));
    const tpo = { period: "day", blockMinutes: 60, rowTicks: 0, vaPercent: 70 } as TpoChartStyle;
    const [first] = toProfile(bars, "tpo", undefined, new SymbolSessions(session), tpo);
    const t = first.tpo!;
    expect(t.periods.length).toBe(3);
    expect(t.rows.every((r) => r.periods.every((p) => p >= 0 && p < 3))).toBe(true);
    // Every row traded in all three blocks, so each holds three TPOs.
    expect(Math.max(...t.rows.map((r) => r.periods.length))).toBe(3);
  });
});
