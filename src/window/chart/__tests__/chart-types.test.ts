import { describe, expect, it, vi } from "vitest";

vi.mock("../../../bindings", () => ({ commands: {} }));
vi.mock("../../../data/kv", () => ({ getItem: () => null, setItem: () => {}, onExternalChange: () => () => {} }));

import { LineStyle, type Time } from "lightweight-charts";
import type { OHLC } from "lightweight-charts-drawing/core/coords";
import { DEFAULT_SERIES_STYLES, type SeriesStyles } from "../../header/chart-settings";
import type { ChartTokens } from "../chart-tokens";
import {
  CHART_TYPE_ICON,
  CHART_TYPE_IDS,
  createSeriesForType,
  heikinAshiLast,
  isTransformType,
  legendShowsSingleValue,
  libLineStyle,
  setDataForType,
  type AnySeries,
  type ChartTypeId,
} from "../chart-types";
import { CandlePaneView } from "../custom-series";

const bar = (i: number, open: number, high: number, low: number, close: number): OHLC => ({ time: (1000 + i * 60) as Time, open, high, low, close });
// Up, down, up-but-below-the-previous-close.
const raw = [bar(0, 10, 12, 9, 11), bar(1, 11, 11.5, 9.5, 10), bar(2, 9, 10.5, 8.5, 9.8)];

/** A fake series that records setData / applyOptions. */
function fakeSeries() {
  const calls = { data: [] as unknown[], options: [] as unknown[] };
  const series = {
    setData: (d: unknown[]) => void (calls.data = d),
    applyOptions: (o: unknown) => void calls.options.push(o),
  } as unknown as AnySeries;
  return { series, calls };
}
const tokens = (patch: (s: SeriesStyles) => SeriesStyles = (s) => s) => ({ styles: patch(structuredClone(DEFAULT_SERIES_STYLES)) }) as unknown as ChartTokens;

describe("chart type tables", () => {
  it("every type has an icon", () => {
    for (const id of CHART_TYPE_IDS) expect(CHART_TYPE_ICON[id], id).toMatch(/^menu-candles-/);
    expect(CHART_TYPE_IDS.size).toBe(21);
  });

  it("single-value legend for the line / area / column family", () => {
    const single = [...CHART_TYPE_IDS].filter(legendShowsSingleValue);
    expect(single.sort()).toEqual(["area", "baseline", "column", "hlcArea", "line", "lineWithMarkers", "stepline"]);
  });

  it("price-based transforms are rebuilt from the whole history", () => {
    const t = [...CHART_TYPE_IDS].filter(isTransformType);
    expect(t.sort()).toEqual(["kagi", "pb", "pnf", "range", "renko"]);
    expect(isTransformType("ha" as ChartTypeId)).toBe(false);
  });

  it("line style enum", () => {
    expect(libLineStyle(0)).toBe(LineStyle.Solid);
    expect(libLineStyle(1)).toBe(LineStyle.Dashed);
    expect(libLineStyle(2)).toBe(LineStyle.Dotted);
    expect(libLineStyle(7)).toBe(LineStyle.Solid);
  });
});

describe("setDataForType", () => {
  it("candles: body / border / wick colours, or coloured by the previous close", () => {
    const plain = fakeSeries();
    setDataForType(plain.series, "candle", raw, tokens());
    const c = DEFAULT_SERIES_STYLES.candle;
    expect(plain.calls.data).toEqual(raw.map((r, i) => ({
      time: r.time, open: r.open, high: r.high, low: r.low, close: r.close,
      color: i === 1 ? c.bodyDown : c.bodyUp,
      borderColor: i === 1 ? c.borderDown : c.borderUp,
      wickColor: i === 1 ? c.wickDown : c.wickUp,
    })));

    const prev = fakeSeries();
    const t = tokens((s) => ({ ...s, candle: { ...s.candle, prevClose: true } }));
    setDataForType(prev.series, "candle", raw, t);
    const colors = (prev.calls.data as { color: string; borderColor: string }[]).map((d) => d.color);
    // Bar 0: close vs its own open (up); bar 1: 10 < 11 (down); bar 2: 9.8 < 10 (down, although close > open).
    expect(colors).toEqual([c.bodyUp, c.bodyDown, c.bodyDown]);
  });

  it("candles: changed wick / border colours reach the data; hidden parts are transparent", () => {
    const f = fakeSeries();
    const t = tokens((s) => ({
      ...s,
      candle: { ...s.candle, prevClose: false, borderUp: "#111111", wickUp: "#222222", borderDown: "#333333", wickDown: "#444444" },
    }));
    setDataForType(f.series, "candle", raw, t);
    const d = f.calls.data as { borderColor: string; wickColor: string }[];
    expect(d[0].borderColor).toBe("#111111");
    expect(d[0].wickColor).toBe("#222222");
    expect(d[1].borderColor).toBe("#333333");
    expect(d[1].wickColor).toBe("#444444");

    const off = tokens((s) => ({ ...s, candle: { ...s.candle, prevClose: false, body: false, border: false, wick: false } }));
    const g = fakeSeries();
    setDataForType(g.series, "candle", raw, off);
    for (const row of g.calls.data as { color: string; borderColor: string; wickColor: string }[]) {
      expect([row.color, row.borderColor, row.wickColor]).toEqual(["rgba(0,0,0,0)", "rgba(0,0,0,0)", "rgba(0,0,0,0)"]);
    }
  });

  it("candlestick types use the custom candle renderer (FerroChart's candlestick drops wick/border colours)", () => {
    const calls: string[] = [];
    const chart = {
      addSeries: () => { calls.push("builtin"); return {}; },
      addCustomSeries: () => { calls.push("custom"); return {}; },
    };
    for (const id of ["candle", "hollowCandle", "ha", "renko", "pb"] as ChartTypeId[]) {
      calls.length = 0;
      createSeriesForType(chart as never, id, tokens(), 0);
      expect(calls, id).toEqual(["custom"]);
    }
    calls.length = 0;
    createSeriesForType(chart as never, "range", tokens((s) => ({ ...s, range: { ...s.range, style: "Candles" } })), 0);
    expect(calls).toEqual(["custom"]);
    calls.length = 0;
    createSeriesForType(chart as never, "bar", tokens(), 0);
    expect(calls).toEqual(["builtin"]);
  });

  it("CandlePaneView paints body, border and wick in their own colours", () => {
    const ops: { op: string; style: string }[] = [];
    const ctx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1,
      beginPath() {}, moveTo() {}, lineTo() {},
      stroke() { ops.push({ op: "stroke", style: this.strokeStyle }); },
      strokeRect() { ops.push({ op: "stroke", style: this.strokeStyle }); },
      fillRect() { ops.push({ op: "fill", style: this.fillStyle }); },
    };
    const target = { useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context: ctx, mediaSize: { width: 100, height: 100 } }) };
    const view = new CandlePaneView();
    view.update({
      bars: [{ x: 20, time: 0, originalData: { time: 0, open: 10, high: 20, low: 5, close: 15, color: "#aa0000", borderColor: "#00bb00", wickColor: "#0000cc" } }],
      barSpacing: 10, visibleRange: { from: 0, to: 1 }, options: {}, time: 0,
    } as never);
    view.renderer().draw(target as never, (p) => p);
    expect(ops).toEqual([
      { op: "stroke", style: "#0000cc" },
      { op: "fill", style: "#aa0000" },
      { op: "stroke", style: "#00bb00" },
    ]);
  });

  it("hollow candles: colour from the previous close, hollow when close > open", () => {
    const f = fakeSeries();
    setDataForType(f.series, "hollowCandle", raw, tokens());
    const h = DEFAULT_SERIES_STYLES.hollowCandle;
    const d = f.calls.data as { color: string; borderColor: string }[];
    expect(d[0].color).toBe("rgba(0,0,0,0)"); // up bar: hollow
    expect(d[0].borderColor).toBe(h.borderUp);
    expect(d[1].color).toBe(h.bodyDown); // filled down bar
    expect(d[2].color).toBe("rgba(0,0,0,0)"); // close > open: hollow…
    expect(d[2].borderColor).toBe(h.borderDown); // …in the down colour (below the previous close)
  });

  it("line family: one value per bar from the price source", () => {
    const f = fakeSeries();
    setDataForType(f.series, "area", raw, tokens((s) => ({ ...s, area: { ...s.area, source: "hl2" } })));
    expect(f.calls.data).toEqual(raw.map((r) => ({ time: r.time, value: (r.high + r.low) / 2 })));
  });

  it("columns: colour by close vs open, last colour applied to the series", () => {
    const f = fakeSeries();
    setDataForType(f.series, "column", raw, tokens((s) => ({ ...s, column: { ...s.column, prevClose: false } })));
    const col = DEFAULT_SERIES_STYLES.column;
    expect((f.calls.data as { fill: string }[]).map((d) => d.fill)).toEqual([col.up, col.down, col.up]);
    expect(f.calls.options).toEqual([{ color: col.up }]);
  });

  it("Heikin Ashi series and its last value", () => {
    const f = fakeSeries();
    setDataForType(f.series, "ha", raw, tokens((s) => ({ ...s, ha: { ...s.ha, prevClose: false } })));
    expect((f.calls.data as { close: number }[])[0].close).toBe(10.5);
    expect(heikinAshiLast(raw)!.close).toBeCloseTo((9 + 10.5 + 8.5 + 9.8) / 4, 12);
    expect(heikinAshiLast([])).toBeNull();
  });

  it("line break bricks get the projection colours on the forming bar", () => {
    const f = fakeSeries();
    const rising = [bar(0, 10, 10, 10, 10), bar(1, 10, 11, 10, 11), bar(2, 11, 12, 11, 12)];
    setDataForType(f.series, "pb", rising, tokens(), { lastForming: true });
    const pb = DEFAULT_SERIES_STYLES.pb;
    expect((f.calls.data as { color: string }[]).map((d) => d.color)).toEqual([pb.up.fill, pb.projUp.fill]);
  });
});
