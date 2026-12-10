import { describe, expect, it } from "vitest";
import {
  MOCK_CALENDAR_SOURCE,
  addDays,
  bigValue,
  categoryOf,
  dateLabel,
  dayLongLabel,
  mondayOf,
  monthDayLabel,
  monthCells,
  mockDay,
  rangeTitle,
  surprise,
  surpriseText,
  usdValue,
  valueText,
  zonedDay,
  zonedTime,
} from "..";

describe("market calendar demo source", () => {
  it("generates the same demo day twice", () => {
    const a = mockDay("2026-12-08");
    const b = mockDay("2026-12-08");
    expect(a.economic.length).toBe(b.economic.length);
    expect(a.economic[0]?.name).toBe(b.economic[0]?.name);
    expect(a.economic[0]?.actual).toBe(b.economic[0]?.actual);
    expect(a.earnings.length).toBeGreaterThan(0);
    expect(a.dividends.length).toBeGreaterThan(0);
  });

  it("fills a week through its source", async () => {
    const bundle = await MOCK_CALENDAR_SOURCE.fetch("2026-12-07", "2026-12-13");
    expect(bundle.economic.length).toBeGreaterThan(10);
    expect(bundle.earnings.length).toBeGreaterThan(0);
    expect(bundle.dividends.length).toBeGreaterThan(0);
    expect(bundle.economic.every((e) => e.type === "economic")).toBe(true);
    expect(bundle.earnings.every((e) => e.type === "earnings")).toBe(true);
  });

  it("knows the event categories", () => {
    expect(categoryOf("Inflation Rate YoY")).toBe("Prices");
    expect(categoryOf("Non Farm Payrolls")).toBe("Labor");
    expect(categoryOf("Fed Interest Rate Decision")).toBe("Money");
    expect(categoryOf("Building Permits MoM")).toBe("Housing");
  });
});

describe("calendar dates and values", () => {
  it("runs weeks Monday to Sunday", () => {
    expect(mondayOf("2026-12-08")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(addDays("2026-12-07", 6)).toBe("2026-12-13");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("builds six Monday-first weeks with the neighbouring days", () => {
    const cells = monthCells(2026, 11);
    expect(cells).toHaveLength(42);
    expect(cells[0]).toBe("2026-10-26");
    expect(cells.filter((d) => d.startsWith("2026-11-"))).toHaveLength(30);
    expect(cells[41]).toBe("2026-12-06");
  });

  it("shows times in a chosen zone", () => {
    const ts = Date.UTC(2026, 11, 8, 14, 30, 0);
    expect(zonedTime(ts, "UTC")).toBe("14:30");
    expect(zonedDay(ts, "UTC")).toBe("2026-12-08");
  });

  it("writes values, amounts and surprises", () => {
    expect(valueText(3.1, "%")).toBe("3.1%");
    expect(valueText(160, "K")).toBe("160K");
    expect(valueText(null, "%")).toBe("\u2014");
    expect(bigValue(1.5e9)).toBe("1.50 B");
    expect(usdValue(1.2345, 2)).toBe("1.23usd");
    expect(surprise(3, 2)).toBe(50);
    expect(surprise(null, 2)).toBeNull();
    expect(surpriseText(50)).toBe("+50.00%");
  });

  it("writes dates and the week title like the reference calendar", () => {
    expect(dateLabel("2026-12-08")).toBe("Dec 8, 2026");
    expect(monthDayLabel("2026-12-07")).toBe("Dec 7");
    expect(dayLongLabel("2026-12-07")).toBe("Monday, December 7");
    expect(rangeTitle(["2026-12-07", "2026-12-13"])).toBe("Dec 7 \u2014 Dec 13, 2026");
    expect(rangeTitle(["2026-12-28", "2027-01-03"])).toBe("Dec 28, 2026 \u2014 Jan 3, 2027");
  });
});
