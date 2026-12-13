// The "+ Add text" pill of a line's empty on-line label: its geometry is the label's (so the typed text lands
// where the pill was), it shows only for a hovered / selected line without text, and a press on it opens the
// inline editor that writes style.text.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot } from "solid-js";
import type { Coords } from "lightweight-charts-drawing/core/coords";
import type { Drawing } from "lightweight-charts-drawing/core/types";
import { defaultStyleFor } from "lightweight-charts-drawing/core/specs";
import { ADD_TEXT, addTextGeom, addTextPillItems, insidePoly } from "../add-text";
import { sceneOf } from "lightweight-charts-drawing/core/scene";
import { createSelection } from "../selection";
import { createTextEdit } from "../text-edit";
import type { Frame, OverlayCx } from "../context";

const W = 800;
const H = 500;
// Text measuring without a canvas: the label boxes keep the fallback width.
vi.stubGlobal("document", {
  createElement: () => ({ getContext: () => null }),
  addEventListener: () => {},
  removeEventListener: () => {},
});
vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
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
  timeAxis: () => ({ height: 28, width: W, fontSize: 12, fontFamily: "sans-serif" }),
  timeInfo: () => ({ timeZone: "UTC", intraday: false }),
  formatTime: () => "",
  pipSize: () => 0.01,
  visibleTimeRange: () => ({ from: 0, to: W }),
  indicatorValuesAt: () => [],
} as unknown as Coords;
const frame: Frame = { key: null, top: 0, dims: { w: W, h: H }, coords, clip: "c" };

/** A horizontal trend line from (100, 300) to (300, 300). */
const line = (style: Partial<Drawing["style"]> = {}, extra: Partial<Drawing> = {}) => ({
  id: "line",
  kind: "trend-line",
  points: [{ time: 100, price: H - 300 }, { time: 300, price: H - 300 }],
  style: { ...defaultStyleFor("trend-line"), ...style },
  ...extra,
}) as unknown as Drawing;
const PTS = [{ x: 100, y: 300 }, { x: 300, y: 300 }];
/** The label editor's render spot for `line()` (the press fills it from the pill). */
const LABEL = { angle: 0, dx: 0, dy: -14, fs: 14, anchor: "middle" as const, color: "#2962ff", bold: false, italic: false };

let dispose: (() => void) | null = null;
afterEach(() => {
  dispose?.();
  dispose = null;
});

describe("the pill's geometry", () => {
  it("is the label's box, above the middle of the line", () => {
    const at = addTextGeom(line(), PTS, coords);
    expect(at).not.toBeNull();
    expect(at!.poly).toHaveLength(4);
    // The box sits on the line's middle, above it (Bottom alignment).
    expect(insidePoly(at!.poly, { x: 200, y: 290 })).toBe(true);
    expect(insidePoly(at!.poly, { x: 200, y: 302 })).toBe(false);
    expect(insidePoly(at!.poly, { x: 50, y: 290 })).toBe(false);
  });

  it("is not shown once the label has text, on a locked line, or on a kind without a line label", () => {
    expect(addTextGeom(line({ text: "Breakout" }), PTS, coords)).toBeNull();
    expect(addTextGeom(line({ text: "  " }), PTS, coords)).toBeNull();
    expect(addTextGeom(line({}, { locked: true }), PTS, coords)).toBeNull();
    const rect = { ...line(), kind: "rectangle" } as unknown as Drawing;
    expect(addTextGeom(rect, PTS, coords)).toBeNull();
  });

  it("draws the faint placeholder, on a press area (a transparent fill) the hit tests do not see", () => {
    const items = addTextPillItems(line(), PTS, coords);
    expect(items).toHaveLength(1);
    const g = items[0];
    if (g.t !== "group") throw new Error("a group");
    expect(g.opacity).toBe(0.6);
    expect(g.items[0]).toMatchObject({ t: "rect", fill: "transparent" });
    expect(g.items[1]).toMatchObject({ t: "text", text: ADD_TEXT });
  });

  it("keeps only a press area on a label that already has text (so it can be edited again)", () => {
    const d = line({ text: "Breakout" });
    // The pill geometry still exists when the text is allowed; it is the label's own box.
    const at = addTextGeom(d, PTS, coords, true);
    expect(at).not.toBeNull();
    expect(insidePoly(at!.poly, { x: 200, y: 290 })).toBe(true);
    const g = addTextPillItems(d, PTS, coords)[0];
    if (g.t !== "group") throw new Error("a group");
    // No second copy of the text: the scene draws it; the group is press-only.
    expect(g.items).toHaveLength(1);
    expect(g.items[0]).toMatchObject({ t: "rect", fill: "transparent" });
  });
});

describe("the line behind the placeholder", () => {
  it("is cut behind a centred placeholder, so it never strikes through the text", () => {
    const middle = line({ vertLabelsAlign: "middle" });
    const withPill = sceneOf(middle, PTS, { w: W, h: H, coords, selected: true, placeholder: ADD_TEXT });
    const clips = withPill.filter((it) => it.t === "clip");
    expect(clips).toHaveLength(1);
    // The cut is the pill's box: its anchor is in the middle of the line.
    expect(insidePoly(clips[0].polys[0], { x: 200, y: 300 })).toBe(true);
    // No placeholder (not hovered / selected) and Bottom alignment keep the
    // line whole.
    expect(sceneOf(middle, PTS, { w: W, h: H, coords, selected: true }).some((it) => it.t === "clip")).toBe(false);
    expect(sceneOf(line(), PTS, { w: W, h: H, coords, selected: true, placeholder: ADD_TEXT }).some((it) => it.t === "clip")).toBe(false);
  });
});

describe("the press on the pill", () => {
  function setup() {
    const d = line();
    const setTextEdit = vi.fn();
    const props = {
      drawings: [d],
      selectedIds: [] as string[],
      selectedId: null,
      setSelectedId: vi.fn(),
      onUpdate: vi.fn(),
      onRemove: vi.fn(),
      onToggleSelect: vi.fn(),
      onClone: vi.fn(),
      onDisarm: vi.fn(),
      stayMode: false,
    };
    const svg = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
      contains: () => true,
    };
    const cx = {
      props,
      armedSpec: () => null,
      cmode: () => "cross",
      hoveredId: () => "line",
      intervalHidden: () => false,
      notShown: () => false,
      drawFrame: () => frame,
      toLocal: (p: { x: number; y: number }, f: Frame) => ({ x: p.x, y: p.y - f.top }),
      size: () => ({ w: W, h: H }),
      svg,
      setCursor: vi.fn(),
      setMenu: vi.fn(),
      setTextEdit,
      shiftDown: () => false,
      frameByKey: () => null,
      placeNew: vi.fn(),
    } as unknown as OverlayCx;
    let selection!: ReturnType<typeof createSelection>;
    let edit!: ReturnType<typeof createTextEdit>;
    createRoot((disposeRoot) => {
      dispose = disposeRoot;
      selection = createSelection(cx);
      edit = createTextEdit(cx);
    });
    // The overlay attaches the text-edit part to its context (context.ts).
    Object.assign(cx, { textEdit: edit.textEdit });
    return { selection, edit, props, setTextEdit };
  }

  const down = (at: { x: number; y: number }) => ({
    clientX: at.x, clientY: at.y, button: 0, buttons: 0, pointerType: "mouse", target: null, ctrlKey: false, metaKey: false,
    stopPropagation: vi.fn(), preventDefault: vi.fn(),
  }) as unknown as PointerEvent;

  it("opens the inline editor for the label instead of grabbing the line", () => {
    const { selection, props, setTextEdit } = setup();
    selection.onSelectionPointerDown(down({ x: 200, y: 290 }));
    expect(props.setSelectedId).toHaveBeenCalledWith("line");
    const te = setTextEdit.mock.calls[0][0];
    expect(te).toMatchObject({ mode: "edit", id: "line", value: "" });
    // The editor lies on the label: its anchor and the text's spot from it.
    const at = addTextGeom(line(), PTS, coords)!;
    expect(te.pos).toEqual({ x: at.u.x, y: at.u.y });
    expect(te.label).toMatchObject({ angle: at.angle, dx: at.x - at.u.x, dy: at.top - at.u.y, anchor: at.anchor });
  });

  it("re-opens the editor on a second press over the label that already has text", () => {
    const { selection, props, setTextEdit } = setup();
    props.drawings[0].style.text = "Breakout";
    selection.onSelectionPointerDown(down({ x: 200, y: 290 }));
    const te = setTextEdit.mock.calls[0][0];
    expect(te).toMatchObject({ mode: "edit", id: "line", value: "Breakout" });
  });

  it("keeps the editor already open on that label", () => {
    const { selection, edit, setTextEdit } = setup();
    edit.setTextEdit({ mode: "edit", label: LABEL, id: "line", kind: "trend-line", points: [], pos: { x: 0, y: 0 }, value: "Break" });
    setTextEdit.mockClear();
    selection.onSelectionPointerDown(down({ x: 200, y: 290 }));
    expect(setTextEdit).not.toHaveBeenCalled();
    expect(edit.textEdit()?.value).toBe("Break");
  });

  it("commits the typed text into style.text; an empty value removes it", () => {
    const { edit, props } = setup();
    edit.setTextEdit({ mode: "edit", label: LABEL, id: "line", kind: "trend-line", points: [], pos: { x: 0, y: 0 }, value: "Breakout" });
    edit.commitTextEdit();
    expect(props.onUpdate.mock.calls[0][0].style.text).toBe("Breakout");

    props.drawings[0].style.text = "Old";
    edit.setTextEdit({ mode: "edit", label: LABEL, id: "line", kind: "trend-line", points: [], pos: { x: 0, y: 0 }, value: "" });
    edit.commitTextEdit();
    expect("text" in props.onUpdate.mock.calls[1][0].style).toBe(false);
  });
});
