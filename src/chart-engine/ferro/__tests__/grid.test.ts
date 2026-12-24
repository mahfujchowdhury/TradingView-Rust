import { describe, expect, it } from "vitest";
import { gridDash, linearTicks, logTicks, niceStep, priceTicks } from "../grid";

describe("gridDash", () => {
  it("maps lightweight-charts LineStyle numbers to plugin dashes", () => {
    expect(gridDash(0)).toBe("solid");
    expect(gridDash(1)).toBe("dotted");
    expect(gridDash(2)).toBe("dashed");
    expect(gridDash(3)).toBe("dashed");
    expect(gridDash(4)).toBe("dotted");
    expect(gridDash(undefined)).toBe("solid");
  });
});

describe("price ticks (FerroChart price_scale::ticks)", () => {
  it("nice steps", () => {
    expect(niceStep(0.7)).toBe(1);
    expect(niceStep(2.2)).toBe(2.5);
    expect(niceStep(31)).toBe(50);
    expect(niceStep(0.012)).toBeCloseTo(0.02, 12);
  });

  it("linear ticks", () => {
    expect(linearTicks(0, 100, 500, 100)).toEqual([0, 20, 40, 60, 80, 100]);
  });

  it("log ticks", () => {
    const ticks = logTicks(1, 1000, 600, 30);
    expect(ticks).toContain(1);
    expect(ticks).toContain(10);
    expect(ticks).toContain(1000);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
  });

  it("keeps ticks spaced and handles degenerate ranges", () => {
    expect(priceTicks(10, 10, 400, 30, false)).toEqual([]);
    expect(linearTicks(0, 1, 0, 30)).toEqual([]);
    // A non-positive range on a log scale falls back to linear steps.
    expect(priceTicks(-5, 10, 400, 30, true).length).toBeGreaterThan(0);
    // A short pane still gets a tick instead of an empty axis.
    expect(linearTicks(100, 101, 24, 40).length).toBeGreaterThan(0);
  });
});
