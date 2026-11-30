/** Strategy Tester property overrides on the PineWASM host. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const commands = vi.hoisted(() => ({
  pineRunJson: vi.fn(),
  pineUpdateJson: vi.fn(),
  pineBacktestJson: vi.fn(),
  pineDatasetPut: vi.fn(),
  pineRunDatasetJson: vi.fn(),
  pineUpdateDatasetJson: vi.fn(),
  pineBacktestDatasetJson: vi.fn(),
}));

vi.mock("../../../bindings", () => ({ commands }));

import { PineEngineHost, pineDatasetKey, pineStrategyOverrides } from "../engine";

function runEnvelope(): string {
  return JSON.stringify({
    fullRunReason: null,
    result: {
      diagnostics: [],
      runtimeErrors: [],
      barsExecuted: 3,
      compile: null,
      plots: [],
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
  commands.pineDatasetPut.mockResolvedValue({ status: "ok", data: true });
});

describe("pineStrategyOverrides", () => {
  it("maps the app property names and omits absent or unsupported values", () => {
    expect(
      pineStrategyOverrides({
        initialCapital: 20_000,
        defaultQtyType: "cash",
        defaultQtyValue: 100,
        commissionType: "cash_per_order",
        commissionValue: 3,
        slippage: 2,
        pyramiding: 4,
        fillLimitsTicks: 1,
        processOrdersOnClose: true,
        closeEntriesRule: "ANY",
        calcOnEveryTick: true,
        calcOnOrderFills: true,
        calcOnEveryHistoryTick: true,
        currency: "EUR",
        marginLong: 25,
        marginShort: 50,
        barMagnifier: true,
        fillOrdersOnStandardOhlc: true,
      }),
    ).toEqual({
      initialCapital: 20_000,
      defaultQtyType: "cash",
      defaultQtyValue: 100,
      commissionType: "cash_per_order",
      commissionValue: 3,
      slippage: 2,
      pyramiding: 4,
      backtestFillLimitsAssumption: 1,
      processOrdersOnClose: true,
      closeEntriesRule: "ANY",
      calcOnEveryTick: true,
      calcOnOrderFills: true,
      calcOnEveryHistoryTick: true,
      currency: "EUR",
      marginLong: 25,
      marginShort: 50,
      useBarMagnifier: true,
      fillOrdersOnStandardOhlc: true,
    });

    expect(pineStrategyOverrides(undefined)).toBeUndefined();
    expect(pineStrategyOverrides({})).toBeUndefined();
    expect(pineStrategyOverrides({ slippage: 1.5, pyramiding: -1 })).toBeUndefined();
  });
});

describe("PineEngineHost strategy overrides", () => {
  it("sends mapped properties with a backtest and not with an indicator run", async () => {
    commands.pineBacktestDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    commands.pineRunDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    const host = new PineEngineHost();
    const key = pineDatasetKey(bars);

    await host.backtest("s", "src", bars, [], { initialCapital: 20_000, fillLimitsTicks: 2, barMagnifier: true });
    expect(commands.pineBacktestDatasetJson).toHaveBeenCalledWith("s", "src", key, [], {
      initialCapital: 20_000,
      backtestFillLimitsAssumption: 2,
      useBarMagnifier: true,
    });

    await host.run("s", "src", bars, []);
    expect(commands.pineRunDatasetJson).toHaveBeenCalledWith("s", "src", key, []);
  });

  it("sends the overrides on the raw fallback too", async () => {
    const table = commands as unknown as Record<string, unknown>;
    const savedPut = table.pineDatasetPut;
    const savedDataset = table.pineBacktestDatasetJson;
    table.pineDatasetPut = undefined;
    table.pineBacktestDatasetJson = undefined;
    commands.pineBacktestJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    try {
      const host = new PineEngineHost();
      await host.backtest("s", "src", bars, [], { commissionType: "percent", commissionValue: 1 });
      expect(commands.pineBacktestJson).toHaveBeenCalledWith("s", "src", commandBars, [], {
        commissionType: "percent",
        commissionValue: 1,
      });
    } finally {
      table.pineDatasetPut = savedPut;
      table.pineBacktestDatasetJson = savedDataset;
    }
  });
});
