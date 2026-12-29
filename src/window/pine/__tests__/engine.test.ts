import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PineDisplayStyleWire } from "../pine-wire";

const commands = vi.hoisted(() => ({
  pineCompileJson: vi.fn(),
  pineRunJson: vi.fn(),
  pineUpdateJson: vi.fn(),
  pineBacktestJson: vi.fn(),
  pineCancel: vi.fn(),
  pineDiagnostics: vi.fn(),
}));

vi.mock("../../../bindings", () => ({ commands }));

import { PineEngineHost, pineInputOverrides } from "../engine";

function style(kind: PineDisplayStyleWire["kind"]): PineDisplayStyleWire {
  return {
    kind,
    plotStyle: "line",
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

const input = (id: number, kind: string, defval: unknown) => ({
  id,
  kind,
  widget: "standard",
  title: String(id),
  tooltip: null,
  inline: null,
  group: null,
  confirm: false,
  display: "all",
  defval,
  constraints: { min: null, max: null, step: null, options: [] },
  span: { source: 0, start: 0, end: 0 },
});

function compiledJson(): string {
  return JSON.stringify({
    success: true,
    diagnostics: [],
    meta: {
      metadata: {
        title: "SMA",
        overlay: true,
        max_bars_back: 100,
        indicator: { title: "SMA", shorttitle: "SMA", format: null, precision: 2, overlay: true },
      },
      inputs: [input(0, "Int", 20), input(1, "Bool", false), input(2, "String", "x"), input(3, "Float", 1.5), input(4, "Color", "#2962FF")],
      plots: [{ title: "SMA", style: style("plot") }],
      visuals: [],
      fills: [],
    },
  });
}

function runEnvelope(over: { fullRunReason?: string | null; plots?: unknown[]; barsExecuted?: number; runMs?: number } = {}): string {
  return JSON.stringify({
    fullRunReason: over.fullRunReason ?? null,
    result: {
      diagnostics: [],
      runtimeErrors: [],
      barsExecuted: over.barsExecuted ?? 3,
      compile: null,
      runMs: over.runMs,
      plots: over.plots ?? [],
    },
  });
}

const bars = [
  { time: 100, open: 1, high: 2, low: 0.5, close: 1.5 },
  { time: 200, open: 1.5, high: 3, low: 1, close: 2.5 },
  { time: 300, open: 2.5, high: 4, low: 2, close: 3.5 },
];
const commandBars = bars.map((bar) => ({ ...bar, volume: 0 }));

beforeEach(() => {
  for (const fn of Object.values(commands)) fn.mockReset();
});

describe("PineEngineHost", () => {
  it("maps a compile to ScriptCompiledMeta and keeps the ids from meta", async () => {
    commands.pineCompileJson.mockResolvedValue({ status: "ok", data: compiledJson() });
    const host = new PineEngineHost();

    const outcome = await host.compile("sma", "plot(ta.sma(close, 20))");

    expect(commands.pineCompileJson).toHaveBeenCalledWith("sma", "plot(ta.sma(close, 20))");
    expect(outcome.success).toBe(true);
    expect(outcome.meta?.title).toBe("SMA");
    expect(outcome.meta?.overlay).toBe(true);
    expect(outcome.meta?.plotConfig?.[0]).toMatchObject({ id: "plot-0", title: "SMA" });
    expect(outcome.meta?.inputConfig?.[0]).toMatchObject({ id: "0", type: "int", defval: 20 });
    expect(outcome.meta?.defaultInputs).toEqual({ "0": 20, "1": false, "2": "x", "3": 1.5, "4": "#2962FF" });
    expect(outcome.diagnostics).toEqual([]);
  });

  it("maps a run with the last compile's meta and converts settings values", async () => {
    commands.pineCompileJson.mockResolvedValue({ status: "ok", data: compiledJson() });
    commands.pineRunJson.mockResolvedValue({
      status: "ok",
      data: runEnvelope({
        runMs: 12,
        plots: [{ slot: 0, title: "SMA", style: style("plot"), values: [null, 1.5, 2.5] }],
      }),
    });
    const host = new PineEngineHost();
    await host.compile("sma", "plot(ta.sma(close, 20))");

    const outcome = await host.run("sma", "plot(ta.sma(close, 20))", bars, { "0": 30 });

    expect(commands.pineRunJson).toHaveBeenCalledWith("sma", "plot(ta.sma(close, 20))", commandBars, [{ id: 0, kind: "int", value: "30" }]);
    expect(outcome.result.metadata).toMatchObject({ title: "SMA", overlay: true });
    expect(outcome.result.plots["plot-0"]).toEqual([
      { time: 200, value: 1.5 },
      { time: 300, value: 2.5 },
    ]);
    expect(outcome.barsExecuted).toBe(3);
    expect(outcome.runMs).toBe(12);
  });

  it("keeps the full-run reason of an update", async () => {
    const reason = "full run (incremental Pine sessions are not wired yet)";
    commands.pineUpdateJson.mockResolvedValue({
      status: "ok",
      data: runEnvelope({ fullRunReason: reason, barsExecuted: 2 }),
    });
    const host = new PineEngineHost();

    const outcome = await host.update("sma", "src", bars, []);

    expect(commands.pineUpdateJson).toHaveBeenCalledWith("sma", "src", commandBars, []);
    expect(commands.pineRunJson).not.toHaveBeenCalled();
    expect(outcome.fullRunReason).toBe(reason);
    expect(outcome.barsExecuted).toBe(2);
  });

  it("converts supported input values and skips the rest", () => {
    const config = [
      { id: "0", type: "int" },
      { id: "1", type: "bool" },
      { id: "2", type: "string" },
      { id: "3", type: "color" },
      { id: "4", type: "float" },
      { id: "5", type: "source" },
      { id: "6", type: "enum" },
      { id: "7", type: "time" },
    ];

    expect(pineInputOverrides({ "0": 20, "1": false, "2": "hi", "3": "#fff", "4": 1.5, "5": "close", "6": "x", "7": 123 }, config)).toEqual([
      { id: 0, kind: "int", value: "20" },
      { id: 1, kind: "bool", value: "false" },
      { id: 2, kind: "string", value: "hi" },
      { id: 4, kind: "float", value: "1.5" },
    ]);
    expect(pineInputOverrides({ "0": 20 }, undefined)).toEqual([]);
  });

  it("parses diagnostics, including a JSON error reply", async () => {
    const host = new PineEngineHost();
    const typed = { severity: "error", code: "E1", message: "bad", line: 2, column: 3, endLine: null, endColumn: null, notes: ["n"] };
    commands.pineDiagnostics.mockResolvedValueOnce({ status: "ok", data: [typed] });

    expect(await host.diagnostics("src")).toEqual([typed]);
    expect(commands.pineDiagnostics).toHaveBeenCalledWith("src");

    commands.pineDiagnostics.mockResolvedValueOnce({
      status: "error",
      error: JSON.stringify([{ ...typed, message: "boom", line: 4, column: null }]),
    });
    expect(await host.diagnostics("src")).toEqual([{ ...typed, message: "boom", line: 4, column: null }]);
  });

  it("turns a command failure and a malformed reply into diagnostics", async () => {
    commands.pineCompileJson
      .mockResolvedValueOnce({ status: "error", error: "engine unavailable" })
      .mockResolvedValueOnce({ status: "ok", data: compiledJson() });
    const host = new PineEngineHost();

    const failed = await host.compile("sma", "src");
    expect(failed.success).toBe(false);
    expect(failed.meta).toBeUndefined();
    expect(failed.diagnostics).toEqual([{ severity: "error", code: null, message: "engine unavailable", labels: [], notes: [] }]);

    await host.compile("sma", "src");
    commands.pineRunJson.mockResolvedValue({ status: "ok", data: "not json" });

    const run = await host.run("sma", "src", bars, []);
    expect(run.barsExecuted).toBe(0);
    expect(run.result.plots).toEqual({});
    expect(run.diagnostics[0]?.message).toBe("not json");
  });
});



