import { describe, expect, it } from "vitest";
import { curveFanSamples, doubleCurveGeom } from "lightweight-charts-drawing/core/kinds/hit-tests";
import { finishPlacement } from "lightweight-charts-drawing/core/interact/placement";
import { migrateDrawing } from "lightweight-charts-drawing/core/serialize";
import type { DataPoint, Drawing } from "lightweight-charts-drawing/core/types";

const dp = (time: number, price: number) => ({ time, price }) as unknown as DataPoint;

describe("double-curve (TV point-symmetric model)", () => {
  it("reflects the second lobe through the chord midpoint and puts the control on the curve", () => {
    const a = { x: 100, y: 100 }, e = { x: 400, y: 300 }, c = { x: 170, y: 250 };
    const g = doubleCurveGeom(a, e, c);
    expect(g.anchors).toHaveLength(4);
    expect(g.anchors[2]).toEqual(c);
    expect(g.anchors[3].x).toBeCloseTo(500 - c.x, 6);
    expect(g.anchors[3].y).toBeCloseTo(400 - c.y, 6);
    const mid = g.base[48];
    for (let i = 1; i < 48; i++) {
      expect(g.base[96 - i].x).toBeCloseTo(2 * mid.x - g.base[i].x, 6);
      expect(g.base[96 - i].y).toBeCloseTo(2 * mid.y - g.base[i].y, 6);
    }
    const near = Math.min(...g.base.slice(0, 49).map((p) => Math.hypot(p.x - c.x, p.y - c.y)));
    expect(near).toBeLessThan(4);
  });

  it("commits 3 stored points: start, end, control", () => {
    const d = finishPlacement("double-curve", [dp(1, 100), dp(9, 120), dp(3, 140)], null, { w: 800, h: 500 });
    expect(d?.points.map((p) => [p.time, p.price])).toEqual([[1, 100], [9, 120], [3, 140]]);
  });

  it("migrates an old 4-point cubic to the 3-point model", () => {
    const old = {
      id: "x", kind: "double-curve",
      points: [dp(0, 100), dp(3, 130), dp(6, 80), dp(9, 120)],
      style: {},
    } as unknown as Drawing;
    const d = migrateDrawing(old);
    expect(d.points).toHaveLength(3);
    expect(d.points[0]).toEqual(old.points[0]);
    expect(d.points[1]).toEqual(old.points[3]);
    expect(Number.isFinite(d.points[2]!.price)).toBe(true);
  });
});

describe("curve-fan (reference hand-built double curve)", () => {
  it("passes through start, inflection and end with horizontal tangents", () => {
    const a = { x: 50, y: 100 }, e = { x: 450, y: 120 }, c = { x: 260, y: 260 };
    const s = curveFanSamples([a, e, c]);
    expect(s).toHaveLength(81);
    expect(s[0]).toEqual(a);
    expect(s[40]).toEqual(c);
    expect(s[80]).toEqual(e);
    // flat approach at each stored point (slope is zero at t = 0, 0.5, 1)
    expect(Math.abs(s[4]!.y - a.y)).toBeLessThan(8);
    expect(Math.abs(s[36]!.y - c.y)).toBeLessThan(8);
    expect(Math.abs(s[44]!.y - c.y)).toBeLessThan(8);
    expect(Math.abs(s[76]!.y - e.y)).toBeLessThan(8);
  });

  it("commits 3 stored points: start, end, inflection", () => {
    const d = finishPlacement("curve-fan", [dp(1, 100), dp(9, 120), dp(3, 140)], null, { w: 800, h: 500 });
    expect(d?.points.map((p) => [p.time, p.price])).toEqual([[1, 100], [9, 120], [3, 140]]);
  });
});
