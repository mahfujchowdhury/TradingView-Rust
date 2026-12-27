/*
 * Table view rows: the loaded bars as table rows, newest first, formatted for
 * the chart's time zone and price format.
 */
import type { OHLC } from "./chart-types";
import { formatAxisTime, type AxisFmt } from "./view/helpers";

/** Rows shown: the latest loaded bars (the chart can hold tens of thousands). */
export const TABLE_VIEW_MAX_ROWS = 500;

export type ChartTableRow = {
  key: number;
  time: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  dir: "up" | "down";
};

export function chartTableRows(
  bars: readonly OHLC[],
  opts: {
    timeZone: string;
    intraday: boolean;
    fmt?: AxisFmt;
    formatPrice: (v: number) => string;
    formatVolume: (v: number) => string;
  },
): ChartTableRow[] {
  const start = Math.max(0, bars.length - TABLE_VIEW_MAX_ROWS);
  const out: ChartTableRow[] = [];
  for (let i = bars.length - 1; i >= start; i--) {
    const b = bars[i];
    out.push({
      key: i,
      time: formatAxisTime(Number(b.time), opts.timeZone, opts.intraday, false, opts.fmt),
      open: opts.formatPrice(b.open),
      high: opts.formatPrice(b.high),
      low: opts.formatPrice(b.low),
      close: opts.formatPrice(b.close),
      volume: b.volume == null ? "—" : opts.formatVolume(b.volume),
      dir: b.close >= b.open ? "up" : "down",
    });
  }
  return out;
}
