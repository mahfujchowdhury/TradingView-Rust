/** The bundled Pine v6 strategy sources: metadata and source shape (the engine is tested in Rust). */
import { describe, expect, it } from "vitest";
import { PINE_SCRIPTS } from "../pine-scripts";

const KEYS = [
  "bar-up-dn",
  "ma2-cross",
  "rsi",
  "bollinger-bands",
  "supertrend",
  "channel-breakout",
  "consecutive-up-down",
  "inside-bar",
  "keltner-channels",
  "macd",
  "momentum",
  "ma-cross",
  "outside-bar",
  "price-channel",
  "volty-expan-close",
  "rsi-mean-reversion",
  "chartart-bb-rsi",
  "ema-ma-crossover",
  "t-ras-pro",
  "rsi-volume-macd-ema",
  "stochastic-slow",
  "parabolic-sar",
  "pivot-extension",
  "pivot-reversal",
  "hma-crossover-atr",
  "four-wma-tp-sl",
  "ema-cross-rsi-adx",
  "ewo-rsi",
  "ut-bot-v2",
  "btc-intraday-spot",
  "greedy",
  "rb-adx-breakout",
  "bb-mean-reversion",
  "crossing-ma-adx",
  "tomukas-scale-in",
  "triple-ema-trend",
  "fibonacci-cloud",
  "bitcoin-superflip",
  "supertrend-strategy",
  "mean-reversion-vf",
  "bollinger-bands-directed",
  "technical-ratings",
  "bullish-engulfing",
  "gaussian-channel",
  "trend-state",
  "omega-pivot",
  "pivot-points",
  "kwan-nrp",
  "futures-hours-rsi",
  "aurora-kama",
];

describe("PINE_SCRIPTS", () => {
  it("lists each pilot strategy once", () => {
    const keys = PINE_SCRIPTS.map((script) => script.key);
    expect(keys).toEqual(KEYS);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("gives every script a title and a source", () => {
    for (const script of PINE_SCRIPTS) {
      expect(script.title.trim()).not.toBe("");
      expect(script.source.trim()).not.toBe("");
    }
  });

  for (const script of PINE_SCRIPTS) {
    it(`${script.key} is a Pine v6 strategy`, () => {
      expect(script.source.startsWith("//@version=6")).toBe(true);
      expect(script.source).toMatch(/(^|\n)strategy\s*\(/);
    });
  }
});
