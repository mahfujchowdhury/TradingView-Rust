/*
 * The "+ Add text" pill of a line's on-line label (TV line tools): a faint
 * placeholder drawn where the label goes while the line is hovered or selected,
 * and the press on it that opens the inline editor writing `style.text`. The
 * geometry is the label's own (channelLabelGeom), so the pill sits exactly
 * where the typed text will. A label that already has text gets the same press
 * area (no second copy of the text) so a press re-opens its editor.
 */
import type { Pt } from "lightweight-charts-drawing/core/_shared";
import type { Coords } from "lightweight-charts-drawing/core/coords";
import type { Drawing } from "lightweight-charts-drawing/core/types";
import type { SceneItem } from "lightweight-charts-drawing/core/scene/types";
import { channelLabelGeom, labelBoxPolygon } from "lightweight-charts-drawing/core/scene/text";
import { trendLabelStyle } from "lightweight-charts-drawing/core/scene/lines";
import { labelOrDefault } from "lightweight-charts-drawing/core/labels";

/** The placeholder, as the reference app writes it (faint, at 60%). */
export const ADD_TEXT = "+ Add text";

/** Kinds whose label is the trend-line family one. shortcut: the horizontal /
 *  vertical lines and the channels keep their label in Settings, their label
 *  geometry differs; add them here with their own geometry when needed. */
const KINDS = new Set(["trend-line", "ray", "extended-line", "info-line", "arrow"]);

export type AddTextGeom = {
  /** Label anchor: the pill is rotated around it. */
  u: Pt;
  /** The text's start (local px), its rotation in degrees and the alignment. */
  x: number;
  top: number;
  angle: number;
  fs: number;
  anchor: "start" | "end" | "middle";
  /** The label box, rotated (overlay px): the pill's press area. */
  poly: Pt[];
  /** The same box unrotated: the pill's own rectangle. */
  box: { left: number; top: number; w: number; h: number };
};

/** The pill of drawing `d` at its screen points `pts`, or null (a kind
 *  without one, the label already has text, or a locked drawing). With
 *  `allowText` the geometry is that of the label `d` already has (or of the
 *  placeholder while it has none): the invisible press area used to re-open
 *  its editor. */
export function addTextGeom(d: Drawing, pts: Pt[], coords: Coords | null, allowText = false): AddTextGeom | null {
  if (!KINDS.has(d.kind) || d.locked || !pts[0] || !pts[1]) return null;
  const text = d.style.text ?? "";
  if (!allowText && text) return null;
  const label = text || labelOrDefault(coords, { id: "caption", text: ADD_TEXT });
  const s = trendLabelStyle({ ...d.style, text: label });
  const g = channelLabelGeom(pts[0], pts[1], pts[0], pts[1], s, (d.style.fontSize ?? 14) / 3);
  if (!g) return null;
  const poly = labelBoxPolygon(g.u, g.angle, g.lines, g.fs, g.lineH, g.padV, g.padH, g.vert, g.horz, !!s.bold, !!s.italic);
  // Corner 0 turned back around the anchor gives the unrotated box.
  const a = (g.angle * Math.PI) / 180;
  const dx = poly[0].x - g.u.x;
  const dy = poly[0].y - g.u.y;
  const left = g.u.x + dx * Math.cos(a) + dy * Math.sin(a);
  const top = g.u.y - dx * Math.sin(a) + dy * Math.cos(a);
  return {
    u: g.u, x: g.x, top: g.top, angle: g.angle, fs: g.fs, anchor: g.anchor, poly,
    box: { left, top, w: Math.hypot(poly[1].x - poly[0].x, poly[1].y - poly[0].y), h: Math.hypot(poly[3].x - poly[0].x, poly[3].y - poly[0].y) },
  };
}

/** The pill as scene items: the faint text, on a transparent fill so the pill
 *  takes the press like a painted shape (an unfilled text leaves the gaps
 *  between glyphs to the chart). A label that already has text gets just the
 *  transparent press area: the scene draws the text, and a press on it
 *  re-opens the inline editor. */
export function addTextPillItems(d: Drawing, pts: Pt[], coords: Coords | null): SceneItem[] {
  const at = addTextGeom(d, pts, coords, true);
  if (!at) return [];
  const s = d.style;
  const area: SceneItem = { t: "rect", x: at.box.left, y: at.box.top, w: at.box.w, h: at.box.h, fill: "transparent" };
  if (s.text) {
    return [{ t: "group", transform: `rotate(${at.angle} ${at.u.x} ${at.u.y})`, items: [area] }];
  }
  return [{
    t: "group",
    transform: `rotate(${at.angle} ${at.u.x} ${at.u.y})`,
    opacity: 0.6,
    items: [
      area,
      {
        t: "text", x: at.x, y: at.top, text: labelOrDefault(coords, { id: "caption", text: ADD_TEXT }),
        size: at.fs, fill: s.textColor ?? s.color, anchor: at.anchor, baseline: "hanging",
        weight: s.bold ? 700 : 400, fontStyle: s.italic ? "italic" : "normal",
      },
    ],
  }];
}

/** Point in a polygon (even-odd): the press on the pill. */
export function insidePoly(poly: Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
