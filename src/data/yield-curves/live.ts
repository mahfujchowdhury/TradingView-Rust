/*
 * Live yield curves: the current curve of each country from the TradingView
 * bridge (TVC:<country><tenor> symbols; the bridge interpolates a missing
 * tenor). Only today's curve exists there, so the comparison's past dates stay
 * the demo's.
 */
import { bridgeGet, TV_BRIDGE } from "../tv-bridge";

/** Today's curves keyed by ISO country code, 13 yields in TENORS order; null without a bridge. */
export async function liveCurves(codes: readonly string[]): Promise<Record<string, number[]> | null> {
  if (!TV_BRIDGE || !codes.length) return null;
  try {
    return await bridgeGet<Record<string, number[]>>(`/curves?codes=${codes.join(",")}`);
  } catch (e) {
    console.warn("[yield-curves] TradingView bridge", e);
    return null;
  }
}
