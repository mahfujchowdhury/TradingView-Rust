import { describe, expect, it } from "vitest";
import {
  KEY_TENOR_INDICES,
  TENORS,
  TENOR_MONTHS,
  countryRegions,
  curveSeeds,
  dayLabel,
  demoCurve,
  demoHistory,
  heatBucket,
  relativeDates,
  todayIso,
} from "..";

describe("yield curve demo source", () => {
  it("starts with the US curve today, a month and a year ago", () => {
    const rows = curveSeeds(new Date(2026, 11, 8));
    expect(rows.map((r) => r.name)).toEqual(["Current", "1 month ago", "1 year ago"]);
    expect(rows.every((r) => r.code === "US")).toBe(true);
    expect(rows.every((r) => r.values.length === TENORS.length)).toBe(true);
    expect(rows[0]?.date).toBe("2026-12-08");
    expect(rows[1]?.date).toBe("2026-11-08");
    expect(rows[2]?.date).toBe("2025-12-08");
  });

  it("keeps the thirteen tenors and the eleven key tenors aligned", () => {
    expect(TENORS).toHaveLength(13);
    expect(TENOR_MONTHS).toHaveLength(13);
    expect(KEY_TENOR_INDICES).toHaveLength(11);
    expect(KEY_TENOR_INDICES.map((i) => TENORS[i])).toEqual(["1M", "3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"]);
  });

  it("stores a curve per seed date", () => {
    const rows = curveSeeds(new Date(2026, 11, 8));
    const history = demoHistory(rows);
    expect(Object.keys(history)).toHaveLength(3);
    expect(history[rows[0]!.date]).toEqual(rows[0]!.values);
    expect(history[rows[0]!.date]).not.toBe(rows[0]!.values);
  });

  it("builds a thirteen-tenor curve for an added country", () => {
    const curve = demoCurve("Germany", 2, 3.2);
    expect(curve).toHaveLength(13);
    expect(curve.every(Number.isFinite)).toBe(true);
    expect(curve[0]).toBeGreaterThan(1);
    expect(curve[12]).toBeGreaterThan(curve[0]!);
  });

  it("builds the quick dates of the date picker", () => {
    const options = relativeDates(new Date(2026, 11, 8));
    expect(options.map((o) => o.label)).toEqual(["Current", "Yesterday", "1 week ago", "1 month ago", "1 year ago"]);
    expect(options[0]?.iso).toBe("2026-12-08");
    expect(options[1]?.iso).toBe("2026-12-07");
    expect(options[2]?.iso).toBe("2026-12-01");
    expect(options[3]?.iso).toBe("2026-11-08");
    expect(options[4]?.iso).toBe("2025-12-08");
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("groups the add-country picker by region", () => {
    const regions = countryRegions();
    expect(regions.length).toBeGreaterThan(3);
    expect(regions.find((r) => r.region === "North America")?.countries.map((c) => c.code)).toContain("US");
    expect(regions.every((r) => r.countries.length > 0)).toBe(true);
  });

  it("writes a day and a heat bucket", () => {
    expect(dayLabel("2026-12-08")).toBe("Dec 8, 2026");
    const bucket = heatBucket([1, 2, 3, 4, 5]);
    expect(bucket(1)).toBeGreaterThan(0);
    expect(bucket(5)).toBeLessThanOrEqual(0.8);
    expect(bucket(5)).toBeGreaterThan(bucket(1));
  });
});
