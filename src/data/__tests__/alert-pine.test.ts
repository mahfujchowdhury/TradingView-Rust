import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertRule, Operand } from "../alert-store";

const mocks = vi.hoisted(() => ({
  scripts: new Map<string, { id: string; name: string; source: string; language?: string; createdAt: number; updatedAt: number }>(),
  entries: {} as Record<string, unknown>,
  compile: vi.fn(),
  update: vi.fn(),
  backtest: vi.fn(),
  chartBars: vi.fn(),
}));

vi.mock("../script-store", async (orig) => {
  const actual = await orig<typeof import("../script-store")>();
  return { ...actual, loadScript: (id: string) => mocks.scripts.get(id) ?? null };
});
vi.mock("../../window/pine/engine", () => ({
  pineEngineHost: { compile: mocks.compile, update: mocks.update, backtest: mocks.backtest },
}));
vi.mock("../../window/chart/indicators/registry", () => ({ getIndicatorEntry: (id: string) => mocks.entries[id] }));
vi.mock("../../window/chart/indicators/strategy-entries", () => ({
  strategyKeyOf: (id: string) => id.replace(/^strategy:/, ""),
  isStrategyId: (id: string) => id.startsWith("strategy:"),
}));
vi.mock("../../window/chart/indicators/script-chart", () => ({ scriptChartContext: () => ({ timeframe: "5" }) }));
vi.mock("../chart-state-registry", async (orig) => {
  const actual = await orig<typeof import("../chart-state-registry")>();
  return { ...actual, chartBars: mocks.chartBars, chartLastPrice: () => 10 };
});

import { alertCallSeries, clearStudyCaches, indicatorOperandValue, studyAlertCallsNow, studyConditionNow } from "../alert-studies";
import { strategyReplayReport } from "../alert-strategies";

const BARS = [
  { time: 1_700_000_000, open: 10, high: 11, low: 9, close: 10.5, volume: 100 },
  { time: 1_700_000_300, open: 10.5, high: 12, low: 10, close: 11.5, volume: 120 },
];

const script = (id: string, language: string | undefined, source = "//@version=6\nindicator('P')\nalert('go')") => {
  mocks.scripts.set(id, { id, name: id, source, language, createdAt: 0, updatedAt: 0 });
};

const pineScript = (id: string, source?: string) => script(id, "pine", source);
const legacyScript = (id: string) => script(id, undefined);

const compiled = () => Promise.resolve({ success: true, meta: { title: "P", overlay: false }, diagnostics: [] });
const compileFailed = () => Promise.resolve({ success: false, meta: undefined, diagnostics: [{ message: "bad source" }] });

const runResult = (alerts: { bar: number; message: string; freq: string }[] = [], extra: Record<string, unknown> = {}) => ({
  result: { metadata: { title: "", overlay: false }, plots: {} },
  fullRunReason: null,
  runtimeErrors: [],
  diagnostics: [],
  logs: [],
  alerts,
  strategy: undefined,
  barsExecuted: BARS.length,
  ...extra,
});

/** Let the scheduled Pine run (compile, then the engine command) finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const opOf = (indicatorId: string, extra: Partial<Extract<Operand, { kind: "indicator" }>> = {}): Extract<Operand, { kind: "indicator" }> =>
  ({ kind: "indicator", indicatorId, ...extra }) as Extract<Operand, { kind: "indicator" }>;

const ruleOf = (left: Operand): AlertRule =>
  ({
    id: "r1",
    symbol: "NASDAQ:AAPL",
    resolution: "5",
    left,
    op: "alert_function",
    right: { kind: "value", value: 0 },
    frequency: "every_time",
    name: "",
    message: "",
    sound: "",
    popup: false,
    enabled: true,
    createdAt: 0,
    expiresAt: null,
  }) as unknown as AlertRule;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.scripts.clear();
  for (const key of Object.keys(mocks.entries)) delete mocks.entries[key];
  mocks.chartBars.mockReturnValue(BARS);
  clearStudyCaches();
});

describe("a Pine script's alert alerts", () => {
  it("compiles once and reads the run's alert() calls", async () => {
    pineScript("p1");
    mocks.entries["user:p1"] = { id: "user:p1", plotConfig: [], inputConfig: [] };
    mocks.compile.mockImplementation(compiled);
    mocks.update.mockResolvedValue(runResult([{ bar: 1, message: "go", freq: "once_per_bar" }]));
    const op = opOf("user:p1", { inputs: { 0: 20 } });

    expect(studyAlertCallsNow("NASDAQ:AAPL", op, "5", "RTH", 10)).toBeNull();
    await settle();

    const run = studyAlertCallsNow("NASDAQ:AAPL", op, "5", "RTH", 10);
    expect(run?.calls).toEqual([{ time: BARS[1].time, message: "go", freq: "once_per_bar" }]);
    expect(run?.newest).toBe(BARS[1].time);
    expect(run?.given).toBe(BARS);
    expect(mocks.compile).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith(
      "p1",
      expect.any(String),
      BARS,
      { 0: 20 },
      expect.objectContaining({ timeframe: "5" }),
    );

    // The same bars: the run is read again, not made again.
    expect(studyAlertCallsNow("NASDAQ:AAPL", op, "5", "RTH", 10)?.calls).toHaveLength(1);
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("recompiles when the script's source moves", async () => {
    pineScript("p2", "//@version=6\nindicator('A')");
    mocks.entries["user:p2"] = { id: "user:p2", plotConfig: [], inputConfig: [] };
    mocks.compile.mockImplementation(compiled);
    mocks.update.mockResolvedValue(runResult());

    studyAlertCallsNow("NASDAQ:AAPL", opOf("user:p2"), "5", "RTH", 10);
    await settle();
    expect(mocks.compile).toHaveBeenCalledTimes(1);

    pineScript("p2", "//@version=6\nindicator('B')");
    studyAlertCallsNow("NASDAQ:AAPL", opOf("user:p2"), "5", "RTH", 10);
    await settle();
    expect(mocks.compile).toHaveBeenCalledTimes(2);
  });

  it("a compile error reads nothing and does not run the script", async () => {
    pineScript("p3");
    mocks.entries["user:p3"] = { id: "user:p3", plotConfig: [], inputConfig: [] };
    mocks.compile.mockImplementation(compileFailed);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const op = opOf("user:p3");

    expect(studyAlertCallsNow("NASDAQ:AAPL", op, "5", "RTH", 10)).toBeNull();
    await settle();
    expect(studyAlertCallsNow("NASDAQ:AAPL", op, "5", "RTH", 10)).toBeNull();
    expect(mocks.compile).toHaveBeenCalledTimes(1);
    expect(mocks.update).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("maps a Pine output from the run's markers (a shape is true on its bar)", async () => {
    pineScript("p4");
    mocks.entries["user:p4"] = { id: "user:p4", plotConfig: [], outputs: [{ kind: "shape", id: "visual-0", title: "Signal" }] };
    mocks.compile.mockImplementation(compiled);
    mocks.update.mockResolvedValue(runResult([], { result: { metadata: { title: "", overlay: false }, plots: {}, markers: [{ time: BARS[1].time, id: "plot-0" }] } }));
    const op = opOf("user:p4", { output: "visual-0", inputs: {} });

    expect(indicatorOperandValue("NASDAQ:AAPL", op, "5", "RTH", 10)).toBeNull();
    await settle();
    expect(indicatorOperandValue("NASDAQ:AAPL", op, "5", "RTH", 10)).toBe(1);
  });

  it("has no alertcondition() declarations on the wire: a condition reads nothing", () => {
    pineScript("p5");
    mocks.entries["user:p5"] = { id: "user:p5", plotConfig: [], inputConfig: [] };
    const op = opOf("user:p5", { condition: { id: "long", title: "Long" } });

    expect(studyConditionNow("NASDAQ:AAPL", op, "5", "RTH", 10)).toBeNull();
    expect(mocks.compile).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("replays alert() calls from a fresh Pine run", async () => {
    pineScript("p6");
    mocks.compile.mockImplementation(compiled);
    mocks.update.mockResolvedValue(runResult([{ bar: 0, message: "a", freq: "all" }, { bar: 1, message: "b", freq: "once_per_bar_close" }]));
    const op = opOf("user:p6");

    await expect(alertCallSeries(op, BARS, ruleOf(op), "RTH")).resolves.toEqual([
      { time: BARS[0].time, message: "a", freq: "all" },
      { time: BARS[1].time, message: "b", freq: "once_per_bar_close" },
    ]);
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });
});

describe("a legacy JavaScript still follows the legacy JavaScript path", () => {
  it("calculates through the study adapter, not the Pine host", () => {
    legacyScript("l1");
    const calculate = vi.fn(() => ({ alertCalls: [{ time: BARS[1].time, message: "legacy", freq: "all" }] }));
    mocks.entries["user:l1"] = { id: "user:l1", plotConfig: [], inputConfig: [], defaultInputs: {}, calculate };

    const run = studyAlertCallsNow("NASDAQ:AAPL", opOf("user:l1"), "5", "RTH", 10);
    expect(run?.calls).toEqual([{ time: BARS[1].time, message: "legacy", freq: "all" }]);
    expect(calculate).toHaveBeenCalledTimes(1);
    expect(mocks.compile).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("a Pine strategy", () => {
  it("runs the backtest lane for the replay and reads its alert() calls", async () => {
    pineScript("s1", "//@version=6\nstrategy('S')\nalert('go')");
    mocks.compile.mockImplementation(compiled);
    mocks.backtest.mockResolvedValue(runResult([{ bar: 1, message: "go", freq: "all" }]));
    const op = opOf("strategy:user:s1");

    await expect(strategyReplayReport(op, BARS, ruleOf(op), "RTH")).resolves.toMatchObject({
      report: null,
      calls: [{ time: BARS[1].time, message: "go", freq: "all" }],
    });
    expect(mocks.backtest).toHaveBeenCalledTimes(1);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
