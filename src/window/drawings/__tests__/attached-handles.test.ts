import { describe, expect, it } from "vitest";
import type { Coords } from "lightweight-charts-drawing/core/coords";
import type { DataPoint, Drawing } from "lightweight-charts-drawing/core/types";
import { defaultStyleFor } from "lightweight-charts-drawing/core/specs";
import { sceneOf } from "lightweight-charts-drawing/core/scene";
import { hitTestKind } from "lightweight-charts-drawing/core/kinds/hit-tests";
import { applyDrag } from "lightweight-charts-drawing/core/interact/drag";
import { arcAnchors, drawingAnchors, flatTopBottomAnchors, radialAnchors, timeCycleAnchors } from "lightweight-charts-drawing/core/kinds/anchors";
import type { DragState } from "lightweight-charts-drawing/core/interact/drag";
import type { Pt } from "lightweight-charts-drawing/core/_shared";

const H = 800;
/** Screen (x, y) -> data (time = x, price = H - y). */
const coords = {
  priceToY: (p: number) => H - p,
  yToPrice: (y: number) => H - y,
  isLog: () => false,
  timeToX: (t: number) => t,
  xToTime: (x: number) => x,
  barAt: () => null,
  timeToBarIndex: (t: number) => t,
  barIndexToTime: (i: number) => i,
  bars: () => [],
  pipSize: () => 0.01,
  indicatorValuesAt: () => [],
} as unknown as Coords;

const dp = (p: Pt) => ({ time: p.x, price: H - p.y }) as unknown as DataPoint;

function drawing(kind: string, pts: Pt[]): Drawing {
  return { id: kind, kind, points: pts.map(dp), style: { ...defaultStyleFor(kind as never) } } as unknown as Drawing;
}

function drag(d: Drawing, screen: Pt[], idx: number, cursor: Pt): Drawing {
  const state: DragState = {
    id: d.id,
    start: d,
    startCursor: screen[idx],
    startScreen: screen,
    mode: { hit: "handle", handleIndex: idx },
    active: true,
  };
  const out = applyDrag(state, cursor, coords, (p) => p);
  expect(out).not.toBeNull();
  return out!;
}

const anchorsOf = (d: Drawing, pts: Pt[]): Pt[] => {
  const scene = sceneOf(d, pts, { w: 800, h: 800, coords: null, selected: true });
  const a = scene.find((it) => it.t === "anchors");
  return a && a.t === "anchors" ? a.pts : [];
};

const close = (a: Pt, b: Pt) => {
  expect(a.x).toBeCloseTo(b.x, 4);
  expect(a.y).toBeCloseTo(b.y, 4);
};

describe("derived-geometry handles stay on the drawn shape", () => {
  const wedgePts: Pt[] = [{ x: 100, y: 300 }, { x: 300, y: 300 }, { x: 100, y: 700 }];
  const wedgeAnchor: Pt = { x: 100, y: 500 };

  it("fib wedge / sector: third handle sits on the clamped second edge and rotates at its radius", () => {
    for (const kind of ["fib-wedge", "sector"]) {
      const d = drawing(kind, wedgePts);
      close(radialAnchors(wedgePts)[2]!, wedgeAnchor);
      close(anchorsOf(d, wedgePts)[2]!, wedgeAnchor);
      expect(hitTestKind(d, wedgePts, wedgeAnchor, 800, 800, null, true)).toEqual({ hit: "handle", handleIndex: 2 });
      expect(hitTestKind(d, wedgePts, wedgePts[2]!, 800, 800, null, true)?.hit).not.toBe("handle");
      const moved = drag(d, wedgePts, 2, { x: 300, y: 700 });
      const p = anchorsOf(moved, moved.points.map((q) => ({ x: Number(q.time), y: H - q.price })));
      expect(Math.hypot(p[2]!.x - 100, p[2]!.y - 300)).toBeCloseTo(200, 3);
      expect(p[2]!.x).toBeGreaterThan(100);
      expect(p[2]!.y).toBeGreaterThan(300);
    }
  });

  const cyclePts: Pt[] = [{ x: 100, y: 300 }, { x: 250, y: 450 }];
  const cycleAnchor: Pt = { x: 250, y: 300 };

  it("time cycles: second handle sits on the baseline and moves horizontally only", () => {
    const d = drawing("time-cycles", cyclePts);
    close(timeCycleAnchors(cyclePts)[1]!, cycleAnchor);
    close(anchorsOf(d, cyclePts)[1]!, cycleAnchor);
    expect(hitTestKind(d, cyclePts, cycleAnchor, 800, 800, null, true)).toEqual({ hit: "handle", handleIndex: 1 });
    expect(hitTestKind(d, cyclePts, cyclePts[1]!, 800, 800, null, true)?.hit).not.toBe("handle");
    const moved = drag(d, cyclePts, 1, { x: 350, y: 600 });
    expect(moved.points[1]!.time).toBe(350);
    expect(moved.points[1]!.price).toBe(moved.points[0]!.price);
    const moved0 = drag(d, cyclePts, 0, { x: 120, y: 200 });
    expect(moved0.points[1]!.price).toBe(moved0.points[0]!.price);
  });

  const flatPts: Pt[] = [{ x: 100, y: 300 }, { x: 300, y: 400 }, { x: 150, y: 600 }];
  const flatLeft: Pt = { x: 100, y: 600 };
  const flatRight: Pt = { x: 300, y: 600 };

  it("flat top/bottom: four corner handles, both flat-line handles edit its price only", () => {
    const d = drawing("flat-top-bottom", flatPts);
    const expected = [flatPts[0], flatPts[1], flatLeft, flatRight];
    const anchors = flatTopBottomAnchors(flatPts);
    expect(anchors).toHaveLength(4);
    anchors.forEach((p, i) => close(p, expected[i]!));
    const drawn = anchorsOf(d, flatPts);
    expect(drawn).toHaveLength(4);
    drawn.forEach((p, i) => close(p, expected[i]!));
    expect(hitTestKind(d, flatPts, flatLeft, 800, 800, null, true)).toEqual({ hit: "handle", handleIndex: 2 });
    expect(hitTestKind(d, flatPts, flatRight, 800, 800, null, true)).toEqual({ hit: "handle", handleIndex: 3 });
    expect(hitTestKind(d, flatPts, flatPts[2], 800, 800, null, true)?.hit).not.toBe("handle");
    for (const idx of [2, 3]) {
      const moved = drag(d, flatPts, idx, { x: 500, y: 250 });
      expect(moved.points[2]!.time).toBe(150);
      expect(moved.points[2]!.price).toBe(H - 250);
      close(anchorsOf(moved, moved.points.map((q) => ({ x: Number(q.time), y: H - q.price })))[idx]!, { x: idx === 2 ? 100 : 300, y: 250 });
    }
  });

  const arcPts: Pt[] = [{ x: 100, y: 300 }, { x: 300, y: 300 }, { x: 150, y: 200 }];
  const arcAnchor: Pt = { x: 200, y: 200 };

  it("arc: third handle sits on the arc apex and bends the arc only", () => {
    const d = drawing("arc", arcPts);
    close(arcAnchors(arcPts)[2]!, arcAnchor);
    close(anchorsOf(d, arcPts)[2]!, arcAnchor);
    expect(hitTestKind(d, arcPts, arcAnchor, 800, 800, null, true)).toEqual({ hit: "handle", handleIndex: 2 });
    expect(hitTestKind(d, arcPts, arcPts[2]!, 800, 800, null, true)?.hit).not.toBe("handle");
    const moved = drag(d, arcPts, 2, { x: 400, y: 150 });
    const screen = moved.points.map((q) => ({ x: Number(q.time), y: H - q.price }));
    const a = drawingAnchors("arc", screen);
    close(a[2]!, { x: 200, y: 150 });
    expect(moved.points[2]!.time).toBe(200);
  });
});
