/*
 * The price path a live chart bar adds since the last one paper trading saw.
 * A live chart repeats the forming bar many times a second: only the new
 * extremes on the same bar count, so an order is not checked against prices
 * that came before it was placed.
 */
import type { Bar } from "../../backtester/types";

export type LiveFeed = { time: number; close: number; high: number; low: number; at: number };

/** The next feed state and the update to give the account (null: nothing moved). */
export function liveFeedUpdate(prev: LiveFeed | undefined, bar: Bar, at: number): { feed: LiveFeed; delta: Bar | null } {
  if (!prev || bar.time > prev.time) {
    return { feed: { time: bar.time, close: bar.close, high: bar.high, low: bar.low, at }, delta: bar };
  }
  // An older bar (a late page) is already in the account's path.
  if (bar.time < prev.time) return { feed: prev, delta: null };
  const high = bar.high > prev.high ? Math.max(prev.close, bar.high) : prev.close;
  const low = bar.low < prev.low ? Math.min(prev.close, bar.low) : prev.close;
  const feed = { time: bar.time, close: bar.close, high: Math.max(prev.high, bar.high), low: Math.min(prev.low, bar.low), at };
  if (high === prev.close && low === prev.close && bar.close === prev.close) return { feed, delta: null };
  return { feed, delta: { time: bar.time, open: prev.close, high: Math.max(high, prev.close, bar.close), low: Math.min(low, prev.close, bar.close), close: bar.close } };
}