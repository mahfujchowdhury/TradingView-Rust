/*
 * The live calendar: economic releases, earnings, dividends and IPOs from the
 * TradingView bridge. The bridge reads the releases from TradingView's
 * economic-calendar service (not the scanner) and the other tabs from the
 * scanner; the demo is the fallback when the bridge is not running.
 */
import { bridgeGet, TV_BRIDGE } from "../tv-bridge";
import { MOCK_CALENDAR_SOURCE } from "./mock";
import type { CalendarBundle, CalendarSource } from "./types";

export const LIVE_CALENDAR_SOURCE: CalendarSource = {
  id: "tradingview",
  async fetch(from, to) {
    const mock = await MOCK_CALENDAR_SOURCE.fetch(from, to);
    if (!TV_BRIDGE) return mock;
    try {
      const live = await bridgeGet<CalendarBundle>(`/calendar?from=${from}&to=${to}`);
      return {
        economic: live.economic ?? mock.economic,
        earnings: live.earnings ?? [],
        dividends: live.dividends ?? [],
        ipo: live.ipo ?? [],
      };
    } catch (e) {
      console.warn("[calendar] TradingView bridge", e);
      return mock;
    }
  },
};
