import { describe, expect, it } from "vitest";
import { pinAxisPlate, pinnedAxisPlates, stackedPlateTops, unpinAxisPlate } from "../axis-plates";

describe("axis plate stacking", () => {
  it("centres plates that do not meet", () => {
    expect(stackedPlateTops([{ y: 100, height: 18 }, { y: 200, height: 18 }])).toEqual([91, 191]);
  });

  it("pushes a plate below the one above it, 1px apart, keeping price order", () => {
    // Bid and ask a tick apart: the lower one slides under the higher one.
    const tops = stackedPlateTops([{ y: 100, height: 18 }, { y: 101, height: 18 }]);
    expect(tops[0]).toBe(91);
    expect(tops[1]).toBe(110);
  });

  it("goes around a pinned plate on the side its price is on", () => {
    const fixed = [{ top: 0, bottom: 36 }];
    // Below the pinned plate's top (its anchor row), above it: two asks.
    const tops = stackedPlateTops([{ y: 13, height: 18 }, { y: -5, height: 18 }], fixed);
    expect(tops[0]).toBe(37);
    expect(tops[1]).toBe(-19);
  });
});

describe("pinned axis plates", () => {
  it("reports only the pins of the pane and only while they are drawn", () => {
    const chart = {};
    const id = {};
    let shown = true;
    pinAxisPlate(chart, id, () => 1, () => (shown ? { top: 0, bottom: 18 } : null));
    expect(pinnedAxisPlates(chart, 0)).toEqual([]);
    expect(pinnedAxisPlates(chart, 1)).toEqual([{ top: 0, bottom: 18 }]);
    shown = false;
    expect(pinnedAxisPlates(chart, 1)).toEqual([]);
    unpinAxisPlate(chart, id);
    shown = true;
    expect(pinnedAxisPlates(chart, 1)).toEqual([]);
  });
});
