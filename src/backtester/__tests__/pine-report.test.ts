/** PineWASM strategy outcome -> BacktestReport mapping (src/backtester/pine-report.ts). */
import { describe, expect, it } from "vitest";
import {
  PINE_REPORT_LIMITATIONS,
  mapPineStrategy,
  type PineStrategyOutcome,
} from "../pine-report";
import type { Bar } from "../types";
import type { PineStrategyOutcomeWire } from "../../window/pine/pine-wire";

const DAY = 86_400;
const T0 = 1_704_067_200;

function bars(closes: number[]): Bar[] {
  return closes.map((close, i) => ({
    time: T0 + i * DAY,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1_000,
  }));
}

describe("mapPineStrategy", () => {
  const series = bars([100, 105, 110, 108, 120]);
  const outcome: PineStrategyOutcome = {
    initialCapital: 10_000,
    accountCurrency: "USD",
    trades: [
      {
        index: 0,
        entryId: "L",
        entryBar: 0,
        entryPrice: 100,
        exitBar: 2,
        exitPrice: 110,
        qty: 10,
        pnl: 100,
        cumulativePnl: 100,
        entryNotional: 1_000,
        sign: 1,
        commission: 0,
        maxRunup: 120,
        maxDrawdown: 20,
        exitId: "Close L",
      },
      {
        index: 1,
        entryId: "S",
        entryBar: 3,
        entryPrice: 108,
        exitBar: 4,
        exitPrice: 112,
        qty: 5,
        comment: "short loss",
        pnl: -20,
        cumulativePnl: 80,
        entryNotional: 540,
        sign: -1,
        commission: 0,
        maxRunup: 5,
        maxDrawdown: 25,
        exitId: "Close S",
      },
    ],
    equity: [10_000, 10_000, 10_100, 10_100, 10_080],
    marginUsed: [0, 500, 500, 540, 540],
    maximumMarginUsed: 540,
    maxContractsHeld: 10,
    maxContractsHeldLong: 10,
    maxContractsHeldShort: 5,
    closedTrades: 2,
    netProfit: 80,
    grossProfit: 100,
    grossLoss: 20,
    winTrades: 1,
    lossTrades: 1,
    evenTrades: 0,
    maxDrawdown: 25,
    maxDrawdownPercent: 25,
    maxRunup: 120,
    openProfit: 0,
  };

  it("maps closed trades, percentages and their comments / ids", () => {
    const report = mapPineStrategy(outcome, series);
    expect(report.trades).toHaveLength(2);

    const long = report.trades[0];
    expect(long).toMatchObject({
      direction: "long",
      entryId: "L",
      open: false,
      qty: 10,
      profit: 100,
      commission: 0,
      entryCommission: 0,
      cumProfit: 100,
    });
    expect(long.entry).toMatchObject({ signal: "L", price: 100, bar: 0, time: series[0].time * 1000 });
    expect(long.exit).toMatchObject({ signal: "Close L", price: 110, bar: 2, time: series[2].time * 1000 });
    expect(long.profitPercent).toBeCloseTo(100 / 1_000, 12);
    expect(long.runUp).toBe(120);
    expect(long.runUpPercent).toBeCloseTo(120 / 1_000, 12);
    expect(long.drawdown).toBe(20);
    expect(long.drawdownPercent).toBeCloseTo(20 / 1_000, 12);
    expect(long.profitPercentOfEquity).toBeCloseTo(100 / 10_000, 12);

    const short = report.trades[1];
    expect(short).toMatchObject({ direction: "short", entryId: "S", qty: 5, profit: -20, cumProfit: 80 });
    expect(short.entry.signal).toBe("S");
    // A comment is the exit label before the order name and the id.
    expect(short.exit.signal).toBe("short loss");
    expect(short.profitPercent).toBeCloseTo(-20 / 540, 12);
    expect(short.drawdown).toBe(25);
    expect(short.drawdownPercent).toBeCloseTo(25 / 540, 12);
    expect(short.profitPercentOfEquity).toBeCloseTo(-20 / 10_100, 12);
  });

  it("maps equity, margin, performance, range and buy & hold", () => {
    const report = mapPineStrategy(outcome, series);
    expect(report.currency).toBe("USD");
    expect(report.properties.initialCapital).toBe(10_000);
    expect(report.properties.currency).toBe("USD");
    expect(report.equity).toEqual(outcome.equity);
    expect(report.equity).toHaveLength(series.length);

    expect(report.performance.all).toMatchObject({
      netProfit: 80,
      grossProfit: 100,
      grossLoss: 20,
      totalTrades: 2,
      numberOfWiningTrades: 1,
      numberOfLosingTrades: 1,
      percentProfitable: 0.5,
      profitFactor: 5,
      avgTrade: 40,
      avgWinTrade: 100,
      avgLosTrade: 20,
      maxContractsHeld: 10,
    });
    expect(report.performance.long.netProfit).toBe(100);
    expect(report.performance.short.netProfit).toBe(-20);
    expect(report.performance.long.maxContractsHeld).toBe(10);
    expect(report.performance.short.maxContractsHeld).toBe(5);

    expect(report.performance.maxStrategyDrawDown).toBe(25);
    expect(report.performance.maxStrategyDrawDownPercent).toBeCloseTo(0.25, 12);
    expect(report.performance.maxStrategyRunUp).toBe(120);
    expect(report.performance.maxStrategyRunUpPercent).toBeCloseTo(100 / 10_100, 12);
    expect(report.performance.openPL).toBe(0);

    // The average leaves the last bar out (run.ts); the open value is the last lane value.
    expect(report.performance.maxMarginUsed).toBe(540);
    expect(report.performance.avgMarginUsed).toBeCloseTo((0 + 500 + 500 + 540) / 4, 12);
    expect(report.performance.openMarginUsed).toBe(540);

    expect(report.range).toEqual({ from: series[0].time * 1000, to: series[4].time * 1000 });
    expect(report.buyHold).toEqual([0, 500, 1_000, 800, 2_000]);
    expect(report.performance.buyHoldReturn).toBe(2_000);
    expect(report.performance.buyHoldReturnPercent).toBeCloseTo(0.2, 12);
    expect(report.performance.buyHoldGainPercent).toBeCloseTo(0.2, 12);

    expect(report.filledOrders).toEqual([]);
    expect(report.marginUsage).toEqual([]);
    expect(report.limitations).toEqual([...PINE_REPORT_LIMITATIONS]);
  });

  it("accepts the app's wider wire type and aligns shorter or longer lanes", () => {
    const wire: PineStrategyOutcomeWire = {
      initialCapital: 5_000,
      trades: [],
      equity: [5_000],
      marginUsed: [0, 100, 200, 300],
      closedTrades: 0,
      netProfit: 0,
      grossProfit: 0,
      grossLoss: 0,
      winTrades: 0,
      lossTrades: 0,
      eventrades: 0,
    };
    const report = mapPineStrategy(wire, bars([100, 101, 102]));
    expect(report.equity).toEqual([5_000, 5_000, 5_000]);
    expect(report.performance.maxMarginUsed).toBe(200);
    expect(report.performance.avgMarginUsed).toBe(50);
    expect(report.performance.openMarginUsed).toBe(200);
    expect(report.trades).toEqual([]);
    expect(report.buyHold).toEqual([0, 0, 0]);
    expect(report.performance.all.totalTrades).toBe(0);
    expect(report.performance.all.netProfit).toBe(0);
    expect(report.performance.all.percentProfitable).toBeNull();
    expect(report.limitations).toContain(
      "lane_length_mismatch",
    );
  });

  it("uses entry notional (or the point value) for percentages and keeps a combined commission", () => {
    const report = mapPineStrategy(
      {
        initialCapital: 1_000,
        accountCurrency: "EUR",
        trades: [
          {
            entryId: "E",
            entryBar: 0,
            entryPrice: 50,
            exitBar: 1,
            exitPrice: 55,
            qty: 4,
            entryComment: "Buy",
            pnl: 18,
            sign: 1,
            commission: 2,
            maxRunup: 22,
            maxDrawdown: 4,
            exitId: "X",
            exitOrderName: "TP",
            comment: "Take profit",
          },
        ],
        equity: [1_000, 1_018],
        marginUsed: [0, 0],
        closedTrades: 1,
        netProfit: 18,
        grossProfit: 18,
        grossLoss: 0,
        winTrades: 1,
        lossTrades: 0,
        evenTrades: 0,
      },
      bars([50, 55]),
      { pointValue: 2 },
    );
    expect(report.currency).toBe("EUR");
    expect(report.trades[0]).toMatchObject({
      entry: { signal: "Buy" },
      exit: { signal: "Take profit" },
      qty: 4,
      profit: 18,
      commission: 2,
      entryCommission: 0,
      runUp: 22,
      drawdown: 4,
    });
    // 50 x 4 x point value 2 = 400.
    expect(report.trades[0].profitPercent).toBeCloseTo(18 / 400, 12);
    expect(report.trades[0].runUpPercent).toBeCloseTo(22 / 400, 12);
    expect(report.trades[0].drawdownPercent).toBeCloseTo(4 / 400, 12);
    expect(report.performance.all.maxContractsHeld).toBe(4);
  });

  it("does not throw without bars or trades", () => {
    const report = mapPineStrategy(
      { initialCapital: 1_000, trades: [], equity: [], marginUsed: [] },
      [],
    );
    expect(report.trades).toEqual([]);
    expect(report.equity).toEqual([]);
    expect(report.buyHold).toEqual([]);
    expect(report.range).toEqual({ from: 0, to: 0 });
    expect(report.performance.all.netProfit).toBe(0);
    expect(report.performance.maxStrategyDrawDown).toBe(0);
    expect(report.performance.maxStrategyRunUp).toBe(0);
    expect(report.performance.buyHoldReturn).toBe(0);
    expect(report.performance.buyHoldReturnPercent).toBeNull();
    expect(report.performance.buyHoldGainPercent).toBeNull();
    expect(report.properties.initialCapital).toBe(1_000);
    expect(report.currency).toBe("USD");
  });
});


