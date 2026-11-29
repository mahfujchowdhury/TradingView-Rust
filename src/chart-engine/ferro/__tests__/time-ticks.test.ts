import { describe, expect, it } from "vitest";
import { chooseAxisTicks, chooseTimeTicks, tickMarkTypeOfWeight, unitAt, unitOfWeight } from "../time-ticks";

const at = (year: number, month: number, day: number, hour = 0) => Date.UTC(year, month - 1, day, hour) / 1000;
const utc = (sec: number) => sec * 1000;

describe("unitAt", () => {
  it("finds the calendar unit a bar starts", () => {
    expect(unitAt(Date.UTC(2023, 11, 31, 23) + 0, Date.UTC(2024, 0, 1))).toBe("year");
    expect(unitAt(Date.UTC(2024, 0, 31, 12), Date.UTC(2024, 1, 1, 12))).toBe("month");
    expect(unitAt(Date.UTC(2024, 1, 1, 23), Date.UTC(2024, 1, 2, 0))).toBe("day");
    expect(unitAt(Date.UTC(2024, 1, 2, 9), Date.UTC(2024, 1, 2, 10))).toBe("hour");
    expect(unitAt(Date.UTC(2024, 1, 2, 9, 30), Date.UTC(2024, 1, 2, 9, 31))).toBe("minute");
    expect(unitAt(Date.UTC(2024, 1, 2, 9, 30), Date.UTC(2024, 1, 2, 9, 30))).toBeNull();
  });
});

describe("chooseTimeTicks", () => {
  it("puts a label on each month boundary of daily bars", () => {
    const times: number[] = [];
    for (let day = 1; day <= 120; day++) times.push(at(2024, 1, 1) + (day - 1) * 86_400);
    const ticks = chooseTimeTicks(times, utc, { from: 0, to: times.length - 1 }, { maxTicks: 6, gap: 0, xOf: (i) => i * 10 });
    const months = ticks.filter((t) => t.unit === "month").map((t) => t.index);
    expect(months.length).toBeGreaterThanOrEqual(3);
    for (const index of months) expect(new Date(times[index] * 1000).getUTCDate()).toBe(1);
  });

  it("keeps the coarse units when there are more boundaries than labels", () => {
    const times: number[] = [];
    for (let hour = 0; hour < 72; hour++) times.push(at(2024, 3, 1) + hour * 3600);
    const ticks = chooseTimeTicks(times, utc, { from: 0, to: times.length - 1 }, { maxTicks: 3, gap: 0, xOf: (i) => i * 5 });
    expect(ticks.length).toBeLessThanOrEqual(3);
    expect(ticks.some((t) => t.unit === "day")).toBe(true);
  });

  it("drops labels closer than the pixel gap", () => {
    const times = Array.from({ length: 40 }, (_, i) => at(2024, 1, 1) + i * 3600);
    const ticks = chooseTimeTicks(times, utc, { from: 0, to: times.length - 1 }, { maxTicks: 8, gap: 100, xOf: (i) => i * 10 });
    const xs = ticks.map((t) => t.index * 10);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(100);
  });

  it("returns nothing without bars", () => {
    expect(chooseTimeTicks([], utc, { from: 0, to: 0 }, { maxTicks: 4, gap: 10, xOf: () => 0 })).toEqual([]);
  });
});

const weightsOf = (times: number[]): number[] => {
  const out = [0];
  for (let i = 1; i < times.length; i++) {
    const unit = unitAt(times[i - 1] * 1000, times[i] * 1000);
    out.push(unit === "year" ? 70 : unit === "month" ? 60 : unit === "day" ? 50 : unit === "hour" ? 30 : unit === "minute" ? 20 : 0);
  }
  return out;
};

describe("unitOfWeight", () => {
  it("maps the library's weights to calendar units", () => {
    expect(unitOfWeight(70)).toBe("year");
    expect(unitOfWeight(60)).toBe("month");
    expect(unitOfWeight(50)).toBe("day");
    expect(unitOfWeight(33)).toBe("hour");
    expect(unitOfWeight(20)).toBe("minute");
    expect(unitOfWeight(0)).toBeNull();
  });
});

describe("tickMarkTypeOfWeight", () => {
  it("reads a second bar as a time with seconds when the axis shows them", () => {
    expect(tickMarkTypeOfWeight(10, true, true)).toBe(4);
    expect(tickMarkTypeOfWeight(10, true, false)).toBe(3);
    expect(tickMarkTypeOfWeight(20, true, true)).toBe(3);
  });

  it("falls back to the day when the axis does not show times", () => {
    expect(tickMarkTypeOfWeight(10, false, true)).toBe(2);
    expect(tickMarkTypeOfWeight(30, false, false)).toBe(2);
  });

  it("keeps the calendar units", () => {
    expect(tickMarkTypeOfWeight(50, true, true)).toBe(2);
    expect(tickMarkTypeOfWeight(60, true, true)).toBe(1);
    expect(tickMarkTypeOfWeight(70, true, true)).toBe(0);
  });
});

describe("chooseAxisTicks", () => {
  it("labels the month starts of daily bars", () => {
    const times: number[] = [];
    for (let day = 0; day < 120; day++) times.push(at(2024, 1, 1) + day * 86_400);
    const ticks = chooseAxisTicks(times, weightsOf(times), { maxTicks: 6, gap: 0, xOf: (i) => i * 10, widthOf: () => 10 });
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    expect(ticks.length).toBeLessThanOrEqual(6);
    for (const tick of ticks) {
      expect(tick.unit).toBe("month");
      expect(new Date(times[tick.index] * 1000).getUTCDate()).toBe(1);
    }
  });

  it("thins every day when a month has more days than labels", () => {
    const times = Array.from({ length: 20 }, (_, i) => at(2024, 1, 1) + i * 86_400);
    const ticks = chooseAxisTicks(times, weightsOf(times), { maxTicks: 4, gap: 0, xOf: (i) => i * 10, widthOf: () => 4 });
    expect(ticks.length).toBeLessThanOrEqual(4);
    expect(ticks.every((t) => t.unit === "day")).toBe(true);
  });

  it("drops labels closer than the pixel gap", () => {
    const times = Array.from({ length: 40 }, (_, i) => at(2024, 1, 1) + i * 3600);
    const ticks = chooseAxisTicks(times, weightsOf(times), { maxTicks: 8, gap: 100, xOf: (i) => i * 10, widthOf: () => 10 });
    const xs = ticks.map((t) => t.index * 10);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(100);
  });

  it("labels evenly spaced bars when no bar starts a unit", () => {
    const times = Array.from({ length: 10 }, (_, i) => at(2024, 1, 1) + i);
    const ticks = chooseAxisTicks(times, Array(10).fill(0), { maxTicks: 4, gap: 0, xOf: (i) => i * 20, widthOf: () => 4 });
    expect(ticks.length).toBe(4);
    expect(ticks.every((t) => t.unit === "minute")).toBe(true);
  });
});
