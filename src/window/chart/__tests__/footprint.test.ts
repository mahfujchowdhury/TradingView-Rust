import { describe, expect, it } from "vitest";
import type { Time } from "lightweight-charts";
import { buildFootprints, DEFAULT_FOOTPRINT_INPUTS, footprintRowSize, type FootprintCache, type IntrabarData } from "../footprint";

const raw = [
  { time: 1000 as Time, open: 10, high: 11, low: 9, close: 10.5 },
  { time: 1060 as Time, open: 10.5, high: 11, low: 10, close: 10.8 },
];

describe("footprintRowSize", () => {
  it("keeps a manual row that is reasonable for the bars' range", () => {
    const bars = Array.from({ length: 30 }, (_, i) => ({ time: i as Time, open: 10, high: 10.5, low: 9.5, close: 10 }));
    // ATR 1: manual 10 ticks of 0.01 is 0.1, finer than Auto 0.2 but at the 0.1 floor.
    expect(footprintRowSize(bars, { ...DEFAULT_FOOTPRINT_INPUTS, rowSize: "Manual", ticksPerRow: 10 }, 0.01)).toBeCloseTo(0.1);
  });

  it("clamps a manual row too fine for the bars' range to half the Auto row size", () => {
    const bars = Array.from({ length: 30 }, (_, i) => ({ time: i as Time, open: 48000, high: 49500, low: 47000, close: 48500 }));
    // ATR 2500: 10 ticks of 0.01 = 0.1 would be 25,000 rows per bar; clamp to 0.1 * ATR = 250.
    expect(footprintRowSize(bars, { ...DEFAULT_FOOTPRINT_INPUTS, rowSize: "Manual", ticksPerRow: 10 }, 0.01)).toBeCloseTo(250);
  });
});

describe("footprint volume unit", () => {
  const bar = { time: 1000 as Time, open: 10, high: 11, low: 10, close: 11 };
  const data: IntrabarData = {
    ticks: true,
    incomplete: false,
    layers: [{ interval: "1T", units: [{ time: 1001, open: 10.5, high: 10.5, low: 10.5, close: 10.5, volume: 2 }] }],
  };
  const build = (volumeUnit: "Base Asset" | "USD/USDT") =>
    buildFootprints([bar], data, { ...DEFAULT_FOOTPRINT_INPUTS, volumeUnit }, 1, 60, null).items[0].fp!;

  it("keeps the feed's volume in Base Asset", () => {
    const fp = build("Base Asset");
    expect(fp.levels[0].buy).toBe(2);
    expect(fp.buy).toBe(2);
  });

  it("values each row at its price in USD/USDT", () => {
    // The tick sits in the row [10, 11) whose middle is 10.5: 2 BTC = 21 USD.
    const fp = build("USD/USDT");
    expect(fp.levels[0].buy).toBeCloseTo(21);
    expect(fp.buy).toBeCloseTo(21);
    expect(fp.maxDelta).toBeCloseTo(21);
  });
});

describe("buildFootprints live updates", () => {
  it("rebuilds the forming bar when its last intrabar unit changes and keeps the earlier bar cached", () => {
    // The live sub-bar path mutates the units in place; the next build must see it (not reuse the cached bar).
    const data: IntrabarData = {
      ticks: false,
      incomplete: false,
      layers: [{ interval: "1", units: [
        { time: 1000, open: 10, high: 11, low: 9, close: 10.5, volume: 100 },
        { time: 1060, open: 10.5, high: 11, low: 10, close: 10.8, volume: 80 },
      ] }],
    };
    const cache: FootprintCache = new Map();
    const first = buildFootprints(raw, data, DEFAULT_FOOTPRINT_INPUTS, 1, 60, null, cache);
    expect(first.items[0].fp?.buy).toBeGreaterThan(0);
    expect(first.items[1].fp).toBeDefined();
    const firstVolume = first.items[1].fp!.buy + first.items[1].fp!.sell;

    // A repeated snapshot with no change keeps the same footprint objects.
    const same = buildFootprints(raw, data, DEFAULT_FOOTPRINT_INPUTS, 1, 60, null, cache);
    expect(same.items[0].fp).toBe(first.items[0].fp);
    expect(same.items[1].fp).toBe(first.items[1].fp);

    // The forming unit gets more volume and a higher high: that bar is rebuilt, the earlier one is not.
    Object.assign(data.layers[0].units[1], { high: 11.5, close: 11.2, volume: 180 });
    const next = buildFootprints(raw, data, DEFAULT_FOOTPRINT_INPUTS, 1, 60, null, cache);
    expect(next.items[0].fp).toBe(first.items[0].fp);
    expect(next.items[1].fp).not.toBe(first.items[1].fp);
    expect(next.items[1].fp!.buy + next.items[1].fp!.sell).toBeGreaterThan(firstVolume);
  });
});
