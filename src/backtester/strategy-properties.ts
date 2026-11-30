import type { StrategyProperties as ScriptStrategyProperties } from "oakscriptjs/script";
import type { StrategyProperties } from "./types";

/** oakscriptjs strategy() properties to the broker properties (the shape the Strategy Tester and Pine overrides use). */
export function brokerProperties(p: ScriptStrategyProperties): StrategyProperties {
  return {
    initialCapital: p.initial_capital,
    currency: p.currency ?? "USD",
    defaultQtyType: p.default_qty_type,
    defaultQtyValue: p.default_qty_value,
    pyramiding: p.pyramiding,
    commissionType: p.commission_type,
    commissionValue: p.commission_value,
    slippage: p.slippage,
    processOrdersOnClose: p.process_orders_on_close,
    closeEntriesRule: p.close_entries_rule,
    marginLong: p.margin_long,
    marginShort: p.margin_short,
    fillLimitsTicks: p.backtest_fill_limits_assumption ?? 0,
    barMagnifier: p.use_bar_magnifier ?? false,
    calcOnOrderFills: p.calc_on_order_fills ?? false,
    calcOnEveryTick: p.calc_on_every_tick ?? false,
    calcOnEveryHistoryTick: p.calc_on_every_history_tick ?? false,
    fillOrdersOnStandardOhlc: p.fill_orders_on_standard_ohlc ?? false,
  };
}
