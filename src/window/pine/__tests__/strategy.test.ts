/** Pine strategy run -> Strategy Tester BacktestOutput (src/window/pine/strategy.ts). */
import { describe, expect, it } from "vitest";
import type { Bar } from "../../../backtester/types";
import type { PineRunResult } from "../engine";
import type { PineStrategyOutcomeWire } from "../pine-wire";
import { pineStrategyOutput, type PineStrategyVisuals } from "../strategy";

const DAY = 86_400;
const T0 = 1_704_067_200;

const series: Bar[] = [100, 105, 110, 108, 120].map((close, i) => ({
  time: T0 + i * DAY,
  open: close,
  high: close,
  low: close,
  close,
  volume: 1_000,
}));

const outcome: PineStrategyOutcomeWire = {
  initialCapital: 10_000,
  trades: [
    {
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
  ],
  equity: [10_000, 10_000, 10_100, 10_100, 10_100],
  marginUsed: [0, 0, 0, 0, 0],
  closedTrades: 1,
  netProfit: 100,
  grossProfit: 100,
  grossLoss: 0,
  winTrades: 1,
  lossTrades: 0,
  eventrades: 0,
};

function runFixture(withStrategy: boolean): PineRunResult {
  const t = (i: number) => series[i].time;
  return {
    result: {
      metadata: { title: "", shorttitle: "BO", overlay: true },
      plots: { "plot-0": [{ time: t(0), value: 1 }] },
      markers: [{ time: t(1), position: "aboveBar", shape: "triangleUp", color: "#26A69A", id: "plot-1" }],
      arrows: [{ time: t(2), id: "plot-2", value: 1, color: "#00FF00" }],
      bgColors: [{ time: t(3), color: "#11223344", id: "visual-0", forceOverlay: true }],
      barColors: [{ time: t(4), color: "#FF0000", id: "visual-1" }],
      fills: [{ id: "fill-0", plot1: "plot-0", plot2: "plot-0", options: { title: "Band" }, colors: ["transparent", "#2962FF"] }],
      lines: [{ time1: t(0), price1: 100, time2: t(1), price2: 105, color: "#2962FF" }],
      labels: [{ time: t(2), price: 110, text: "L", style: "label_up" }],
      boxes: [{ time1: t(0), price1: 90, time2: t(4), price2: 120, bgColor: "#112233" }],
    },
    fullRunReason: null,
    runtimeErrors: [],
    diagnostics: [],
    logs: [{ bar: 1, time: t(1), level: "info", message: "entry" }],
    alerts: [{ bar: 2, message: "go long", freq: "all" }],
    strategy: withStrategy ? outcome : undefined,
    barsExecuted: series.length,
    runMs: 12,
  };
}

describe("pineStrategyOutput", () => {
  it("maps the strategy outcome to a report and the run visuals", () => {
    const out = pineStrategyOutput(runFixture(true), series, "Breakout Strategy", { initialCapital: 10_000 }, 42);

    expect(out.report.trades).toHaveLength(1);
    expect(out.report.trades[0]).toMatchObject({
      direction: "long",
      entryId: "L",
      qty: 10,
      profit: 100,
      open: false,
      cumProfit: 100,
    });
    expect(out.report.trades[0].entry).toMatchObject({ price: 100, bar: 0, time: series[0].time * 1000 });
    expect(out.report.trades[0].exit).toMatchObject({ price: 110, bar: 2, time: series[2].time * 1000 });

    expect(out.report.equity).toEqual(outcome.equity);
    expect(out.report.performance.all).toMatchObject({
      totalTrades: 1,
      netProfit: 100,
      grossProfit: 100,
      grossLoss: 0,
      numberOfWiningTrades: 1,
      numberOfLosingTrades: 0,
      percentProfitable: 1,
    });
    expect(out.report.range).toEqual({ from: series[0].time * 1000, to: series[4].time * 1000 });
    expect(out.report.elapsedMs).toBe(42);
    expect(out.fullRunReason).toBeNull();

    const visuals = out.visuals as PineStrategyVisuals;
    // The compiled surface had no title: the stored script name stands in.
    expect(visuals.metadata.title).toBe("Breakout Strategy");
    expect(visuals.plots["plot-0"]).toHaveLength(1);
    expect(visuals.markers).toHaveLength(1);
    expect(visuals.arrows).toHaveLength(1);
    expect(visuals.bgColors).toHaveLength(1);
    expect(visuals.barColors).toHaveLength(1);
    expect(visuals.fills).toHaveLength(1);
    expect(visuals.lines).toHaveLength(1);
    expect(visuals.labels).toHaveLength(1);
    expect(visuals.boxes).toHaveLength(1);
    expect(visuals.drawingKinds).toEqual(["box", "label", "line"]);
    expect(visuals.logs).toEqual([{ bar: 1, time: series[1].time, level: "info", message: "entry" }]);
    expect(visuals.alerts).toEqual([{ bar: 2, message: "go long", freq: "all" }]);
    expect(visuals.alertCalls).toEqual([{ time: series[2].time, message: "go long", freq: "all" }]);
  });

  it("returns a zeroed report when the script declared no strategy", () => {
    const out = pineStrategyOutput(runFixture(false), series, "Not a strategy", { initialCapital: 5_000 });

    expect(out.report.trades).toEqual([]);
    expect(out.report.filledOrders).toEqual([]);
    expect(out.report.equity).toEqual([5_000, 5_000, 5_000, 5_000, 5_000]);
    expect(out.report.buyHold).toEqual([0, 0, 0, 0, 0]);
    expect(out.report.performance.all.totalTrades).toBe(0);
    expect(out.report.performance.all.netProfit).toBe(0);
    expect(out.report.performance.maxStrategyDrawDown).toBe(0);
    expect(out.report.performance.maxStrategyRunUp).toBe(0);
    expect(out.report.properties.initialCapital).toBe(5_000);
    expect(out.report.range).toEqual({ from: series[0].time * 1000, to: series[4].time * 1000 });
    // No run timing given: the Pine run's own elapsed time.
    expect(out.report.elapsedMs).toBe(12);

    const visuals = out.visuals as PineStrategyVisuals;
    expect(visuals.metadata.title).toBe("Not a strategy");
    expect(visuals.markers).toHaveLength(1);
  });
});

