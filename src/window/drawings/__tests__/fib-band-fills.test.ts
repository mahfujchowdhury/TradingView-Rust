import { describe, expect, it } from "vitest";
import type { Drawing } from "lightweight-charts-drawing/core/types";
import { defaultStyleFor } from "lightweight-charts-drawing/core/specs";
import { sceneOf } from "lightweight-charts-drawing/core/scene";
import type { Pt } from "lightweight-charts-drawing/core/_shared";

function drawing(kind: "fib-wedge" | "fib-speed-resistance-arcs"): Drawing {
  const n = kind === "fib-wedge" ? 3 : 2;
  return {
    id: kind,
    kind,
    points: Array.from({ length: n }, (_, i) => ({ time: i + 1, price: 100 })),
    style: { ...defaultStyleFor(kind), fillBackground: true, transparency: 80, showCoeffs: false },
  } as unknown as Drawing;
}

const pts: Pt[] = [{ x: 100, y: 300 }, { x: 300, y: 300 }, { x: 100, y: 500 }];

describe("fib band fills include the innermost band", () => {
  it("fib wedge fills apex → first level with the first level colour", () => {
    const kind = "fib-wedge";
    const d = drawing(kind);
    const scene = sceneOf(d, pts, { w: 800, h: 800, coords: null, selected: false });
    const fills = scene.filter((it) => it.t === "polygon");
    const visible = d.style.levels!.filter((l) => l.visible);
    expect(fills).toHaveLength(visible.length);
    const first = fills[0]!;
    expect(first.t === "polygon" && first.fill).toBe(visible[0]!.color);
    expect(first.t === "polygon" && first.pts[0]).toEqual(pts[0]);
  });

  it("fib speed resistance arcs fill the centre half-disc with the first level colour", () => {
    const kind = "fib-speed-resistance-arcs";
    const d = drawing(kind);
    const scene = sceneOf(d, pts, { w: 800, h: 800, coords: null, selected: false });
    const fills = scene.filter((it) => it.t === "path" && it.fill && it.fill !== "none");
    const visible = d.style.levels!.filter((l) => l.visible);
    expect(fills).toHaveLength(visible.length);
    const first = fills[0]!;
    expect(first.t === "path" && first.fill).toBe(visible[0]!.color);
    // No inner arc: the first band is filled from the centre out.
    expect(first.t === "path" && (first.d.match(/ A /g) ?? []).length).toBe(1);
  });
});
