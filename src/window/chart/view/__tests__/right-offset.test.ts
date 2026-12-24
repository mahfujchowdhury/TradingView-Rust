import { describe, expect, it } from "vitest";
import type { IChartApi } from "lightweight-charts";
import { rightOffsetFromLastBar } from "../helpers";

const chartWith = (rangeTo: number, scrollPosition: number) =>
  ({ timeScale: () => ({ getVisibleLogicalRange: () => ({ from: rangeTo - 252, to: rangeTo }), scrollPosition: () => scrollPosition }) }) as unknown as IChartApi;

describe("rightOffsetFromLastBar", () => {
  it("measures the right margin from the main series' last bar, not the library's data end", () => {
    // 1000 future bars after the main last bar (index 3416) make scrollPosition() -998.5.
    expect(rightOffsetFromLastBar(chartWith(3417, -998.5), 3416)).toBeCloseTo(1, 6);
  });

  it("is 0 without a last bar or a visible range", () => {
    expect(rightOffsetFromLastBar(chartWith(10, 0), null)).toBe(0);
  });
});
