import { describe, expect, it } from "vitest";
import { lowerTimeframeData, lowerTimeframePlan } from "../lower-timeframe";

const source = `
//@version=6
indicator("Lower TF", overlay = true)
[h5, l5, o5, c5] = request.security(syminfo.tickerid, "5", [high, low, open, close])
h15 = request.security(syminfo.tickerid, "15", high)
h1 = request.security(syminfo.tickerid, "60", close)
h4 = request.security(syminfo.tickerid, "240", close)
d1 = request.security(syminfo.tickerid, "D", close)
plot(h5 + l5 + o5 + c5 + h15 + h1 + h4 + d1)
`;

describe("lowerTimeframePlan", () => {
  it("rewrites only same-symbol requests below the chart timeframe", () => {
    const plan = lowerTimeframePlan(source, { tickerid: "BINANCE:BNBUSDT", timeframe: "60" })!;
    expect(plan.requests).toEqual([
      { symbol: "BINANCE:BNBUSDT", timeframe: "5", fields: ["high", "low", "open", "close"] },
      { symbol: "BINANCE:BNBUSDT", timeframe: "15", fields: ["high"] },
    ]);
    expect(plan.source).toContain('request.security("BINANCE:BNBUSDT", "5", [high, low, open, close])');
    expect(plan.source).toContain('request.security("BINANCE:BNBUSDT", "15", high)');
    expect(plan.source).toContain('request.security(syminfo.tickerid, "60", close)');
    expect(plan.source).toContain('request.security(syminfo.tickerid, "240", close)');
    expect(plan.source).toContain('request.security(syminfo.tickerid, "D", close)');
  });

  it("ignores comments, strings, unsupported expressions and on-chart or higher requests", () => {
    const text = `// request.security(syminfo.tickerid, "5", close)
s = "request.security(syminfo.tickerid, \\"5\\", close)"
t = 'request.security(syminfo.tickerid, "5", close)'
u = 'text with ) unbalanced paren'
a = request.security(syminfo.tickerid, "5", close[1])
b = request.security(syminfo.tickerid, "15", math.max(high, low))
c = request.security(syminfo.tickerid, "5", close, barmerge.lookahead_on)
d = request.security(syminfo.tickerid, "60", close)
`;
    expect(lowerTimeframePlan(text, { tickerid: "X:Y", timeframe: "60" })).toBeNull();
    expect(lowerTimeframePlan(source, { timeframe: "60" })).toBeNull();
    expect(lowerTimeframePlan(source, { tickerid: "X:Y", timeframe: "5" })).toBeNull();
  });
});

describe("lowerTimeframeData", () => {
  it("takes each chart bar's last lower-timeframe close before the bar closes", () => {
    const plan = lowerTimeframePlan('h = request.security(syminfo.tickerid, "5", [high, hl2])', {
      tickerid: "X:Y",
      timeframe: "60",
    })!;
    const chartBars = [
      { time: 0 },
      { time: 3600 },
      { time: 7200 },
    ];
    const lower = [
      { time: 0, open: 1, high: 2, low: 1, close: 1.5 },
      { time: 300, open: 2, high: 5, low: 2, close: 4 },
      { time: 3300, open: 4, high: 6, low: 5, close: 5.5 },
      { time: 3600, open: 7, high: 10, low: 7, close: 8 },
      { time: 6900, open: 9, high: 12, low: 9, close: 11 },
    ];
    const out = lowerTimeframeData(plan, chartBars, "60", () => lower)!;
    expect(out.data["security/X:Y/5/high"]).toEqual([6, 12, 12]);
    expect(out.data["security/X:Y/5/hl2"]).toEqual([5.5, 10.5, 10.5]);
    expect(out.key).toContain("X:Y|5|5|0|6900");
  });

  it("keeps null for chart bars before the first lower bar and waits for missing bars", () => {
    const plan = lowerTimeframePlan('x = request.security(syminfo.tickerid, "5", close)', {
      tickerid: "X:Y",
      timeframe: "60",
    })!;
    const lower = [{ time: 3600, open: 1, high: 2, low: 1, close: 1.5 }];
    const out = lowerTimeframeData(plan, [{ time: 0 }, { time: 3600 }], "60", () => lower)!;
    expect(out.data["security/X:Y/5/close"]).toEqual([null, 1.5]);
    expect(lowerTimeframeData(plan, [{ time: 0 }], "60", () => undefined)).toBeNull();
    const empty = lowerTimeframeData(plan, [{ time: 0 }, { time: 3600 }], "60", () => [])!;
    expect(empty.data["security/X:Y/5/close"]).toEqual([null, null]);
    expect(empty.key).toContain("X:Y|5|0");
  });
});
