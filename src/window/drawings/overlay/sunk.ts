/*
 * Drawings painted on the chart canvas (behind a series): the painter handed
 * to the chart, which paints a drawing's scene in its pane's canvas.
 */
import { onCleanup } from "solid-js";
import type { Drawing } from "lightweight-charts-drawing/core/types";
import type { Pt } from "lightweight-charts-drawing/core/_shared";
import { sceneImage, sceneTable, sceneTextTool } from "lightweight-charts-drawing/core/scene/text-tools";
import { sceneOf } from "lightweight-charts-drawing/core/scene";
import { drawScene } from "lightweight-charts-drawing/runtime/scene-canvas";
import { screenPoints } from "lightweight-charts-drawing/core/interact/project";
import type { SunkPainter } from "../DrawingsOverlay";
import { FIB_LABEL_KINDS, fibLabelPill, labelText, withLabelPlaceholder } from "../label-anchor";
import { LINE_LABEL_KINDS } from "../settings/kind-config";
import { translate } from "../../../i18n/translator";
import { type Frame, type OverlayCx } from "./context";

/** What createSunk adds to the overlay context. */
export interface SunkApi {
  isSunk: (d: Drawing) => boolean;
  paintSunk: SunkPainter;
}

export function createSunk(cx: OverlayCx): SunkApi {
  const { anchorFillAt, notShown, props } = cx;

  /** The drawing as the canvas paints it: an EMPTY label being shown (or the
   *  label open in the editor) gets the placeholder / typed value injected
   *  invisibly, so the scene cuts the line behind it. A real text is drawn by
   *  the scene itself; while editing, the editor is the visible copy. Mirrors
   *  overlay/layers.tsx. */
  function withLabel(d: Drawing, pts: Pt[], f: Frame): Drawing {
    if (d.locked || cx.armedSpec()) return d;
    const lineKind = LINE_LABEL_KINDS.has(d.kind);
    const fibKind = FIB_LABEL_KINDS.has(d.kind);
    if (!lineKind && !fibKind) return d;
    const te = cx.textEdit();
    if (te && te.id !== d.id) return d;
    const editing = !!te && te.id === d.id && !!te.label;
    const hovered = cx.hoveredId() === d.id && cx.selIds().includes(d.id);
    if (!editing && !hovered) return d;
    if (editing) return withLabelPlaceholder(d, te!.level, te!.value || translate("Add text"));
    if (fibKind) {
      const hp = cx.hotPoint();
      if (hp?.id !== d.id) return d;
      const pill = fibLabelPill(d, pts, f.dims, f.coords, hp.y);
      return pill && !pill.text ? withLabelPlaceholder(d, pill.level, "+ " + translate("Add text")) : d;
    }
    return labelText(d) ? d : withLabelPlaceholder(d, undefined, "+ " + translate("Add text"));
  }

  // ── Drawings painted on the chart canvas ────────────────────────────────
  // A drawing behind a series (props.sunk) is painted by the chart in its
  // pane's canvas, at its place in the drawing order: same scene, without the
  // anchors (they stay in the overlay, in front).
  let sunkFont = "";
  const paintSunk: SunkPainter = (ctx, id, paneKey, onAsyncLoad) => {
    const base = props.drawings.find((x) => x.id === id);
    const pane = cx.frameByKey(paneKey);
    const f = base ? cx.drawFrame(base) : null;
    if (!base || !pane || !f || notShown(base)) return;
    const pts = screenPoints(f.coords, base, f.dims);
    if (!pts) return;
    const d = withLabel(base, pts, f);
    // Table and image: their plain scene (the snapshot image paints them).
    const scene = d.kind === "text"
      ? sceneTextTool(d, pts[0], false, false, f.coords)
      : d.kind === "table"
        ? sceneTable(d, pts[0], false, null)
        : d.kind === "image"
          ? sceneImage(d, pts[0], false)
          : sceneOf(d, pts, { w: f.dims.w, h: f.dims.h, coords: f.coords, selected: false, hovered: false });
    if (!sunkFont && cx.svg) sunkFont = getComputedStyle(cx.svg).fontFamily;
    ctx.save();
    // The drawing's frame inside this pane's canvas (an extended vertical
    // line is laid out over the whole chart).
    ctx.translate(0, f.top - pane.top);
    drawScene(ctx, scene, {
      fontFamily: sunkFont || "sans-serif",
      anchors: { fillAt: (y) => anchorFillAt(y + f.top), selected: false },
      onAsyncLoad,
    });
    ctx.restore();
  };
  props.onPainter?.(paintSunk);
  onCleanup(() => props.onPainter?.(null));
  const isSunk = (d: Drawing) => !!props.sunk?.has(d.id);

  return { isSunk, paintSunk };
}
