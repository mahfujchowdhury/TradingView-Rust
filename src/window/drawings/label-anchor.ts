/*
 * The "+ Add text" label of a drawing that carries text: its anchor geometry.
 * Taken from the drawing's own scene, built once with a probe string and read
 * back, so the pill and its borderless editor land exactly where that kind
 * draws its text (every tool with a Text tab, not just the line family).
 */
import type { Drawing } from "lightweight-charts-drawing/core/types";
import type { Pt } from "lightweight-charts-drawing/core/_shared";
import type { Coords } from "lightweight-charts-drawing/core/coords";
import { sceneOf } from "lightweight-charts-drawing/core/scene";
import type { SceneItem } from "lightweight-charts-drawing/core/scene/types";
import { FIB_LEVEL_DEFAULTS } from "lightweight-charts-drawing/core/specs";
import { fibLevelGeom } from "lightweight-charts-drawing/core/kinds/fib-levels";
import { measureTextStyled } from "lightweight-charts-drawing/core/kinds/tv-text";
import { SHAPE_TEXT_KINDS, TEXT_ANNOTATION_KINDS, TEXT_KINDS } from "./settings/kind-config";

/** Tools with an editable text (the Settings Text tab): the pill adds it
 *  straight on the drawing. */
export const isLabelPillKind = (kind: string): boolean => TEXT_KINDS.has(kind);

/** Field the string lives in, as the Text tab reads it: the text-annotation
 *  and shape families keep it at the drawing's top level, everything else on
 *  the style. */
export function labelField(kind: string): "text" | "style.text" {
  return TEXT_ANNOTATION_KINDS.has(kind) || SHAPE_TEXT_KINDS.has(kind) ? "text" : "style.text";
}

/** The drawing's own text, as the pill and its editor show it. */
export function labelText(d: Drawing): string {
  return labelField(d.kind) === "text" ? d.text ?? "" : d.style.text ?? "";
}

export type LabelPill = {
  /** Rotation pivot in pane pixels (the label's anchor point). */
  pivot: Pt;
  /** Rotation in degrees around `pivot`. */
  angle: number;
  /** Text position in the unrotated space (pane pixels). */
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
  baseline: "hanging" | "central" | "middle";
  fs: number;
  color: string;
};

/** Text of the probe scene. Distinctive: nothing else draws this string. */
const PROBE = "+ Add text";

type Rot = { a: number; x: number; y: number };
type Found = { x: number; y: number; size: number; anchor?: string; baseline?: string; fill?: string; rot: Rot | null };
const ROTATE = /rotate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\)/;

/** The probe's text item and the rotate of the group holding it. */
function findProbe(items: readonly SceneItem[], rot: Rot | null): Found | null {
  for (const it of items) {
    if (it.t === "text" && it.text === PROBE) {
      return { x: it.x, y: it.y, size: it.size, anchor: it.anchor, baseline: it.baseline, fill: it.fill, rot };
    }
    if (it.t === "group") {
      const m = it.transform ? ROTATE.exec(it.transform) : null;
      const found = findProbe(it.items, m ? { a: Number(m[1]), x: Number(m[2]), y: Number(m[3]) } : rot);
      if (found) return found;
    }
  }
  return null;
}

/** Pill geometry from the probe item's text and the (optional) rotate group. */
function pillOf(d: Drawing, at: Found): LabelPill {
  return {
    pivot: at.rot ? { x: at.rot.x, y: at.rot.y } : { x: 0, y: 0 },
    angle: at.rot ? at.rot.a : 0,
    x: at.x,
    y: at.y,
    anchor: (at.anchor ?? "start") as LabelPill["anchor"],
    baseline: (at.baseline ?? "hanging") as LabelPill["baseline"],
    fs: at.size,
    color: at.fill ?? d.style.textColor ?? d.style.color,
  };
}

/** The probe's text anchor in the scene, or null when the scene draws none. */
function probeAnchor(d: Drawing, pts: Pt[], dims: { w: number; h: number }, coords: Coords | null): Found | null {
  let scene: SceneItem[];
  try {
    scene = sceneOf(d, pts, { w: dims.w, h: dims.h, coords, selected: true });
  } catch {
    return null;
  }
  return findProbe(scene, null);
}

/** The text control of a text-bearing drawing at the anchor its scene draws
 *  the string: its own `text` (click to edit it) or "" (empty: the caller
 *  shows "+ Add text"). Null for a kind without text or whose scene draws none
 *  for the probe. */
export function labelPill(d: Drawing, pts: Pt[], dims: { w: number; h: number }, coords: Coords | null): (LabelPill & { text: string }) | null {
  if (!isLabelPillKind(d.kind)) return null;
  const probe = labelField(d.kind) === "text"
    ? ({ ...d, text: PROBE } as Drawing)
    : ({ ...d, style: { ...d.style, text: PROBE } } as Drawing);
  const at = probeAnchor(probe, pts, dims, coords);
  return at ? { ...pillOf(d, at), text: labelText(d) } : null;
}

/** Fib tools whose levels each carry their own text: retracement /
 *  trend-based extension. */
export const FIB_LABEL_KINDS = new Set<string>(["fib-retracement", "trend-based-fib-extension"]);

/** The drawing with an empty label's "+ Add text" injected invisibly, so its
 *  scene cuts the line behind the text (TradingView). The visible pill itself
 *  is drawn by the overlay. `level` picks the fib level; `placeholder` is the
 *  pill's string, whose width sets the gap. */
export function withLabelPlaceholder(d: Drawing, level: number | undefined, placeholder: string): Drawing {
  if (FIB_LABEL_KINDS.has(d.kind)) {
    const levels = (d.style.levels ?? FIB_LEVEL_DEFAULTS).map((l, i) => (i === level ? { ...l, text: placeholder, textColor: "transparent" } : l));
    return { ...d, style: { ...d.style, levels } } as Drawing;
  }
  return { ...d, style: { ...d.style, text: placeholder, textColor: "transparent" } } as Drawing;
}

/** Geometry of the borderless label editor: the typed text sits where the
 *  scene draws the label (centred / end-aligned in the box) and rotates with
 *  it around the pill's pivot. */
export function labelEditorStyle(pill: LabelPill, pos: Pt, frameTop: number, value: string, bold = false, italic = false) {
  const fs = pill.fs;
  const w = Math.max(measureTextStyled(value || "Add text", fs, bold, italic) + 2, 40);
  const left = pos.x - (pill.anchor === "middle" ? w / 2 : pill.anchor === "end" ? w : 0);
  const top = pos.y - (pill.baseline === "central" || pill.baseline === "middle" ? fs / 2 : 0);
  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${w}px`,
    "font-size": `${fs}px`,
    "line-height": `${fs}px`,
    "font-weight": bold ? "700" : undefined,
    "font-style": italic ? "italic" : undefined,
    color: pill.color,
    // The box is at least 40px wide; align inside it so the text, not the
    // box, sits on the anchor.
    "text-align": pill.anchor === "middle" ? "center" : pill.anchor,
    transform: `rotate(${pill.angle}deg)`,
    "transform-origin": `${pill.pivot.x - left}px ${pill.pivot.y + frameTop - top}px`,
  } as const;
}

/** How near the pointer must be to a level line to offer its text (px). */
const FIB_PILL_REACH = 12;

/** The text control of the level under the pointer (the nearest visible
 *  level, within reach), anchored where that level's text draws. Its `text`
 *  is the level's own string: "+ Add text" (empty, drawn faint) when it has
 *  none, or the text itself (click to edit it), as TradingView does. `level`
 *  is the index in the drawing's own level list. */
export function fibLabelPill(
  d: Drawing,
  pts: Pt[],
  dims: { w: number; h: number },
  coords: Coords | null,
  pointerY: number,
): (LabelPill & { level: number; text: string }) | null {
  if (!FIB_LABEL_KINDS.has(d.kind)) return null;
  const g = fibLevelGeom(d, pts, dims.w, coords);
  if (!g) return null;
  const levels = d.style.levels ?? FIB_LEVEL_DEFAULTS;
  let hot = -1;
  let best = FIB_PILL_REACH;
  levels.forEach((l, i) => {
    if (!l.visible) return;
    const dist = Math.abs(pointerY - g.yOf(l.coeff));
    if (dist < best) { best = dist; hot = i; }
  });
  if (hot < 0) return null;
  const probe = { ...d, style: { ...d.style, levels: levels.map((l, i) => (i === hot ? { ...l, text: PROBE } : l)) } } as Drawing;
  const at = probeAnchor(probe, pts, dims, coords);
  return at ? { ...pillOf(d, at), level: hot, text: levels[hot].text ?? "" } : null;
}
