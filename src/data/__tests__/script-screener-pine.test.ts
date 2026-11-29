import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IndicatorRegistryEntry } from "lightweight-charts-indicators";

const mocks = vi.hoisted(() => ({
  loadScript: vi.fn(),
  scriptLanguage: vi.fn(),
  compileOak: vi.fn(),
  runOak: vi.fn(),
  pineCompile: vi.fn(),
  pineRun: vi.fn(),
  getDailyHistory: vi.fn(),
  screenerScan: vi.fn(),
  symbolSessions: vi.fn(),
  scriptChartContext: vi.fn(),
  scriptBars: vi.fn(),
  serverNow: vi.fn(),
}));

vi.mock("../oakscript-store", () => ({
  loadScript: mocks.loadScript,
  scriptLanguage: mocks.scriptLanguage,
}));
vi.mock("../../window/pine/engine", () => ({
  pineEngineHost: { compile: mocks.pineCompile, run: mocks.pineRun },
}));
vi.mock("../../window/oakscript/engine", () => ({
  getOakEngine: () => ({ compile: mocks.compileOak, run: mocks.runOak }),
  OakEngineError: class OakEngineError extends Error {
    detail: { missing?: { symbol: string; timeframe: string }[] } = {};
  },
}));
vi.mock("../../window/chart/indicators/user-scripts", () => ({
  USER_INDICATOR_PREFIX: "user:",
  isUserIndicatorId: (id: string) => id.startsWith("user:"),
}));
vi.mock("../../window/chart/indicators/other-symbols", () => ({
  OtherSymbolBars: class {
    bars(): null {
      return null;
    }
    symbolInfo(): undefined {
      return undefined;
    }
    dispose(): void {}
  },
}));
vi.mock("../../window/chart/indicators/script-chart", () => ({ scriptChartContext: mocks.scriptChartContext }));
vi.mock("../../window/chart/chart-aggregate", () => ({ aggregateCandles: vi.fn(), periodStart: vi.fn(() => 0) }));
vi.mock("../../backtester/oakscript", () => ({ scriptBars: mocks.scriptBars }));
vi.mock("../../bindings", () => ({ commands: { getDailyHistory: mocks.getDailyHistory } }));
vi.mock("../datafeed", () => ({ getBars: vi.fn(), isAdjusted: () => true }));
vi.mock("../local-series", () => ({ isLocalSymbol: () => false, localDailyBars: vi.fn() }));
vi.mock("../session", () => ({ symbolSessions: mocks.symbolSessions }));
vi.mock("../screener-api", () => ({ screenerScan: mocks.screenerScan }));
vi.mock("../server-clock", () => ({ serverNow: mocks.serverNow }));
vi.mock("../symbol-name", () => ({ seedSymbol: vi.fn() }));
vi.mock("../../window/chart/profiles/tpo", () => ({ isTpoEntry: () => false }));
vi.mock("oakscriptjs/script", () => ({ MissingSymbolDataError: class MissingSymbolDataError extends Error {} }));

import { runScriptScan, type ScanEvents, type ScanSpec } from "../script-screener";

const DAY = 86400;
const T0 = 1_767_330_000;

const script = (id: string, source: string, language: "javascript" | "pine") => ({ id, name: id, source, language, createdAt: 0, updatedAt: 0 });

const dailyBars = () => [
  { time: T0, open: 9, high: 11, low: 8, close: 10, volume: 100 },
  { time: T0 + DAY, open: 10, high: 12, low: 9, close: 11, volume: 110 },
  { time: T0 + 2 * DAY, open: 11, high: 13, low: 10, close: 12, volume: 120 },
];

const entry = (id: string, plotConfig = [{ id: "plot-0", title: "Close" }]) =>
  ({
    id,
    plotConfig,
    outputs: [{ kind: "plot", id: plotConfig[0].id, title: plotConfig[0].title }],
    calculate: vi.fn(),
  }) as unknown as IndicatorRegistryEntry;

const pineMeta = {
  title: "Close",
  overlay: false,
  plotConfig: [{ id: "plot-0", title: "Close" }],
  outputs: [{ kind: "plot", id: "plot-0", title: "Close" }],
  defaultInputs: {},
};

function collect() {
  const rows: { symbol: string; cells: Record<string, { value: number | null; prev?: number | null }>; error?: string }[] = [];
  const marks: [string, string][] = [];
  const ev: ScanEvents = {
    onRow: (row) => rows.push(row),
    onMark: (key, title) => marks.push([key, title]),
    wanted: () => true,
  };
  return { rows, marks, ev };
}

const spec = (e: IndicatorRegistryEntry, symbols: string[]): ScanSpec => ({ entry: e, inputs: {}, interval: "1D", symbols });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadScript.mockReturnValue(null);
  mocks.scriptLanguage.mockReturnValue("javascript");
  mocks.getDailyHistory.mockResolvedValue({ status: "ok", data: { bars: dailyBars() } });
  mocks.symbolSessions.mockResolvedValue({ regular: { timeZone: "UTC", dayBounds: () => ({ start: 0, end: 0 }) } });
  mocks.screenerScan.mockResolvedValue({ rows: [] });
  mocks.scriptChartContext.mockReturnValue({ timeframe: "1D" });
  mocks.scriptBars.mockImplementation((bars) => bars);
  mocks.serverNow.mockReturnValue((T0 + 10 * DAY) * 1000);
});

describe("runScriptScan with a Pine script", () => {
  it("compiles once and runs every symbol on the same compile", async () => {
    mocks.loadScript.mockReturnValue(script("pine-1", "pine source", "pine"));
    mocks.scriptLanguage.mockReturnValue("pine");
    mocks.pineCompile.mockResolvedValue({ success: true, meta: pineMeta, diagnostics: [] });
    mocks.pineRun.mockImplementation(async (_id, _source, bars) => ({
      result: {
        metadata: { title: "Close", overlay: false },
        plots: { "plot-0": (bars as { time: number }[]).map((bar, i) => ({ time: bar.time, value: 10 + i })) },
        markers: [{ time: (bars as { time: number }[])[bars.length - 1].time, id: "plot-0", shape: "circle", text: "Buy" }],
      },
      diagnostics: [],
      runtimeErrors: [],
      barsExecuted: bars.length,
    }));
    const { rows, marks, ev } = collect();

    await runScriptScan(spec(entry("user:pine-1"), ["NASDAQ:AAA", "NASDAQ:BBB"]), ev);

    expect(mocks.pineCompile).toHaveBeenCalledTimes(1);
    expect(mocks.pineCompile).toHaveBeenCalledWith("pine-1", "pine source");
    expect(mocks.pineRun).toHaveBeenCalledTimes(2);
    expect(mocks.pineRun.mock.calls[0].slice(0, 2)).toEqual(["pine-1", "pine source"]);
    expect(mocks.compileOak).not.toHaveBeenCalled();
    expect(rows).toHaveLength(2);
    expect(rows[0].symbol).toBe("NASDAQ:AAA");
    expect(rows[0].cells["out:plot-0"]).toEqual({ value: 12, prev: 11 });
    expect(rows[0].cells["price:close"]).toEqual({ value: 12, prev: 11 });
    expect(rows[0].cells["mark:plot-0"]).toEqual({ value: 0 });
    expect(marks).toContainEqual(["mark:plot-0", "Buy"]);
  });

  it("turns a compile failure into the row error without running a symbol", async () => {
    mocks.loadScript.mockReturnValue(script("pine-bad", "bad source", "pine"));
    mocks.scriptLanguage.mockReturnValue("pine");
    mocks.pineCompile.mockResolvedValue({
      success: false,
      meta: undefined,
      diagnostics: [{ severity: "error", message: "line 1: syntax error", labels: [], notes: [], code: null }],
    });
    const { rows, ev } = collect();

    await runScriptScan(spec(entry("user:pine-bad"), ["NASDAQ:AAA"]), ev);

    expect(mocks.pineCompile).toHaveBeenCalledTimes(1);
    expect(mocks.pineRun).not.toHaveBeenCalled();
    expect(rows).toEqual([{ symbol: "NASDAQ:AAA", cells: {}, error: "line 1: syntax error" }]);
  });

  it("keeps the OakScript path for a legacy script", async () => {
    mocks.loadScript.mockReturnValue(script("legacy-1", "legacy source", "javascript"));
    mocks.scriptLanguage.mockReturnValue("javascript");
    mocks.compileOak.mockResolvedValue(undefined);
    mocks.runOak.mockResolvedValue({
      plots: { "plot-0": [{ time: T0 + DAY, value: 1 }, { time: T0 + 2 * DAY, value: 2 }] },
    });
    const { rows, ev } = collect();

    await runScriptScan(spec(entry("user:legacy-1"), ["NASDAQ:AAA", "NASDAQ:BBB"]), ev);

    expect(mocks.compileOak).toHaveBeenCalledTimes(1);
    expect(mocks.compileOak).toHaveBeenCalledWith("legacy-1", "legacy source");
    expect(mocks.runOak).toHaveBeenCalledTimes(2);
    expect(mocks.pineCompile).not.toHaveBeenCalled();
    expect(mocks.pineRun).not.toHaveBeenCalled();
    expect(rows.map((r) => r.cells["out:plot-0"])).toEqual([
      { value: 2, prev: 1 },
      { value: 2, prev: 1 },
    ]);
  });
});


