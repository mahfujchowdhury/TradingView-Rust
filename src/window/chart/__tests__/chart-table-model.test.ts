import { describe, expect, it } from "vitest";
import { chartTableRows, TABLE_VIEW_MAX_ROWS } from "../chart-table-model";

const bar = (time: number, open: number, close: number, volume?: number) => ({
  time,
  open,
  high: Math.max(open, close) + 1,
  low: Math.min(open, close) - 1,
  close,
  ...(volume === undefined ? {} : { volume }),
});

describe("chartTableRows", () => {
  it("lists the bars newest first, formatted", () => {
    const rows = chartTableRows([bar(100, 10, 12, 1500), bar(200, 12, 11)], {
      timeZone: "UTC",
      intraday: false,
      formatPrice: (v) => v.toFixed(2),
      formatVolume: (v) => `${v}`,
    });
    expect(rows.map((r) => r.key)).toEqual([1, 0]);
    expect(rows[0]).toMatchObject({ open: "12.00", high: "13.00", low: "10.00", close: "11.00", volume: "—", dir: "down" });
    expect(rows[1]).toMatchObject({ close: "12.00", volume: "1500", dir: "up" });
    expect(rows[0].time).toContain("'70");
  });

  it("shows the latest 500 bars", () => {
    const bars = Array.from({ length: TABLE_VIEW_MAX_ROWS + 20 }, (_, i) => bar(i + 1, 1, 1, 1));
    const rows = chartTableRows(bars, {
      timeZone: "UTC",
      intraday: true,
      formatPrice: String,
      formatVolume: String,
    });
    expect(rows).toHaveLength(TABLE_VIEW_MAX_ROWS);
    expect(rows[0].key).toBe(bars.length - 1);
    expect(rows[rows.length - 1].key).toBe(20);
  });
});
