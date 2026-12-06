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

import { PineEngineHost, pineDatasetKey } from "../engine";

function runEnvelope(fullRunReason: string | null = null): string {
  return JSON.stringify({
    fullRunReason,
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

describe("pineDatasetKey", () => {
  it("is stable for equal bars and changes with the series", () => {
    const same = bars.map((bar) => ({ ...bar }));
    expect(pineDatasetKey(bars)).toBe(pineDatasetKey(same));

    const longer = [...bars, { time: 400, open: 3.5, high: 5, low: 3, close: 4.5 }];
    const changed = bars.map((bar, index) => (index === bars.length - 1 ? { ...bar, close: 9 } : bar));

    expect(pineDatasetKey(longer)).not.toBe(pineDatasetKey(bars));
    expect(pineDatasetKey(changed)).not.toBe(pineDatasetKey(bars));
    expect(pineDatasetKey([])).toBe("empty");
  });
});

describe("PineEngineHost datasets", () => {
  it("keys and uploads the series with the chart context", async () => {
    commands.pineRunDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    const host = new PineEngineHost();
    const chart = { timeframe: "5", tickerid: "NASDAQ:AAPL" };
    const key = pineDatasetKey(bars, chart);

    await host.run("sma", "src", bars, [], chart);

    expect(key).not.toBe(pineDatasetKey(bars));
    expect(commands.pineDatasetPut).toHaveBeenCalledWith(
      key,
      commandBars,
      expect.objectContaining({ timeframe: "5", tickerid: "NASDAQ:AAPL", ticker: "AAPL", prefix: "NASDAQ" }),
    );
    expect(commands.pineRunDatasetJson).toHaveBeenCalledWith("sma", "src", key, []);
  });

  it("uploads a series once and runs every dataset command over it", async () => {
    commands.pineRunDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    commands.pineUpdateDatasetJson.mockResolvedValue({
      status: "ok",
      data: runEnvelope("full run (incremental Pine sessions are not wired yet)"),
    });
    commands.pineBacktestDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    const host = new PineEngineHost();
    const key = pineDatasetKey(bars);

    await host.run("sma", "src", bars, []);
    await host.update("sma", "src", bars, []);
    await host.backtest("sma", "src", bars, []);

    expect(commands.pineDatasetPut).toHaveBeenCalledTimes(1);
    expect(commands.pineDatasetPut).toHaveBeenCalledWith(key, commandBars);
    expect(commands.pineRunDatasetJson).toHaveBeenCalledWith("sma", "src", key, []);
    expect(commands.pineUpdateDatasetJson).toHaveBeenCalledWith("sma", "src", key, []);
    expect(commands.pineBacktestDatasetJson).toHaveBeenCalledWith("sma", "src", key, []);
    expect(commands.pineRunJson).not.toHaveBeenCalled();
    expect(commands.pineUpdateJson).not.toHaveBeenCalled();
    expect(commands.pineBacktestJson).not.toHaveBeenCalled();
    expect(host.datasetKeys).toEqual([key]);
  });

  it("does not upload again while the key says the bars are unchanged", async () => {
    commands.pineRunDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    const host = new PineEngineHost();
    const same = bars.map((bar) => ({ ...bar }));

    await host.run("sma", "src", bars, []);
    await host.run("sma", "src", same, []);

    expect(commands.pineDatasetPut).toHaveBeenCalledTimes(1);
    expect(commands.pineRunDatasetJson).toHaveBeenCalledTimes(2);
  });

  it("uploads again when the key changes", async () => {
    commands.pineRunDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    const host = new PineEngineHost();
    const changed = bars.map((bar, index) => (index === bars.length - 1 ? { ...bar, close: 9 } : bar));

    await host.run("sma", "src", bars, []);
    await host.run("sma", "src", changed, []);

    expect(commands.pineDatasetPut).toHaveBeenCalledTimes(2);
    expect(commands.pineDatasetPut.mock.calls[0]?.[0]).toBe(pineDatasetKey(bars));
    expect(commands.pineDatasetPut.mock.calls[1]?.[0]).toBe(pineDatasetKey(changed));
    expect(host.datasetKeys).toHaveLength(2);
  });

  it("falls back to the raw command when the dataset binding is missing", async () => {
    const table = commands as unknown as Record<string, unknown>;
    const saved = {
      pineDatasetPut: table.pineDatasetPut,
      pineRunDatasetJson: table.pineRunDatasetJson,
    };
    table.pineDatasetPut = undefined;
    table.pineRunDatasetJson = undefined;
    commands.pineRunJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    try {
      const host = new PineEngineHost();
      await host.run("sma", "src", bars, []);

      expect(commands.pineRunJson).toHaveBeenCalledWith("sma", "src", commandBars, []);
      expect(host.datasetKeys).toEqual([]);
    } finally {
      table.pineDatasetPut = saved.pineDatasetPut;
      table.pineRunDatasetJson = saved.pineRunDatasetJson;
    }
  });

  it("falls back to the raw command when the upload fails", async () => {
    commands.pineDatasetPut.mockResolvedValue({ status: "error", error: "no engine" });
    commands.pineRunJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    const host = new PineEngineHost();

    await host.run("sma", "src", bars, []);

    expect(commands.pineRunJson).toHaveBeenCalledWith("sma", "src", commandBars, []);
    expect(commands.pineRunDatasetJson).not.toHaveBeenCalled();
    expect(host.datasetKeys).toEqual([]);
  });
});
