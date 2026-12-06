/** Catalog strategies on PineWASM: the route by key and the Pine report path (src/window/pine/catalog-strategy.ts). */
import { describe, expect, it, vi } from "vitest";
import { PINE_SCRIPTS } from "../../../backtester/pine-scripts";
import { pineStrategySource } from "../../../backtester/pine-scripts/lookup";
import type { Bar } from "../../../backtester/types";
import type { BacktestOutput } from "../../../backtester/worker-types";
import type { ScriptCompiledMeta } from "../../pine-editor/engine-types";
import type { PineCompileResult, PineRunResult } from "../engine";
import type { PineStrategyOutcomeWire } from "../pine-wire";
import { catalogStrategyTarget, runCatalogStrategy, runPineCatalogStrategy, type PineCatalogHost } from "../catalog-strategy";

const DAY = 86_400;
const T0 = 1_704_067_200;
/** A key that is not a converted strategy (the catalog's legacy path). */
const UNMAPPED_KEY = "not-a-strategy";

const series: Bar[] = [100, 105, 110, 108, 120].map((close, i) => ({
  time: T0 + i * DAY,
  open: close,
  high: close,
  low: close,
  close,
  volume: 1_000,
}));

const outcome: PineStrategyOutcomeWire = {
  initialCapital: 10_000,
  trades: [
    {
      entryId: "L",
      entryBar: 0,
      entryPrice: 100,
      exitBar: 2,
      exitPrice: 110,
      qty: 10,
      pnl: 100,
      cumulativePnl: 100,
      entryNotional: 1_000,
      sign: 1,
      commission: 0,
      maxRunup: 120,
      maxDrawdown: 20,
      exitId: "Close L",
    },
  ],
  equity: [10_000, 10_000, 10_100, 10_100, 10_100],
  marginUsed: [0, 0, 0, 0, 0],
  closedTrades: 1,
  netProfit: 100,
  grossProfit: 100,
  grossLoss: 0,
  winTrades: 1,
  lossTrades: 0,
  eventrades: 0,
};

function runFixture(): PineRunResult {
  const t = (i: number) => series[i].time;
  return {
    result: {
      metadata: { title: "", shorttitle: "RSI str", overlay: true },
      plots: { "plot-0": [{ time: t(0), value: 1 }] },
    },
    fullRunReason: null,
    runtimeErrors: [],
    diagnostics: [],
    logs: [],
    alerts: [],
    strategy: outcome,
    barsExecuted: series.length,
    runMs: 12,
  };
}

const meta = {} as ScriptCompiledMeta;

function fakeHost(run: PineRunResult = runFixture()) {
  const compile = vi.fn(async (): Promise<PineCompileResult> => ({ success: true, meta, diagnostics: [] }));
  const backtest = vi.fn(async () => run);
  const host: PineCatalogHost = { compile, backtest };
  return { host, compile, backtest };
}

const request = {
  title: "RSI strategy",
  bars: series,
  inputs: { 0: 14, 1: 30, 2: 70 },
  properties: { initialCapital: 10_000 },
};

describe("catalogStrategyTarget", () => {
  it("resolves a converted key to its Pine source", () => {
    const source = PINE_SCRIPTS.find((script) => script.key === "rsi")?.source;
    expect(pineStrategySource("rsi")).toBe(source);
    expect(catalogStrategyTarget("rsi")).toEqual({ kind: "pine", key: "rsi", source });
  });

  it("keeps an unmapped key on the legacy path", () => {
    expect(pineStrategySource(UNMAPPED_KEY)).toBeUndefined();
    expect(catalogStrategyTarget(UNMAPPED_KEY)).toEqual({ kind: "legacy" });
  });
});

describe("runCatalogStrategy", () => {
  it("runs the converted key's Pine source and maps its report and trades", async () => {
    const { host, compile, backtest } = fakeHost();
    const target = catalogStrategyTarget("rsi");
    if (target.kind !== "pine") throw new Error("rsi is not a converted strategy");
    const legacy = vi.fn(async () => null);

    const out = await runCatalogStrategy(host, target, request, legacy);

    expect(legacy).not.toHaveBeenCalled();
    expect(compile).toHaveBeenCalledWith("rsi", target.source);
    expect(backtest).toHaveBeenCalledWith("rsi", target.source, series, request.inputs, request.properties);
    expect(out?.report.trades).toHaveLength(1);
    expect(out?.report.trades[0]).toMatchObject({ direction: "long", entryId: "L", qty: 10, profit: 100, open: false });
    expect(out?.report.properties.initialCapital).toBe(10_000);
    expect((out?.visuals as { plots?: Record<string, unknown[]> } | undefined)?.plots?.["plot-0"]).toHaveLength(1);
  });

  it("keeps an unmapped key on its legacy body without touching the Pine host", async () => {
    const { host, compile, backtest } = fakeHost();
    const legacyOut = { report: { trades: [] } } as unknown as BacktestOutput;
    const legacy = vi.fn(async () => legacyOut);
    const target = catalogStrategyTarget(UNMAPPED_KEY);

    const out = await runCatalogStrategy(host, target, request, legacy);

    expect(out).toBe(legacyOut);
    expect(legacy).toHaveBeenCalledTimes(1);
    expect(compile).not.toHaveBeenCalled();
    expect(backtest).not.toHaveBeenCalled();
  });
});

describe("runPineCatalogStrategy", () => {
  it("compiles a source once for the same host", async () => {
    const { host, compile, backtest } = fakeHost();
    const target = catalogStrategyTarget("rsi");
    if (target.kind !== "pine") throw new Error("rsi is not a converted strategy");

    await runPineCatalogStrategy(host, target, request);
    await runPineCatalogStrategy(host, target, request);

    expect(compile).toHaveBeenCalledTimes(1);
    expect(backtest).toHaveBeenCalledTimes(2);
  });

  it("stops the run when the Pine source does not compile", async () => {
    const compile = vi.fn(async (): Promise<PineCompileResult> => ({
      success: false,
      meta: undefined,
      diagnostics: [{ severity: "error", code: null, message: "unknown function", labels: [], notes: [] }],
    }));
    const backtest = vi.fn(async () => runFixture());
    const host: PineCatalogHost = { compile, backtest };
    const target = catalogStrategyTarget("rsi");
    if (target.kind !== "pine") throw new Error("rsi is not a converted strategy");

    await expect(runPineCatalogStrategy(host, target, request)).rejects.toThrow("unknown function");
    expect(backtest).not.toHaveBeenCalled();
  });
});
