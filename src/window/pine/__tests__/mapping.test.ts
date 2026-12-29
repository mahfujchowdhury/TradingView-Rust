import { describe, expect, it } from "vitest";
import type { PineCompileWire, PineDisplayStyleWire, PineInputWire, PinePlotWire, PineRunEnvelopeWire } from "../pine-wire";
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

const plot = (title: string, kind: PineDisplayStyleWire["kind"] = "plot"): PinePlotWire => ({ title, style: style(kind) });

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

  it("unwraps serde-tagged input defaults and options", () => {
    const input = (id: number, kind: string, defval: unknown, constraints: Record<string, unknown> = {}) =>
      ({
        id,
        kind,
        widget: "standard",
        title: `Input ${id}`,
        tooltip: null,
        inline: null,
        group: null,
        confirm: false,
        display: "all",
        defval,
        constraints: { min: null, max: null, step: null, options: [], ...constraints },
        span: { source: 0, start: 0, end: 0 },
      }) as unknown as PineInputWire;
    const wire: PineCompileWire = {
      success: true,
      diagnostics: [],
      meta: {
        ...compiled.meta!,
        inputs: [
          input(0, "String", { String: "Top right" }, { options: [{ String: "Top right" }, { String: "Bottom right" }] }),
          input(1, "Int", { Int: 20 }, { min: { Int: 3 }, step: { Int: 1 } }),
          input(2, "Float", { Float: 1.5 }),
          input(3, "Bool", { Bool: true }),
          input(4, "Color", { Color: { r: 76, g: 175, b: 79, t: 50 } }),
          input(5, "Source", { Source: "Close" }),
          input(6, "Enum", { Enum: { name: "Mode", index: 1, member: "bands", title: "Bands" } }, {
            options: [
              { Enum: { name: "Mode", index: 0, member: "line", title: null } },
              { Enum: { name: "Mode", index: 1, member: "bands", title: "Bands" } },
            ],
          }),
        ],
      },
    };
    const meta = pineMetaToOakMeta(wire)!;
    expect(meta.inputConfig).toEqual([
      expect.objectContaining({ id: "0", defval: "Top right", options: ["Top right", "Bottom right"] }),
      expect.objectContaining({ id: "1", defval: 20, minval: 3, step: 1 }),
      expect.objectContaining({ id: "2", defval: 1.5 }),
      expect.objectContaining({ id: "3", defval: true }),
      expect.objectContaining({ id: "4", defval: "rgba(76, 175, 79, 0.5)" }),
      expect.objectContaining({ id: "5", defval: "close" }),
      expect.objectContaining({ id: "6", defval: "Bands", options: ["line", "Bands"] }),
    ]);
    expect(meta.defaultInputs).toMatchObject({ "0": "Top right", "1": 20, "3": true, "5": "close" });
  });

  it("maps plot shapes from plots and bar colors from visuals", () => {
    const line = plot("Kernel");
    line.style.colorPalette = [{ role: "color", resolvedColor: "#009988CC" }];
    const buy = plot("Buy", "plot_shape");
    buy.style.markerShape = "label_up";
    buy.style.markerLocation = "below_bar";
    buy.style.markerSize = "small";
    buy.style.colorPalette = [{ role: "color", source: { kind: "constant", r: 0, g: 153, b: 136, t: 20 } }];
    const barColor = plot("Bar color", "barcolor");
    barColor.style.colorPalette = [{ role: "color", source: { kind: "constant", r: 204, g: 51, b: 17, t: 50 } }];
    const wire: PineCompileWire = {
      success: true,
      diagnostics: [],
      meta: { ...compiled.meta!, plots: [line, buy], visuals: [barColor] },
    };
    const meta = pineMetaToOakMeta(wire)!;
    expect(meta.plotConfig).toEqual([expect.objectContaining({ id: "plot-0", title: "Kernel", color: "#009988CC" })]);
    expect(meta.shapeConfig).toEqual([
      expect.objectContaining({
        id: "plot-1",
        kind: "shape",
        title: "Buy",
        style: "labelup",
        location: "belowbar",
        color: "#009988CC",
        palette: ["#009988CC"],
      }),
    ]);
    expect(meta.barColorConfig).toEqual([
      expect.objectContaining({ id: "visual-0", kind: "barcolor", title: "Bar color", palette: ["#CC331180"] }),
    ]);
    expect(meta.outputs?.map((o) => [o.kind, o.id])).toEqual([
      ["plot", "plot-0"],
      ["shape", "plot-1"],
    ]);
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
        plots: [{ slot: 0, title: "SMA", style: style("plot"), values: [null, 1.5, 2.5] }],
      },
    };
    const mapped = pineRunToIndicatorResult(envelope, pineMetaToOakMeta(compiled), bars);
    expect(mapped.result.plots["plot-0"]).toEqual([
      { time: 200, value: 1.5 },
      { time: 300, value: 2.5 },
    ]);
  });

  it("maps fills, bar colors and shapes", () => {
    const shape = plot("Signal", "plot_char");
    shape.style.markerShape = "triangle_up";
    shape.style.markerLocation = "above_bar";
    const envelope: PineRunEnvelopeWire = {
      fullRunReason: null,
      result: {
        diagnostics: [],
        runtimeErrors: [],
        barsExecuted: 3,
        compile: null,
        plots: [
          { slot: 0, title: "A", style: style("plot"), values: [1, 2, 3] },
          { slot: 1, title: "B", style: style("plot"), values: [2, 1, 0] },
          { slot: 2, title: "Signal", style: shape.style, values: [0, 1, 0], colors: [{ role: "color", values: [null, "#00ff00", null], paletteIndices: [null, null, null] }] },
        ],
        fills: [{ slot: 0, plot1: 0, plot2: 1, title: "Band", style: style("plot"), colors: [{ role: "color", values: ["#112233", null, null], paletteIndices: [null, null, null] }] }],
        visuals: [{ slot: 0, title: "Bar color", style: style("barcolor"), colors: [{ role: "color", values: ["#ff0000", null, null], paletteIndices: [null, null, null] }] }],
      },
    };
    const mapped = pineRunToIndicatorResult(envelope, pineMetaToOakMeta(compiled), bars);
    expect(mapped.result.fills?.[0]).toMatchObject({ id: "fill-0", plot1: "plot-0", plot2: "plot-1" });
    expect(mapped.result.fills?.[0]?.colors).toEqual(["#112233", "transparent", "transparent"]);
    expect(mapped.result.barColors?.[0]).toEqual({ time: 100, color: "#ff0000", id: "visual-0" });
    expect(mapped.result.markers?.[0]).toMatchObject({ time: 200, position: "aboveBar", shape: "triangleUp", color: "#00ff00", id: "plot-2" });
  });

  it("maps plot shapes and bar colors from pine_wasm snake_case kinds", () => {
    const buy = plot("Buy", "plot_shape");
    buy.style.markerShape = "label_up";
    buy.style.markerLocation = "below_bar";
    buy.style.markerSize = "small";
    const envelope: PineRunEnvelopeWire = {
      fullRunReason: null,
      result: {
        diagnostics: [],
        runtimeErrors: [],
        barsExecuted: 3,
        compile: null,
        plots: [{ slot: 1, title: "Buy", style: buy.style, values: [null, 10.5, null], colors: [{ role: "color", values: ["#0099881A", "#009988E6", "#0099881A"], paletteIndices: [9, 1, 9] }] }],
        visuals: [{ slot: 0, title: "Bar color", style: style("barcolor"), colors: [{ role: "color", values: ["#ff00001A", "#ff0000E6", "#ff00001A"], paletteIndices: [9, 1, 9] }] }],
      },
    };
    const mapped = pineRunToIndicatorResult(envelope, pineMetaToOakMeta(compiled), bars);
    expect(mapped.result.markers?.[0]).toMatchObject({
      time: 200,
      position: "belowBar",
      shape: "labelUp",
      size: "small",
      color: "#009988E6",
      id: "plot-1",
    });
    expect(mapped.result.barColors?.[1]).toEqual({ time: 200, color: "#ff0000E6", id: "visual-0" });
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

  it("keeps table cell size, width, height, alignment, tooltip and formatting", () => {
    const envelope: PineRunEnvelopeWire = {
      fullRunReason: null,
      result: {
        diagnostics: [],
        runtimeErrors: [],
        barsExecuted: 2,
        compile: null,
        plots: [],
        drawings: {
          tables: [
            {
              kind: "table",
              id: 0,
              fields: { position: "position.top_right", columns: 2, rows: 1 },
              cells: [
                {
                  column: 0,
                  row: 0,
                  attrs: {
                    text: "M1 Buy: 92%",
                    bgcolor: null,
                    text_color: "#4CAF50",
                    text_size: "size.large",
                    width: 0,
                    height: 0,
                    text_halign: "text.align_left",
                    text_valign: "text.align_top",
                    tooltip: "buy",
                    text_font_family: "font.family_monospace",
                    text_formatting: "text.format_bold",
                  },
                },
                {
                  column: 1,
                  row: 0,
                  attrs: {
                    text: "",
                    bgcolor: "#FF5252",
                    text_color: "#363A45",
                    text_size: "size.normal",
                    width: 7,
                    height: 1,
                    text_halign: "text.align_center",
                    text_valign: "text.align_center",
                    tooltip: "",
                    text_font_family: "font.family_default",
                    text_formatting: "text.format_none",
                  },
                },
              ],
            },
          ],
        },
      },
    };
    const mapped = pineRunToIndicatorResult(envelope, pineMetaToOakMeta(compiled), [{ time: 100 }, { time: 200 }]);
    const cells = mapped.result.tables?.[0]?.cells ?? [];
    expect(cells[0]).toMatchObject({
      column: 0,
      row: 0,
      text: "M1 Buy: 92%",
      textColor: "#4CAF50",
      textSize: "large",
      textHAlign: "left",
      textVAlign: "top",
      tooltip: "buy",
      fontFamily: "monospace",
      textFormatting: 1,
    });
    expect(cells[0].bgColor).toBeUndefined();
    expect(cells[0].width).toBeUndefined();
    expect(cells[1]).toMatchObject({
      column: 1,
      row: 0,
      bgColor: "#FF5252",
      textSize: "normal",
      width: 7,
      height: 1,
      textHAlign: "center",
      textVAlign: "center",
      fontFamily: "default",
      textFormatting: 0,
    });
    expect(cells[1].tooltip).toBeUndefined();
  });

  it("groups plotcandle fields into one candle series", () => {
    const candle = (field: string, values: number[]) => ({
      slot: 0,
      title: `plotcandle.${field}`,
      style: style("plot_candle"),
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
