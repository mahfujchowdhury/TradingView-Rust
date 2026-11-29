/**
 * PineWASM strategy outcome -> the app's `BacktestReport`.
 *
 * PineWASM owns the broker for Pine `strategy()` scripts. Its `StrategyOutcome`
 * (PineWASM v26.1.0, `StrategyTrade`/`StrategyOutcome` in pinewasm.d.ts) is a
 * closed-trade ledger plus summary metrics and per-bar equity / margin lanes.
 * The app's report needs more fields than PineWASM publishes, so this adapter
 * maps what exists and leaves explicit zero / empty values for the rest. The
 * gaps are listed in `PINE_REPORT_LIMITATIONS` and returned as `limitations`.
 *
 * The wire type is kept local so the backtester does not import the window.
 * The app's `PineStrategyOutcomeWire` is structurally compatible: it has
 * `initialCapital`, `trades`, `equity`, `marginUsed` and the same summary
 * names; its `trades` are typed `unknown[]` there and are read here as
 * `PineStrategyTrade`.
 */
import { computePerformance } from "./report";
import { newEquityExtremes } from "./broker/equity-extremes";
import {
  DEFAULT_PROPERTIES,
  type BacktestReport,
  type Bar,
  type SidePerformance,
  type StrategyProperties,
  type SymbolInfo,
  type Trade,
} from "./types";

/** One closed trade of PineWASM's `StrategyOutcome.trades`. */
export interface PineStrategyTrade {
  index?: number;
  entryId: string;
  entryBar: number;
  entryPrice: number;
  exitBar: number;
  exitPrice: number;
  qty: number;
  comment?: string;
  pnl: number;
  cumulativePnl?: number;
  entryNotional?: number;
  /** +1 long, -1 short. */
  sign: number;
  commission: number;
  maxRunup: number;
  maxDrawdown: number;
  exitId?: string;
  /** Exit order name for a `strategy.close` / `strategy.close_all` order without its own id. */
  exitOrderName?: string;
  entryComment?: string;
}

/** The PineWASM outcome fields this adapter reads. */
export interface PineStrategyOutcomeInput {
  initialCapital: number;
  /** `PineStrategyTrade` items; typed `unknown[]` at the app's wire boundary. */
  trades: readonly unknown[];
  /** Plain arrays or the typed arrays of PineWASM's numeric projection. */
  equity: ArrayLike<number>;
  marginUsed: ArrayLike<number>;
  closedTrades?: number;
  netProfit?: number;
  grossProfit?: number;
  /** Positive gross loss, as the app's report stores it. */
  grossLoss?: number;
  winTrades?: number;
  lossTrades?: number;
  /** PineWASM's spelling. */
  evenTrades?: number;
  /** The app wire's older spelling of `evenTrades`. */
  eventrades?: number;
  avgTrade?: number;
  maximumMarginUsed?: number;
  marginCalls?: number;
  accountCurrency?: string;
  symbolCurrency?: string;
  position?: { size: number; avgPrice: number };
  maxContractsHeld?: number;
  maxContractsHeldLong?: number;
  maxContractsHeldShort?: number;
  maxDrawdown?: number;
  /** Percentage points, as PineWASM reports it (25 = 25 %). */
  maxDrawdownPercent?: number;
  maxRunup?: number;
  openProfit?: number;
  openEntryCommission?: number;
  firstRetainedTradeIndex?: number;
  currencyConversionComplete?: boolean;
}

/** A PineWASM outcome whose trades are already typed. */
export type PineStrategyOutcome = Omit<PineStrategyOutcomeInput, "trades"> & {
  trades: readonly PineStrategyTrade[];
};

export interface PineReportOptions {
  /** Strategy properties the Pine outcome does not carry. */
  properties?: Partial<StrategyProperties>;
  /** Fallback when the outcome has no `accountCurrency`. */
  currency?: string;
  /** Point value for percentages when a trade has no `entryNotional`. */
  pointValue?: number;
  symbol?: Partial<SymbolInfo>;
  elapsedMs?: number;
}

export interface PineReportResult extends BacktestReport {
  limitations: string[];
}

/** Keys of the fields the app's report needs that PineWASM's strategy output does not publish. The Strategy Tester
 *  translates them; keeping codes here avoids adding interface text from a pure mapping module. */
export const PINE_REPORT_LIMITATIONS: readonly string[] = [
  "no_filled_orders",
  "open_position_not_reported",
  "no_margin_usage_per_fill",
  "entry_commission_not_split",
  "properties_defaulted",
  "max_runup_percent_derived",
  "contracts_from_trades",
];

const finite = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const numberOr = (value: unknown, fallback = 0): number => finite(value) ?? fallback;

const text = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
};

function barIndex(value: unknown, length: number): number {
  const index = Math.trunc(numberOr(value));
  if (!length) return 0;
  return Math.min(Math.max(index, 0), length - 1);
}

function barTimeMs(bars: readonly Bar[], index: number): number {
  const bar = bars[index];
  return bar ? bar.time * 1000 : 0;
}

/** Copy a Pine lane onto the bar count, forward-filling a missing cell; longer lanes are cut. */
function alignLane(values: ArrayLike<number>, length: number, fill: number): number[] {
  const out = new Array<number>(length);
  let last = fill;
  for (let i = 0; i < length; i++) {
    const value = finite(values[i]);
    if (value !== undefined) last = value;
    out[i] = last;
  }
  return out;
}

function asTrade(value: unknown): PineStrategyTrade | undefined {
  return value !== null && typeof value === "object" ? (value as PineStrategyTrade) : undefined;
}

function tradeExitLabel(trade: PineStrategyTrade): string {
  return text(trade.comment) ?? text(trade.exitOrderName) ?? text(trade.exitId) ?? "";
}

/**
 * A Pine closed trade as the app's `Trade`. Pine's `pnl` is net of both
 * commissions; the entry share is not published, so `entryCommission` is 0.
 */
function mapTrade(
  trade: PineStrategyTrade,
  bars: readonly Bar[],
  pointValue: number,
  initialCapital: number,
  running: number,
): { trade: Trade; cumulative: number } {
  const entryBar = barIndex(trade.entryBar, bars.length);
  const exitBar = barIndex(trade.exitBar, bars.length);
  const entryPrice = numberOr(trade.entryPrice);
  const exitPrice = numberOr(trade.exitPrice);
  const qty = Math.abs(numberOr(trade.qty));
  const profit = numberOr(trade.pnl);
  const commission = Math.abs(numberOr(trade.commission));
  const sign = numberOr(trade.sign, trade.qty < 0 ? -1 : 1);
  const entryNotional = Math.abs(numberOr(trade.entryNotional));
  // The app's cost base is entry notional plus the entry commission. Pine's
  // entryNotional is the closest field; without it, price x quantity x point value.
  const cost = entryNotional > 0 ? entryNotional : entryPrice * qty * pointValue;
  const providedCum = finite(trade.cumulativePnl);
  const cumulative = providedCum ?? running + profit;
  const equityBefore = initialCapital + cumulative - profit;
  const runUp = Math.abs(numberOr(trade.maxRunup));
  const drawdown = Math.abs(numberOr(trade.maxDrawdown));
  return {
    trade: {
      direction: sign < 0 ? "short" : "long",
      entryId: text(trade.entryId) ?? "",
      entry: {
        signal: text(trade.entryComment) ?? text(trade.entryId) ?? "",
        price: entryPrice,
        bar: entryBar,
        time: barTimeMs(bars, entryBar),
      },
      exit: {
        signal: tradeExitLabel(trade),
        price: exitPrice,
        bar: exitBar,
        time: barTimeMs(bars, exitBar),
      },
      open: false,
      qty,
      profit,
      profitPercent: cost > 0 ? profit / cost : NaN,
      commission,
      entryCommission: 0,
      runUp,
      runUpPercent: cost > 0 ? runUp / cost : 0,
      drawdown,
      drawdownPercent: cost > 0 ? drawdown / cost : 0,
      cumProfit: cumulative,
      profitPercentOfEquity: equityBefore !== 0 ? profit / Math.abs(equityBefore) : 0,
    },
    cumulative,
  };
}

function maxTradeQty(trades: readonly Trade[], direction?: "long" | "short"): number {
  let max = 0;
  for (const trade of trades) {
    if (direction && trade.direction !== direction) continue;
    if (trade.qty > max) max = trade.qty;
  }
  return max;
}

function maxLane(values: readonly number[]): number {
  let max = 0;
  for (const value of values) {
    const finiteValue = finite(value);
    if (finiteValue !== undefined && finiteValue > max) max = finiteValue;
  }
  return max;
}

function averageMarginUsed(values: readonly number[]): number {
  // The app's average margin used leaves the last bar out (run.ts); keep that rule.
  const count = values.length - 1;
  if (count <= 0) return 0;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < count; i++) {
    const value = finite(values[i]);
    if (value !== undefined) {
      sum += value;
      n++;
    }
  }
  return n ? sum / n : 0;
}

function laneExtremes(equity: readonly number[], initialCapital: number) {
  let peak = initialCapital;
  let trough = initialCapital;
  let dd = 0;
  let ddPct = 0;
  let ru = 0;
  let ruPct = 0;
  for (const raw of equity) {
    const value = finite(raw);
    if (value === undefined) continue;
    const down = peak - value;
    if (down > dd) dd = down;
    if (peak > 0 && down / peak > ddPct) ddPct = down / peak;
    const up = value - trough;
    if (up > ru) ru = up;
    if (value > 0 && up / value > ruPct) ruPct = up / value;
    if (value > peak) peak = value;
    if (value < trough) trough = value;
  }
  return { dd, ddPct, ru, ruPct };
}

interface Summary {
  closedTrades: number;
  winTrades: number;
  lossTrades: number;
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
  avgTrade: number | null;
  maxContractsHeld: number;
}

function summaryOf(outcome: PineStrategyOutcomeInput, trades: readonly Trade[]): Summary {
  const winTrades = finite(outcome.winTrades) ?? trades.filter((trade) => trade.profit > 0).length;
  const lossTrades = finite(outcome.lossTrades) ?? trades.filter((trade) => trade.profit < 0).length;
  const evenTrades =
    finite(outcome.evenTrades) ??
    finite(outcome.eventrades) ??
    Math.max(0, trades.length - winTrades - lossTrades);
  const closedTrades = finite(outcome.closedTrades) ?? winTrades + lossTrades + evenTrades;
  const grossProfit =
    finite(outcome.grossProfit) ??
    trades.reduce((sum, trade) => sum + Math.max(0, trade.profit), 0);
  const grossLoss = Math.abs(
    finite(outcome.grossLoss) ?? -trades.reduce((sum, trade) => sum + Math.min(0, trade.profit), 0),
  );
  const netProfit = finite(outcome.netProfit) ?? grossProfit - grossLoss;
  return {
    closedTrades,
    winTrades,
    lossTrades,
    netProfit,
    grossProfit,
    grossLoss,
    avgTrade: finite(outcome.avgTrade) ?? (closedTrades ? netProfit / closedTrades : null),
    maxContractsHeld: finite(outcome.maxContractsHeld) ?? maxTradeQty(trades),
  };
}

function applySummary(side: SidePerformance, summary: Summary, initialCapital: number): void {
  side.totalTrades = summary.closedTrades;
  side.numberOfWiningTrades = summary.winTrades;
  side.numberOfLosingTrades = summary.lossTrades;
  side.netProfit = summary.netProfit;
  side.netProfitPercent = initialCapital ? summary.netProfit / initialCapital : 0;
  side.grossProfit = summary.grossProfit;
  side.grossProfitPercent = initialCapital ? summary.grossProfit / initialCapital : 0;
  side.grossLoss = summary.grossLoss;
  side.grossLossPercent = initialCapital ? summary.grossLoss / initialCapital : 0;
  side.profitFactor = summary.grossLoss > 0 ? summary.grossProfit / summary.grossLoss : null;
  side.percentProfitable = summary.closedTrades ? summary.winTrades / summary.closedTrades : null;
  side.avgTrade = summary.avgTrade;
  side.avgWinTrade = summary.winTrades ? summary.grossProfit / summary.winTrades : null;
  side.avgLosTrade = summary.lossTrades ? summary.grossLoss / summary.lossTrades : null;
  side.ratioAvgWinAvgLoss = side.avgLosTrade ? (side.avgWinTrade ?? 0) / side.avgLosTrade : null;
  side.maxContractsHeld = summary.maxContractsHeld;
}

/**
 * Map a PineWASM strategy outcome onto the app's report. Pure: the outcome,
 * the bars and the options are not changed.
 */
export function mapPineStrategy(
  outcome: PineStrategyOutcomeInput,
  bars: Bar[],
  options: PineReportOptions = {},
): PineReportResult {
  const initialCapital =
    finite(outcome.initialCapital) ??
    finite(options.properties?.initialCapital) ??
    DEFAULT_PROPERTIES.initialCapital;
  const currency =
    text(outcome.accountCurrency) ??
    text(options.currency) ??
    text(options.properties?.currency) ??
    DEFAULT_PROPERTIES.currency;
  const properties: StrategyProperties = {
    ...DEFAULT_PROPERTIES,
    ...options.properties,
    initialCapital,
    currency,
  };
  const pointValue = finite(options.pointValue) ?? finite(options.symbol?.pointValue) ?? 1;

  const trades: Trade[] = [];
  let running = 0;
  for (const raw of outcome.trades) {
    const pine = asTrade(raw);
    if (!pine) continue;
    const mapped = mapTrade(pine, bars, pointValue, initialCapital, running);
    trades.push(mapped.trade);
    running = mapped.cumulative;
  }

  const equity = alignLane(outcome.equity, bars.length, initialCapital);
  const marginUsed = alignLane(outcome.marginUsed, bars.length, 0);
  const lastBar = bars.length - 1;
  const lastClose = lastBar >= 0 ? bars[lastBar].close : trades.length ? trades[trades.length - 1].exit.price : 0;
  const openProfit = numberOr(outcome.openProfit);
  const maximumMarginUsed = finite(outcome.maximumMarginUsed) ?? maxLane(marginUsed);
  const performance = computePerformance(
    bars,
    trades,
    [],
    initialCapital,
    {
      all: finite(outcome.maxContractsHeld) ?? maxTradeQty(trades),
      long: finite(outcome.maxContractsHeldLong) ?? maxTradeQty(trades, "long"),
      short: finite(outcome.maxContractsHeldShort) ?? maxTradeQty(trades, "short"),
    },
    openProfit,
    newEquityExtremes(),
    lastClose,
    {
      max: maximumMarginUsed,
      avg: averageMarginUsed(marginUsed),
      open: marginUsed.length ? marginUsed[marginUsed.length - 1] : 0,
    },
  );

  const summary = summaryOf(outcome, trades);
  applySummary(performance.all, summary, initialCapital);
  const denominator = initialCapital + performance.all.netProfit;
  performance.openPL = openProfit;
  performance.openPLPercent = denominator !== 0 ? openProfit / denominator : 0;

  const lane = laneExtremes(equity, initialCapital);
  const maxDrawdown = finite(outcome.maxDrawdown);
  const maxDrawdownPercent = finite(outcome.maxDrawdownPercent);
  const maxRunup = finite(outcome.maxRunup);
  performance.maxStrategyDrawDown = maxDrawdown !== undefined ? Math.abs(maxDrawdown) : lane.dd;
  // PineWASM publishes maxDrawdownPercent in percentage points; the report's percent fields are fractions.
  performance.maxStrategyDrawDownPercent = maxDrawdownPercent !== undefined ? maxDrawdownPercent / 100 : lane.ddPct;
  performance.maxStrategyRunUp = maxRunup !== undefined ? Math.abs(maxRunup) : lane.ru;
  performance.maxStrategyRunUpPercent = lane.ruPct;

  const first = trades.reduce<Trade | null>((best, trade) => {
    if (!best) return trade;
    if (trade.entry.bar !== best.entry.bar) return trade.entry.bar < best.entry.bar ? trade : best;
    return trade.entry.time < best.entry.time ? trade : best;
  }, null);
  const buyHold = new Array<number>(bars.length).fill(0);
  if (first && first.entry.price > 0 && bars.length) {
    const shares = Math.floor(initialCapital / first.entry.price);
    for (let i = first.entry.bar; i < bars.length; i++) {
      buyHold[i] = shares * (bars[i].close - first.entry.price);
    }
    const gain = bars[lastBar].close - first.entry.price;
    performance.buyHoldReturn = shares * gain;
    performance.buyHoldReturnPercent = initialCapital ? performance.buyHoldReturn / initialCapital : null;
    performance.buyHoldGainPercent = gain / first.entry.price;
  } else if (first) {
    performance.buyHoldReturn = 0;
    performance.buyHoldReturnPercent = null;
    performance.buyHoldGainPercent = null;
  }

  const range = bars.length
    ? { from: bars[0].time * 1000, to: bars[lastBar].time * 1000 }
    : (() => {
        const times = trades.flatMap((trade) => [trade.entry.time, trade.exit.time]).filter((time) => time > 0);
        return times.length
          ? { from: Math.min(...times), to: Math.max(...times) }
          : { from: 0, to: 0 };
      })();

  const limitations = [...PINE_REPORT_LIMITATIONS];
  if (finite(outcome.firstRetainedTradeIndex) !== undefined && numberOr(outcome.firstRetainedTradeIndex) > 0) {
    limitations.push("partial_trade_history");
  }
  if (outcome.equity.length !== bars.length || outcome.marginUsed.length !== bars.length) {
    limitations.push("lane_length_mismatch");
  }
  if (outcome.currencyConversionComplete === false) {
    limitations.push("incomplete_currency_conversion");
  }

  return {
    currency,
    properties,
    trades,
    filledOrders: [],
    performance,
    equity,
    buyHold,
    range,
    marginUsage: [],
    elapsedMs: finite(options.elapsedMs) ?? 0,
    limitations,
  };
}

