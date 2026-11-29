import { describe, expect, it } from "vitest";
import type { PineCompileWire, PineDisplayStyleWire, PinePlotWire, PineRunEnvelopeWire } from "../pine-wire";
import { pineMetaToOakMeta } from "../meta";
import { pineRunToIndicatorResult } from "../result";

function style(kind: PineDisplayStyleWire["kind"], plotStyle = "line"): PineDisplayStyleWire {
  return {
    kind,
    plotStyle,
    lineStyle: "solid",
    lineWidth: 1,
    display: "all",
    histogramBase: 0,
    offset: 0,
    showLast: null,
    forceOverlay: false,
    trackPrice: false,
    join: false,
    editable: true,
    markerShape: null,
    markerLocation: null,
    markerSize: null,
    character: null,
    text: null,
    minHeight: null,
    maxHeight: null,
  };
}

const plot = (title: string, kind: PineDisplayStyleWire["kind"] = "Plot"): PinePlotWire => ({ title, style: style(kind) });

const compiled: PineCompileWire = {
  success: true,
  diagnostics: [],
  meta: {
    metadata: {
      title: "SMA",
      overlay: true,
      max_bars_back: 100,
      indicator: { title: "SMA", shorttitle: "SMA", format: null, precision: 2, overlay: true },
    },
    inputs: [
      {
        id: 0,
        kind: "Int",
        widget: "standard",
        title: "Length",
        tooltip: null,
        inline: null,
        group: null,
        confirm: false,
        display: "all",
        defval: 20,
        constraints: { min: null, max: null, step: null, options: [] },
        span: { source: 0, start: 0, end: 0 },
      },
    ],
    plots: [plot("SMA")],
    visuals: [],
    fills: [],
  },
};

describe("pineMetaToOakMeta", () => {
  it("maps the title, inputs, plots and input defaults", () => {
    const meta = pineMetaToOakMeta(compiled)!;
    expect(meta.title).toBe("SMA");
    expect(meta.shortTitle).toBe("SMA");
    expect(meta.overlay).toBe(true);
    expect(meta.plotConfig?.[0]).toMatchObject({ id: "plot-0", title: "SMA" });
    expect(meta.inputConfig?.[0]).toMatchObject({ id: "0", type: "int", title: "Length", defval: 20 });
    expect(meta.defaultInputs).toEqual({ "0": 20 });
  });

  it("returns undefined when compilation failed", () => {
    expect(pineMetaToOakMeta({ success: false, diagnostics: [], meta: null })).toBeUndefined();
  });
});

describe("pineRunToIndicatorResult", () => {
  const bars = [{ time: 100 }, { time: 200 }, { time: 300 }];

  it("maps numeric plots and keeps na out", () => {
    const envelope: PineRunEnvelopeWire = {
      fullRunReason: null,
      result: {
        diagnostics: [],
        runtimeErrors: [],
        barsExecuted: 3,
        compile: null,
        plots: [{ slot: 0, title: "SMA", style: style("Plot"), values: [null, 1.5, 2.5] }],
      },
    };
    const mapped = pineRunToIndicatorResult(envelope, pineMetaToOakMeta(compiled), bars);
    expect(mapped.result.plots["plot-0"]).toEqual([
      { time: 200, value: 1.5 },
      { time: 300, value: 2.5 },
    ]);
  });

  it("maps fills, bar colors and shapes", () => {
    const shape = plot("Signal", "PlotChar");
    shape.style.markerShape = "triangle_up";
    shape.style.markerLocation = "AboveBar";
    const envelope: PineRunEnvelopeWire = {
      fullRunReason: null,
      result: {
        diagnostics: [],
        runtimeErrors: [],
        barsExecuted: 3,
        compile: null,
        plots: [
          { slot: 0, title: "A", style: style("Plot"), values: [1, 2, 3] },
          { slot: 1, title: "B", style: style("Plot"), values: [2, 1, 0] },
          { slot: 2, title: "Signal", style: shape.style, values: [0, 1, 0], colors: [{ role: "color", values: [null, "#00ff00", null], paletteIndices: [null, null, null] }] },
        ],
        fills: [{ slot: 0, plot1: 0, plot2: 1, title: "Band", style: style("Plot"), colors: [{ role: "color", values: ["#112233", null, null], paletteIndices: [null, null, null] }] }],
        visuals: [{ slot: 0, title: "Bar color", style: style("Barcolor"), colors: [{ role: "color", values: ["#ff0000", null, null], paletteIndices: [null, null, null] }] }],
      },
    };
    const mapped = pineRunToIndicatorResult(envelope, pineMetaToOakMeta(compiled), bars);
    expect(mapped.result.fills?.[0]).toMatchObject({ id: "fill-0", plot1: "plot-0", plot2: "plot-1" });
    expect(mapped.result.fills?.[0]?.colors).toEqual(["#112233", "transparent", "transparent"]);
    expect(mapped.result.barColors?.[0]).toEqual({ time: 100, color: "#ff0000", id: "visual-0" });
    expect(mapped.result.markers?.[0]).toMatchObject({ time: 200, position: "aboveBar", shape: "triangleUp", color: "#00ff00", id: "plot-2" });
  });

  it("maps line and label drawings", () => {
    const envelope: PineRunEnvelopeWire = {
      fullRunReason: null,
      result: {
        diagnostics: [],
        runtimeErrors: [],
        barsExecuted: 2,
        compile: null,
        plots: [],
        drawings: {
          lines: [
            { kind: "line", id: 0, fields: { x1: 0, y1: 10, x2: 1, y2: 20, color: "#00ff00", xloc: "xloc.bar_index" } },
          ],
          labels: [{ kind: "label", id: 1, fields: { x: 1, y: 20, text: "hi", color: "#ffffff" } }],
        },
      },
    };
    const mapped = pineRunToIndicatorResult(envelope, pineMetaToOakMeta(compiled), [{ time: 100 }, { time: 200 }]);
    expect(mapped.result.lines?.[0]).toMatchObject({ time1: 100, price1: 10, time2: 200, price2: 20, color: "#00ff00" });
    expect(mapped.result.labels?.[0]).toMatchObject({ time: 200, price: 20, text: "hi", color: "#ffffff" });
  });

  it("groups plotcandle fields into one candle series", () => {
    const candle = (field: string, values: number[]) => ({
      slot: 0,
      title: `plotcandle.${field}`,
      style: style("PlotCandle"),
      values,
    });
    const envelope: PineRunEnvelopeWire = {
      fullRunReason: null,
      result: {
        diagnostics: [],
        runtimeErrors: [],
        barsExecuted: 2,
        compile: null,
        plots: [
          candle("open", [10, 12]),
          candle("high", [11, 14]),
          candle("low", [9, 11]),
          candle("close", [10.5, 13]),
        ],
      },
    };
    const mapped = pineRunToIndicatorResult(envelope, pineMetaToOakMeta(compiled), [{ time: 100 }, { time: 200 }]);
    expect(mapped.result.plotCandles?.["candle-plotcandle"]).toEqual([
      { time: 100, open: 10, high: 11, low: 9, close: 10.5 },
      { time: 200, open: 12, high: 14, low: 11, close: 13 },
    ]);
  });
});
