import { describe, expect, it } from "vitest";
import { liveFeedUpdate } from "../paper-feed";

describe("the paper trading live feed", () => {
  it("takes a chart's first bar whole", () => {
    const bar = { time: 60, open: 10, high: 12, low: 9, close: 11 };
    expect(liveFeedUpdate(undefined, bar, 1)).toEqual({ feed: { time: 60, close: 11, high: 12, low: 9, at: 1 }, delta: bar });
  });

  it("checks only the move since the last update on the forming bar", () => {
    const prev = { time: 60, close: 11, high: 12, low: 9, at: 0 };
    const next = liveFeedUpdate(prev, { time: 60, open: 10, high: 13, low: 9, close: 12 }, 1);
    // The low of 9 was seen before: it must not fill an order placed at 11.
    expect(next.delta).toEqual({ time: 60, open: 11, high: 13, low: 11, close: 12 });
  });

  it("skips a repeat of the forming bar", () => {
    const prev = { time: 60, close: 11, high: 12, low: 9, at: 0 };
    expect(liveFeedUpdate(prev, { time: 60, open: 10, high: 12, low: 9, close: 11 }, 1).delta).toBeNull();
  });

  it("ignores an older bar", () => {
    const prev = { time: 60, close: 11, high: 12, low: 9, at: 0 };
    expect(liveFeedUpdate(prev, { time: 30, open: 5, high: 30, low: 1, close: 5 }, 1)).toEqual({ feed: prev, delta: null });
  });

  it("takes a later bar whole", () => {
    const prev = { time: 60, close: 11, high: 12, low: 9, at: 0 };
    const bar = { time: 120, open: 11, high: 15, low: 10, close: 14 };
    expect(liveFeedUpdate(prev, bar, 1).delta).toBe(bar);
  });
});