// Node environment: `labelPill` only needs a 2d-canvas probe to measure text,
// which falls back to an estimate when absent. Stub just that much.
(globalThis as { document?: unknown }).document = {
  createElement: () => ({ getContext: () => null }),
  body: {},
};

import { describe, expect, it } from "vitest";
import type { Drawing, DrawingKind } from "lightweight-charts-drawing/core/types";
import { defaultStyleFor } from "lightweight-charts-drawing/core/specs";
import { fibLabelPill, labelEditorStyle, labelField, labelPill, labelText, withLabelPlaceholder } from "../label-anchor";
import { sceneOf } from "lightweight-charts-drawing/core/scene";
import type { SceneItem } from "lightweight-charts-drawing/core/scene/types";

const at = (x: number, y: number) => ({ x, y });
const dims = { w: 800, h: 400 };

/** Every text item of a scene, groups flattened. */
const textsOf = (items: readonly SceneItem[]): Extract<SceneItem, { t: "text" }>[] =>
  items.flatMap((i) => (i.t === "group" ? textsOf(i.items) : i.t === "text" ? [i] : []));

const make = (kind: string, style: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Drawing =>
  ({
    id: "d1",
    kind,
    points: [{ time: 1, price: 1 }, { time: 2, price: 2 }],
    style: { ...defaultStyleFor(kind as DrawingKind), ...style },
    ...extra,
  }) as unknown as Drawing;

describe("labelPill", () => {
  it("places the pill where a line tool draws its label", () => {
    const p = labelPill(make("trend-line"), [at(100, 200), at(300, 100)], dims, null);
    expect(p).not.toBeNull();
    expect(p!.anchor).toBe("middle");
    expect(p!.baseline).toBe("hanging");
    expect(p!.x).toBeCloseTo(200);
    expect(p!.y).toBeGreaterThan(100);
    expect(p!.y).toBeLessThan(200);
    expect(p!.fs).toBeGreaterThan(0);
  });

  it("carries the drawing's own text so it can be edited", () => {
    expect(labelPill(make("trend-line"), [at(0, 0), at(10, 10)], dims, null)!.text).toBe("");
    const p = labelPill(make("trend-line", { text: "hi" }), [at(0, 0), at(10, 10)], dims, null);
    expect(p).not.toBeNull();
    expect(p!.text).toBe("hi");
  });

  it("covers a shape, whose text sits at the drawing's top level", () => {
    expect(labelField("rectangle")).toBe("text");
    const p = labelPill(make("rectangle"), [at(100, 100), at(200, 200)], dims, null);
    expect(p).not.toBeNull();
    expect(p!.x).toBeGreaterThanOrEqual(100);
    expect(p!.x).toBeLessThanOrEqual(200);
    expect(p!.y).toBeGreaterThanOrEqual(100);
    expect(p!.y).toBeLessThanOrEqual(200);
    expect(labelPill(make("rectangle", {}, { text: "x" }), [at(100, 100), at(200, 200)], dims, null)!.text).toBe("x");
  });

  it("covers an annotation (1-point text tool)", () => {
    const p = labelPill(make("text"), [at(150, 120)], dims, null);
    expect(p).not.toBeNull();
    expect(p!.fs).toBeGreaterThan(0);
  });

  it("reads back the field the pill writes", () => {
    expect(labelText(make("trend-line", { text: "t" }))).toBe("t");
    expect(labelText(make("note", {}, { text: "n" }))).toBe("n");
    expect(labelText(make("rectangle", {}, { text: "r" }))).toBe("r");
    expect(labelText(make("trend-line"))).toBe("");
  });

  it("is off for a tool with no text", () => {
    expect(labelPill(make("table"), [at(0, 0)], dims, null)).toBeNull();
  });
});

describe("labelEditorStyle", () => {
  it("puts the text, not the 40px box, on a centred anchor", () => {
    const p = labelPill(make("trend-line"), [at(100, 200), at(300, 100)], dims, null)!;
    const s = labelEditorStyle(p, { x: p.x, y: p.y }, 0, "l");
    expect(p.anchor).toBe("middle");
    expect(s["text-align"]).toBe("center");
    expect(parseFloat(s.left) + parseFloat(s.width) / 2).toBeCloseTo(p.x);
  });

  it("ends the text at an end anchor", () => {
    const p = labelPill(make("trend-line", { horzLabelsAlign: "right" }), [at(100, 200), at(300, 100)], dims, null)!;
    const s = labelEditorStyle(p, { x: p.x, y: p.y }, 0, "l");
    expect(p.anchor).toBe("end");
    expect(s["text-align"]).toBe("end");
    expect(parseFloat(s.left) + parseFloat(s.width)).toBeCloseTo(p.x);
  });

  it("shows the text in the drawing's bold / italic while editing", () => {
    const p = labelPill(make("trend-line", { bold: true, italic: true }), [at(100, 200), at(300, 100)], dims, null)!;
    const s = labelEditorStyle(p, { x: p.x, y: p.y }, 0, "hi", true, true);
    expect(s["font-weight"]).toBe("700");
    expect(s["font-style"]).toBe("italic");
    const plain = labelEditorStyle(p, { x: p.x, y: p.y }, 0, "hi");
    expect(plain["font-weight"]).toBeUndefined();
    expect(plain["font-style"]).toBeUndefined();
  });
});

describe("withLabelPlaceholder", () => {
  it("injects the empty label so the scene cuts the line behind it", () => {
    const d = make("trend-line", { vertLabelsAlign: "middle" });
    const scene = sceneOf(withLabelPlaceholder(d, undefined, "+ Add text"), [at(100, 200), at(300, 100)], { w: 400, h: 300, coords: null, selected: true });
    expect(scene.some((i) => i.t === "line" && !!i.clip)).toBe(true);
  });

  it("leaves a kind whose text is not on the line alone", () => {
    const d = make("trend-line");
    const scene = sceneOf(withLabelPlaceholder(d, undefined, "+ Add text"), [at(100, 200), at(300, 100)], { w: 400, h: 300, coords: null, selected: true });
    expect(scene.some((i) => i.t === "clip")).toBe(false);
  });
});

describe("fibLabelPill", () => {
  // p0 lower-left, p1 upper-right: coeff 0 sits at y=100 (p1), coeff 1 at
  // y=300 (p0), levels between.
  const pts = [at(100, 300), at(300, 100)];
  const fib = (style: Record<string, unknown> = {}): Drawing =>
    ({
      id: "f1",
      kind: "fib-retracement",
      points: [{ time: 1, price: 100 }, { time: 5, price: 200 }],
      style: { ...defaultStyleFor("fib-retracement"), ...style },
    }) as unknown as Drawing;

  it("offers the level under the pointer, at that level's text anchor", () => {
    const p = fibLabelPill(fib(), pts, dims, null, 100);
    expect(p).not.toBeNull();
    expect(p!.level).toBe(0);
    expect(p!.anchor).toBe("middle");
    expect(p!.x).toBeCloseTo(200, 0);
    expect(p!.text).toBe("");
  });

  it("stays off while the pointer is between levels", () => {
    expect(fibLabelPill(fib(), pts, dims, null, 123)).toBeNull();
  });

  it("carries the level's own text, to click and edit it", () => {
    const levels = defaultStyleFor("fib-retracement").levels!.map((l) => ({ ...l }));
    levels[0] = { ...levels[0], text: "hi" };
    const p = fibLabelPill(fib({ levels }), pts, dims, null, 100);
    expect(p).not.toBeNull();
    expect(p!.level).toBe(0);
    expect(p!.text).toBe("hi");
  });

  it("puts the level's text beside a centred value label, not over it", () => {
    const levels = defaultStyleFor("fib-retracement").levels!.map((l) => ({ ...l }));
    levels[0] = { ...levels[0], text: "hi" };
    const d = fib({ levels, horzLabelsAlign: "center" });
    const p = fibLabelPill(d, pts, dims, null, 100)!;
    expect(p.anchor).toBe("start");
    expect(p.x).toBeGreaterThan(200 + 4);
    // The committed label starts where the pill (the editor) does.
    const scene = sceneOf(d, pts, { w: dims.w, h: dims.h, coords: null, selected: true });
    const committed = textsOf(scene).find((t) => t.text === "hi")!;
    expect(committed.x).toBeCloseTo(p.x, 5);
    expect(committed.anchor).toBe(p.anchor);
  });

  it("is off for a non-fib kind", () => {
    expect(fibLabelPill(make("trend-line"), pts, dims, null, 100)).toBeNull();
  });
});
