import { beforeEach, describe, expect, it, vi } from "vitest";

const commands = vi.hoisted(() => ({
  pineRunJson: vi.fn(),
  pineUpdateJson: vi.fn(),
  pineBacktestJson: vi.fn(),
  pineDatasetPut: vi.fn(),
  pineRunDatasetJson: vi.fn(),
  pineUpdateDatasetJson: vi.fn(),
  pineBacktestDatasetJson: vi.fn(),
  pineSessionOpen: vi.fn(),
  pineSessionAdvance: vi.fn(),
  pineSessionClose: vi.fn(),
}));

vi.mock("../../../bindings", () => ({ commands }));

import { PineEngineHost, pineDatasetKey, pineSessionKey } from "../engine";

function runEnvelope(over: { fullRunReason?: string | null; barsExecuted?: number } = {}): string {
  return JSON.stringify({
    fullRunReason: over.fullRunReason ?? null,
    result: {
      diagnostics: [],
      runtimeErrors: [],
      barsExecuted: over.barsExecuted ?? 3,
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
const nextBar = { time: 400, open: 3.5, high: 5, low: 3, close: 4.5 };
const longer = [...bars, nextBar];
const commandBars = (series: typeof bars) => series.map((bar) => ({ ...bar, volume: 0 }));

function sessionIdOf(call: number): unknown {
  return commands.pineSessionOpen.mock.calls[call]?.[3];
}

beforeEach(() => {
  for (const fn of Object.values(commands)) fn.mockReset();
  commands.pineDatasetPut.mockResolvedValue({ status: "ok", data: true });
  commands.pineSessionOpen.mockResolvedValue({ status: "ok", data: runEnvelope({ barsExecuted: 3 }) });
  commands.pineSessionAdvance.mockResolvedValue({ status: "ok", data: runEnvelope({ barsExecuted: 4 }) });
  commands.pineSessionClose.mockResolvedValue({ status: "ok", data: true });
});

describe("PineEngineHost sessions", () => {
  it("opens once and advances with only the appended bar", async () => {
    const host = new PineEngineHost();

    await host.update("sma", "src", bars, []);
    expect(commands.pineSessionOpen).toHaveBeenCalledTimes(1);
    expect(commands.pineSessionOpen).toHaveBeenCalledWith(
      pineDatasetKey(bars),
      "sma",
      "src",
      expect.any(String),
      [],
    );
    expect(commands.pineDatasetPut).toHaveBeenCalledWith(pineDatasetKey(bars), commandBars(bars));

    await host.update("sma", "src", longer, []);

    expect(commands.pineSessionOpen).toHaveBeenCalledTimes(1);
    expect(commands.pineSessionAdvance).toHaveBeenCalledTimes(1);
    expect(commands.pineSessionAdvance).toHaveBeenCalledWith(sessionIdOf(0), commandBars([nextBar]));
    expect(commands.pineUpdateDatasetJson).not.toHaveBeenCalled();
    expect(commands.pineDatasetPut).toHaveBeenCalledTimes(1);
  });

  it("sends an empty tail when the bars did not grow", async () => {
    const host = new PineEngineHost();

    await host.update("sma", "src", bars, []);
    await host.update("sma", "src", bars.map((bar) => ({ ...bar })), []);

    expect(commands.pineSessionOpen).toHaveBeenCalledTimes(1);
    expect(commands.pineSessionAdvance).toHaveBeenCalledWith(sessionIdOf(0), []);
  });

  it("resets the session when the source changes", async () => {
    const host = new PineEngineHost();

    await host.update("sma", "one", bars, []);
    await host.update("sma", "two", bars, []);

    expect(commands.pineSessionOpen).toHaveBeenCalledTimes(2);
    expect(commands.pineSessionClose).toHaveBeenCalledWith(sessionIdOf(0));
    expect(commands.pineSessionAdvance).not.toHaveBeenCalled();
    expect(commands.pineSessionOpen.mock.calls[1]?.[2]).toBe("two");
    expect(host.sessionKeys).toHaveLength(1);
  });

  it("resets the session when the dataset changes", async () => {
    const host = new PineEngineHost();
    const changed = bars.map((bar, index) => (index === bars.length - 1 ? { ...bar, close: 9 } : bar));

    await host.update("sma", "src", bars, []);
    await host.update("sma", "src", changed, []);

    expect(commands.pineSessionClose).toHaveBeenCalledWith(sessionIdOf(0));
    expect(commands.pineSessionOpen).toHaveBeenCalledTimes(2);
    expect(commands.pineSessionAdvance).not.toHaveBeenCalled();
    expect(commands.pineSessionOpen.mock.calls[1]?.[0]).toBe(pineDatasetKey(changed));
  });

  it("falls back to the full-run update when the session commands are absent", async () => {
    const table = commands as unknown as Record<string, unknown>;
    const saved = {
      open: table.pineSessionOpen,
      advance: table.pineSessionAdvance,
    };
    table.pineSessionOpen = undefined;
    table.pineSessionAdvance = undefined;
    commands.pineUpdateDatasetJson.mockResolvedValue({
      status: "ok",
      data: runEnvelope({ fullRunReason: "full run (the update did not use an incremental Pine session)" }),
    });
    try {
      const host = new PineEngineHost();
      await host.update("sma", "src", bars, []);

      expect(commands.pineUpdateDatasetJson).toHaveBeenCalledWith("sma", "src", pineDatasetKey(bars), []);
      expect(host.sessionKeys).toEqual([]);
    } finally {
      table.pineSessionOpen = saved.open;
      table.pineSessionAdvance = saved.advance;
    }
  });

  it("falls back to the full-run update when opening the session fails", async () => {
    commands.pineSessionOpen.mockResolvedValue({ status: "error", error: "no engine" });
    commands.pineUpdateDatasetJson.mockResolvedValue({
      status: "ok",
      data: runEnvelope({ fullRunReason: "full run (the update did not use an incremental Pine session)" }),
    });
    const host = new PineEngineHost();

    await host.update("sma", "src", bars, []);

    expect(commands.pineSessionOpen).toHaveBeenCalledTimes(1);
    expect(commands.pineSessionAdvance).not.toHaveBeenCalled();
    expect(commands.pineUpdateDatasetJson).toHaveBeenCalledTimes(1);
    expect(host.sessionKeys).toEqual([]);
  });

  it("closes every session on reset and opens a fresh one afterwards", async () => {
    const host = new PineEngineHost();

    await host.update("sma", "src", bars, []);
    const first = sessionIdOf(0);
    await host.resetSessions();

    expect(commands.pineSessionClose).toHaveBeenCalledWith(first);
    expect(host.sessionKeys).toEqual([]);

    await host.update("sma", "src", bars, []);
    expect(commands.pineSessionOpen).toHaveBeenCalledTimes(2);
    expect(sessionIdOf(1)).not.toBe(first);
  });

  it("keeps run and backtest on the full-run path", async () => {
    commands.pineRunDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    commands.pineBacktestDatasetJson.mockResolvedValue({ status: "ok", data: runEnvelope() });
    const host = new PineEngineHost();

    await host.run("sma", "src", bars, []);
    await host.backtest("sma", "src", bars, []);

    expect(commands.pineSessionOpen).not.toHaveBeenCalled();
    expect(commands.pineRunDatasetJson).toHaveBeenCalledTimes(1);
    expect(commands.pineBacktestDatasetJson).toHaveBeenCalledTimes(1);
  });
});

describe("pineSessionKey", () => {
  it("stays stable as bars append and changes with the script, source or inputs", () => {
    expect(pineSessionKey("sma", "src", [], bars)).toBe(pineSessionKey("sma", "src", [], longer));
    expect(pineSessionKey("sma", "src", [], bars)).not.toBe(pineSessionKey("sma", "other", [], bars));
    expect(pineSessionKey("sma", "src", [], bars)).not.toBe(
      pineSessionKey("sma", "src", [{ id: 0, kind: "int", value: "2" }], bars),
    );
    expect(pineSessionKey("sma", "src", [], bars)).not.toBe(pineSessionKey("ema", "src", [], bars));
  });
});
