import { describe, expect, it } from "vitest";
import { pineContextKey, pineContextOf } from "../context";

describe("pineContextOf", () => {
  it("carries the chart timeframe, symbol and price grid to the VM", () => {
    const context = pineContextOf({
      timeframe: "5",
      tickerid: "NASDAQ:AAPL",
      timezone: "America/New_York",
      sessionType: "regular",
      session: { session: "0930-1600", corrections: "", holidays: "" },
      symbolType: "stock",
      currency: "USD",
      basecurrency: null,
      description: "Apple Inc.",
      mintick: 0.01,
      minmove: 1,
      pricescale: 100,
      pointvalue: 1,
      mincontract: 1,
    });

    expect(context).toMatchObject({
      timeframe: "5",
      tickerid: "NASDAQ:AAPL",
      ticker: "AAPL",
      prefix: "NASDAQ",
      timezone: "America/New_York",
      session: "regular",
      sessionHours: "0930-1600",
      symbolType: "stock",
      currency: "USD",
      mintick: 0.01,
      minmove: 1,
      pricescale: 100,
      pointvalue: 1,
      mincontract: 1,
    });
    expect(context).not.toHaveProperty("basecurrency");
  });

  it("is absent without a chart, and context identity changes with it", () => {
    expect(pineContextOf(undefined)).toBeUndefined();
    const daily = pineContextOf({ timeframe: "1D" });
    const five = pineContextOf({ timeframe: "5" });
    expect(pineContextKey(daily)).not.toBe(pineContextKey(five));
    expect(pineContextKey(daily)).toBe(pineContextKey({ timeframe: "1D" }));
  });
});
