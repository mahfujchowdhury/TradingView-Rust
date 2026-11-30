import { beforeEach, describe, expect, it, vi } from "vitest";

// The script's language and the engine that answers when the test lets it (one pending run at a time).
const state = vi.hoisted(() => ({
  language: "pine" as "javascript" | "pine",
  scriptId: "S1",
  oakCalls: 0,
  pending: [] as ((v: unknown) => void)[],
}));

vi.mock("../../../../data/oakscript-store", () => ({
  loadScript: () => ({ id: state.scriptId, name: "Test", source: "", language: state.language, meta: null }),
  saveCompiledMeta: () => undefined,
  scriptLanguage: (script: { language?: string }) => (script.language === "pine" ? "pine" : "javascript"),
}));
vi.mock("../../../pine/engine", () => ({
  pineEngineHost: {
    compile: async () => ({ success: true, meta: { title: "Test", overlay: true, plotConfig: [] }, diagnostics: [] }),
    update: (_id: string, _source: string, bars: { time: number }[]) =>
      new Promise((resolve) => state.pending.push(() => resolve({ result: { plots: { p: bars.map((b) => ({ time: b.time, value: 1 })) } }, fullRunReason: null }))),
  },
}));
vi.mock("../../../oakscript/engine", () => ({
  OakEngineError: class extends Error {},
  getOakEngine: () => {
    state.oakCalls++;
    return {
      generation: 1,
      compile: async () => ({ title: "Test", overlay: true, plotConfig: [] }),
      update: () => {
        throw new Error("the OakScript engine must not run a stored script");
      },
    };
  },
}));
vi.mock("../../../../data/app-events", () => ({ emitAppEvent: () => undefined }));

import { getUserIndicatorEntry, LEGACY_JAVASCRIPT_READ_ONLY, userScriptErrors } from "../user-scripts";

const bars = (from: number, n: number, step: number) => Array.from({ length: n }, (_, i) => ({ time: from + i * step, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  state.pending.shift()?.(undefined);
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const calcOf = (id: string) =>
  getUserIndicatorEntry(id)!.calculate as unknown as (b: unknown, i: unknown, ctx: unknown) => { plots?: Record<string, unknown[]>; pending?: boolean };

beforeEach(() => {
  state.language = "pine";
  state.scriptId = "S1";
  state.oakCalls = 0;
  state.pending.length = 0;
});

describe("user script results and their series (#308)", () => {
  it("runs a Pine script and keeps the result before on the same series only", async () => {
    const calc = calcOf("user:S1");
    const intraday = { chartId: "c", studyId: "s", tickerid: "LOCAL:EUR", timeframe: "5", sessionType: "regular" };
    const five = bars(1_790_812_800, 10, 300);

    expect(calc(five, {}, intraday).pending).toBe(true);
    await settle();
    expect(calc(five, {}, intraday).plots?.p).toHaveLength(10);

    // More bars on the same series: the result before stays while the run calculates.
    expect(calc(bars(1_790_812_800, 11, 300), {}, intraday).plots?.p).toHaveLength(10);
    await settle();

    // Another series: not the bars that result was calculated on.
    const daily = { ...intraday, tickerid: "AMEX:SPY", timeframe: "1D" };
    expect(calc(bars(1_063_166_400, 5, 86_400), {}, daily).pending).toBe(true);
    expect(state.oakCalls).toBe(0);
  });

  it("blocks a legacy JavaScript script with the read-only error and never starts the OakScript engine", () => {
    state.language = "javascript";
    state.scriptId = "S2";
    const calc = calcOf("user:S2");
    const ctx = { chartId: "c", studyId: "s", tickerid: "LOCAL:EUR", timeframe: "5", sessionType: "regular" };
    const five = bars(1_790_812_800, 10, 300);

    expect(() => calc(five, {}, ctx)).toThrow(LEGACY_JAVASCRIPT_READ_ONLY);
    // The blocked run is cached: the next render reports it again instead of loading or showing stale plots.
    expect(() => calc(five, {}, ctx)).toThrow(LEGACY_JAVASCRIPT_READ_ONLY);
    expect(userScriptErrors("S2")).toEqual([LEGACY_JAVASCRIPT_READ_ONLY]);
    expect(state.oakCalls).toBe(0);
  });
});
