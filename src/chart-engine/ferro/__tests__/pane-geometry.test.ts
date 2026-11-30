import { describe, expect, it } from "vitest";
import { priceAxisArea, priceOfY, priceSamples, timeAxisArea, yOfPrice } from "../pane-geometry";

describe("axis areas", () => {
  it("puts the price axis right of the plot, else left", () => {
    const rect = { x: 0, y: 20, width: 400, height: 300 };
    expect(priceAxisArea(rect, 460)).toEqual({ x: 400, y: 20, width: 60, height: 300, side: "right" });
    expect(priceAxisArea({ ...rect, x: 50, width: 410 }, 460)?.side).toBe("left");
    expect(priceAxisArea({ ...rect, width: 460 }, 460)).toBeNull();
  });

  it("puts the time axis under the plot", () => {
    expect(timeAxisArea({ x: 0, y: 20, width: 400, height: 300 }, 340)).toEqual({ x: 0, y: 320, width: 400, height: 20 });
    expect(timeAxisArea({ x: 0, y: 20, width: 400, height: 320 }, 340)).toBeNull();
  });
});

describe("price samples", () => {
  const rect = { x: 0, y: 0, width: 100, height: 200 };
  const linear = priceSamples((y) => 200 - y, rect);

  it("round-trips a linear scale", () => {
    expect(yOfPrice(linear, 150)).toBeCloseTo(50, 6);
    expect(priceOfY(linear, 50)).toBeCloseTo(150, 6);
  });

  it("follows a logarithmic scale between samples", () => {
    const log = priceSamples((y) => Math.exp(5 - (y / 200) * 2), rect);
    const y = yOfPrice(log, 100);
    expect(y).toBeCloseTo((5 - Math.log(100)) / 2 * 200, 0);
    // The inverse uses the segment that contains y, not the one below it.
    expect(priceOfY(log, y!)).toBeCloseTo(100, 1);
  });

  it("has no mapping without two samples", () => {
    expect(yOfPrice([], 1)).toBeNull();
    expect(yOfPrice([{ price: 1, y: 2 }], 1)).toBeNull();
  });
});
