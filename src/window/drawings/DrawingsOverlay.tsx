/*
 * DrawingsOverlay — SVG layer above the lightweight-charts canvas.
 *
 * Feature 5b: 2-click placement (trend-line, rectangle), click-to-select,
 * Escape-to-cancel cascade, Delete-to-remove.
 * Feature 5c: drag-to-edit (body translates all points; handle moves one
 *   point for line/triangle kinds, or remaps a bbox corner for rectangle/
 *   circle/date-and-price-range), per-symbol persistence, and 12 new
 *   drawing kinds.
 *
 * Pointer-events strategy:
 *   • Outer <svg> is pointer-events: none by default so chart pan/zoom
 *     continues to work untouched. While armed for a tool the SVG flips
 *     to pointer-events: auto so it captures placement clicks.
 *   • Per-drawing <g>s opt back in via pointer-events: visiblePainted
 *     (SVG default), so clicks on painted areas (incl. transparent-but-
 *     stroked hit lines) select / start-drag the drawing even when not
 *     armed. Over a fill only, a mouse press goes to the chart (pans):
 *     the drawings stop taking the pointer (selection.ts fillPassThrough).
 *
 * Parts: this file owns the pointer state and the outer <svg>; the rest
 * lives in overlay/* (panes, placement, selection and drags, text editor,
 * tables, images, region tools, demonstration cursor, price pills, scale
 * marks, popups, render dispatch), each created with the shared context
 * (overlay/context.ts) where its code sat in this component, so effects,
 * listeners and cleanups keep their order. Per-kind hit-tests
 * and pure geometry helpers live in kinds/hit-tests.ts and _shared.ts.
 */
import { createEffect, createSignal, For, on, Show } from "solid-js";
import { findOverlaySpec } from "lightweight-charts-drawing/core/specs";
import { isVisibleOnInterval, type DataPoint, type Drawing } from "lightweight-charts-drawing/core/types";
import type { Pt } from "lightweight-charts-drawing/core/_shared";
import type { PlaceAtCursorDetail } from "../../data/app-events";
import type { DragState } from "lightweight-charts-drawing/core/interact/drag";
import { cursorForMode } from "./cursors";
import type { CursorMode } from "../../data/drawing-toolbar";
import { setLineToolHint } from "../../data/hints";
import { eventPoint, mixHex } from "./overlay/helpers";
import { attach, type OverlayCore, type OverlayCx, type OverlayProps } from "./overlay/context";
import { createTables } from "./overlay/table";
import { createImages } from "./overlay/image";
import { createRegionTools } from "./overlay/region-tools";
import { createDemonstration } from "./overlay/demonstration";
import { createFrames } from "./overlay/frames";
import { createSunk } from "./overlay/sunk";
import { FIB_LABEL_KINDS } from "./label-anchor";
import { createPlacement } from "./overlay/placement";
import { createTextEdit } from "./overlay/text-edit";
import { createSelection } from "./overlay/selection";
import { createWindowEvents } from "./overlay/window-events";
import { createPriceLines } from "./overlay/price-lines";
import { createScaleMarks } from "./overlay/scale-marks";
import { createPopups } from "./overlay/popups";
import { createLayers } from "./overlay/layers";

/** Paints drawing `id` on the canvas of the pane `paneKey` (context in CSS
 *  px, origin at the pane's top-left). `onAsyncLoad`: an image of the
 *  drawing finished loading (paint again). */
export type SunkPainter = (ctx: CanvasRenderingContext2D, id: string, paneKey: string | null, onAsyncLoad?: () => void) => void;

/** Kinds that stay in the overlay, in front of every series: they are drawn by
 *  components (table, image) or their scene has parts only the overlay paints
 *  (the long/short position's Target/Stop/PnL stats labels, which the sunk
 *  canvas painter never gets — it builds the scene with `selected: false`). */
export const NEVER_SUNK_KINDS: ReadonlySet<string> = new Set(["table", "image", "long-position", "short-position"]);

export { PLACE_AT_CURSOR_EVENT } from "./overlay/window-events";
export type { PlaceAtCursorDetail };
export { renderKind } from "./overlay/render";

export function DrawingsOverlay(props: OverlayProps) {
  let svg!: SVGSVGElement;
  const [pending, setPending] = createSignal<DataPoint[]>([]);
  const [cursor, setCursor] = createSignal<Pt | null>(null);
  const [drag, setDrag] = createSignal<DragState | null>(null);
  const [size, setSize] = createSignal<{ w: number; h: number }>({ w: 0, h: 0 });
  /** Chart background at pane y (gradient-aware) for the anchor fill. */
  const anchorFillAt = (y: number): string => {
    const bg = props.anchorBg;
    if (!bg) return "#0f0f0f";
    if (!bg.gradient) return bg.top;
    const h = size().h;
    return mixHex(bg.top, bg.bottom, h > 0 ? Math.max(0, Math.min(1, y / h)) : 0);
  };
  // Held modifiers that temporarily override the persisted magnet:
  //   Shift    → magnet off once a tool is being created (after its first
  //              point) or an anchor is dragged; it
  //              also drives the per-tool Shift constraints (lib interact/shift).
  //   Ctrl/Cmd → invert magnet: off→Strong, on→off.
  // Window-level so a press registers even when the pointer is over the canvas;
  // a window blur resets both so a missed key-up can't stick.
  const [shiftDown, setShiftDown] = createSignal(false);
  const [ctrlDown, setCtrlDown] = createSignal(false);
  /** Open context menu state — viewport coords + the drawing it targets. */
  const [menu, setMenu] = createSignal<{ drawing: Drawing; pos: { x: number; y: number } } | null>(null);

  const armedSpec = () => findOverlaySpec(props.armedTool);
  const cmode = (): CursorMode => props.cursorMode ?? "cross";
  // Drawing under the pointer (a hovered drawing shows its anchors before any
  // click). Driven by per-<g> pointer enter/leave — no extra hit-test pass.
  const [hoveredId, setHoveredId] = createSignal<string | null>(null);
  // Pane-local pointer y over the hovered drawing (fib level pill + its gap).
  const [hotPoint, setHotPoint] = createSignal<{ id: string; y: number } | null>(null);
  /** Hidden flag OR filtered out by the per-interval Visibility matrix. */
  const notShown = (d: Drawing) =>
    !!d.hidden || !isVisibleOnInterval(d.visibility, props.interval);
  // Hidden specifically by the per-interval Visibility matrix (not the Hide
  // toggle). The selection path uses this so a drawing filtered off the current
  // interval drops its floating toolbar and can't be Delete'd / nudged blind —
  // while a Hide-toggled drawing keeps its toolbar so it can still be un-hidden.
  const intervalHidden = (d: Drawing) =>
    !isVisibleOnInterval(d.visibility, props.interval);
  // True while the eraser button is held — drives the erase-on-sweep in onMove.
  let erasing = false;

  // Shared context of this overlay's parts (overlay/*.ts): live accessors of
  // the state above; each part adds its functions when it is created.
  const cx = {
    props,
    get anchorFillAt() { return anchorFillAt; },
    get armedSpec() { return armedSpec; },
    get cmode() { return cmode; },
    get ctrlDown() { return ctrlDown; },
    get cursor() { return cursor; },
    get drag() { return drag; },
    get erasing() { return erasing; }, set erasing(v: OverlayCore["erasing"]) { erasing = v; },
    get hoveredId() { return hoveredId; },
    get hotPoint() { return hotPoint; },
    get intervalHidden() { return intervalHidden; },
    get menu() { return menu; },
    get notShown() { return notShown; },
    get pending() { return pending; },
    get setCtrlDown() { return setCtrlDown; },
    get setCursor() { return setCursor; },
    get setDrag() { return setDrag; },
    get setHoveredId() { return setHoveredId; },
    get setHotPoint() { return setHotPoint; },
    get setMenu() { return setMenu; },
    get setPending() { return setPending; },
    get setShiftDown() { return setShiftDown; },
    get setSize() { return setSize; },
    get shiftDown() { return shiftDown; },
    get size() { return size; },
    get svg() { return svg; },
  } as OverlayCx;

  // Table cell editing and cell operations (overlay/table.tsx).
  const { TableCellEditor } = attach(cx, createTables(cx));
  // Image tool dialog, image paste, failed images (overlay/image.tsx).
  const { ImageDialogHost } = attach(cx, createImages(cx));
  // Region tools: Measure / Zoom in (overlay/region-tools.tsx).
  const { onMeasureClick, regionElement, regionTool, startRegion } = attach(cx, createRegionTools(cx));
  // Demonstration cursor + Alt highlighter (overlay/demonstration.tsx).
  const { demoCursorElement, highlighterElement } = attach(cx, createDemonstration(cx));
  // Overlay size, drawing area and drawing panes (overlay/frames.ts).
  const { chartDims, frameByKey, frames, paneClipId } = attach(cx, createFrames(cx));
  // Drawings painted on the chart canvas (overlay/sunk.ts).
  attach(cx, createSunk(cx));
  // Placement, magnet, preview and crosshair (overlay/placement.tsx).
  const { crosshairElement, finalizeVariableLength, onPlacementClick, placeKey, previewElement, setPlaceKey, startFreehand } = attach(cx, createPlacement(cx));
  // Inline text editor (overlay/text-edit.tsx).
  const { TextEditor, setTextEdit, textAnchorScreen, textEdit, commitTextEdit } = attach(cx, createTextEdit(cx));
  // Hit test, selection, drags, eraser, context menu (overlay/selection.ts).
  const { eraseAt, fillPassThrough, hitTopmost, onContextMenu, onMove, onSelectionPointerDown, touchPress } = attach(cx, createSelection(cx));
  // Window-wide keys, paste, nudge, click-outside, place-at-cursor and the
  // held modifiers, on mount (overlay/window-events.ts).
  attach(cx, createWindowEvents(cx));

  // A sunk drawing's line gap follows hover / selection / the fib level under
  // the pointer (the reference repaints its primitive on refresh). The key is
  // a string so a pointer move that changes nothing does not repaint.
  const repaintKey = () => {
    const hp = hotPoint();
    const d = hp && props.drawings.find((x) => x.id === hp.id);
    const fibY = d && FIB_LABEL_KINDS.has(d.kind) ? Math.round(hp!.y) : null;
    const te = textEdit();
    return `${hoveredId()}|${(props.selectedIds ?? []).join(",")}|${te?.id ?? ""}|${te?.level ?? ""}|${te?.value ?? ""}|${fibY ?? ""}`;
  };
  createEffect(on(repaintKey, () => props.repaint?.(), { defer: true }));

  // A tool change hides the line-tool event hint (not dismissed).
  createEffect(on(() => [props.armedTool, cmode()], () => setLineToolHint(null), { defer: true }));

  // Reset rubber-band when armedTool clears (e.g. switching tools mid-place).
  createEffect(() => {
    if (!armedSpec()) {
      setPending([]);
      setCursor(null);
    }
  });
  createEffect(() => {
    if (pending().length === 0) setPlaceKey(null);
  });

  // Right-axis price pills (overlay/price-lines.ts).
  attach(cx, createPriceLines(cx));
  // Points on the price / time scales (overlay/scale-marks.tsx).
  const { scaleMarksElement } = attach(cx, createScaleMarks(cx));
  // Floating toolbar, context menu, Settings dialog (overlay/popups.tsx).
  const { DrawingPopups, openSettings } = attach(cx, createPopups(cx));
  // Drawings, alert marks and axis parts of the SVG (overlay/layers.tsx).
  const { AlertMarks, AxisParts, DrawingLayer } = attach(cx, createLayers(cx));

  function svgCursor(): string | undefined {
    // While armed we draw full-pane dashed guide lines (above); the OS crosshair
    // (+) stays visible at the pointer so there's always a cross marker where the
    // mouse is — even when magnet pulls the horizontal guide line off to the
    // nearest OHLC level (the guide line sticks to the bar, the + tracks the
    // cursor).
    if (armedSpec()) return "crosshair";
    // Region tools (measure / zoom) keep the OS crosshair while dragging a box.
    if (regionTool()) return "crosshair";
    const d = drag();
    if (d && d.active) {
      return d.mode.hit === "handle" ? "grabbing" : "move";
    }
    // Capturing cursor mode (the only one where the overlay's own cursor
    // shows): the eraser glyph.
    const mode = cmode();
    if (mode === "eraser") return cursorForMode(mode, false);
    return undefined;
  }

  // The overlay swallowing a wheel must forward it to the chart beneath, so it
  // stays scrollable/zoomable: while a tool is armed (whole pane captured for
  // placement clicks), and while a placed drawing takes the pointer (its
  // <g class="ot-drawing-hit"> is pointer-events:visiblePainted even when idle),
  // and in the eraser / region modes (svg root pointer-events:auto). Since this
  // listener is on the svg, receiving a wheel means the overlay was the target;
  // over empty space while idle the svg is pointer-events:none and the chart
  // gets the wheel directly, so there is nothing to forward.
  function forwardWheel(e: WheelEvent) {
    const beneath = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el !== svg && !svg.contains(el));
    if (!beneath) return;
    e.preventDefault();
    beneath.dispatchEvent(new WheelEvent("wheel", {
      deltaX: e.deltaX,
      deltaY: e.deltaY,
      deltaZ: e.deltaZ,
      deltaMode: e.deltaMode,
      clientX: e.clientX,
      clientY: e.clientY,
      // The chart's wheel reads Shift (horizontal move) and Ctrl (focused zoom).
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      bubbles: true,
      cancelable: true,
    }));
  }

  /** The menu of the right click that left a tool: the overlay no longer
   *  takes the pointer, so the release would open the chart's menu. */
  function swallowNextContextMenu() {
    const swallow = (ev: Event) => {
      ev.preventDefault();
      ev.stopPropagation();
      stop();
    };
    const stop = () => {
      window.removeEventListener("contextmenu", swallow, true);
      window.removeEventListener("pointerdown", stop, true);
    };
    window.addEventListener("contextmenu", swallow, true);
    window.addEventListener("pointerdown", stop, true);
  }

  return (
    <>
    {/* The drawings' own text is drawn in the interface language (formatLabel); the text the user typed is not translated. */}
    <svg
      ref={svg}
      data-no-translate
      width="100%"
      height="100%"
      class="ot-drawings-layer"
      classList={{ "ot-drawings-pass": fillPassThrough() }}
      style={{
        left: `${props.leftInset ?? 0}px`,
        width: `calc(100% - ${props.leftInset ?? 0}px)`,
        "pointer-events":
          armedSpec() || regionTool() || cmode() === "eraser"
            ? "auto"
            : "none",
        cursor: svgCursor(),
      }}
      on:wheel={{ handleEvent: forwardWheel, passive: false }}
      onPointerMove={onMove}
      onPointerDown={(e) => {
        // An open inline text editor takes this press to commit itself (its
        // input's blur usually already has). Committing here too means a press
        // can never be swallowed while the editor's state is set: a stuck
        // `textEdit` would otherwise block every placement and selection.
        if (textEdit()) { commitTextEdit(); return; }
        // Right click with a tool armed returns to the cursor, Keep drawing on
        // or off, and opens no menu: a path or polyline in progress is
        // finished with its points, any other half-placed drawing or measure
        // (and a finished ruler) is dropped.
        if (e.button === 2 && (armedSpec() || regionTool())) {
          e.stopPropagation();
          finalizeVariableLength();
          cx.setMeasureResult(null);
          props.onDisarm();
          swallowNextContextMenu();
          return;
        }
        const mode = cmode();
        // Eraser — click removes the drawing under the pointer; never places /
        // selects. The held button drives the sweep in onMove.
        if (mode === "eraser") {
          e.stopPropagation();
          erasing = true;
          eraseAt(e);
          return;
        }
        // Zoom — press-drag-release a rectangle (transient, not a placed
        // drawing). Measure — two-click placement (each click handled here).
        if (regionTool()) {
          e.stopPropagation();
          if (props.armedTool === "measure") onMeasureClick(e);
          else startRegion(e);
          return;
        }
        if (armedSpec()?.freehand) {
          startFreehand(e);
        } else if (armedSpec()) {
          onPlacementClick(e);
        } else {
          onSelectionPointerDown(e);
        }
      }}
      onPointerUp={() => { erasing = false; }}
      onPointerLeave={() => { erasing = false; setCursor(null); }}
      // Native listener (not Solid-delegated): while idle the svg is
      // pointer-events:none with per-<g> visiblePainted children, and the
      // delegated dblclick doesn't fire through that combination.
      on:dblclick={(e) => {
        // Freehand finalize: the two single-clicks that precede a double-click
        // have already appended their points, so finalize uses pending as-is.
        if (armedSpec()?.variableLength) {
          e.preventDefault();
          finalizeVariableLength();
          return;
        }
        // Re-edit an existing text annotation (double-click while not placing);
        // any other drawing opens its settings dialog (the two single-clicks
        // that preceded the dblclick already selected it). A fib level's text
        // is edited through its on-chart control (the "+ Add text" pill /
        // the text itself), not here.
        if (!armedSpec()) {
          const sp = eventPoint(svg, e as unknown as PointerEvent);
          const hit = hitTopmost(sp, touchPress());
          if (hit && findOverlaySpec(hit.drawing.kind)?.textEditable && !hit.drawing.locked) {
            e.preventDefault();
            setTextEdit({
              mode: "edit",
              id: hit.drawing.id,
              kind: hit.drawing.kind,
              points: hit.drawing.points,
              pos: (() => { const a = textAnchorScreen(hit.drawing, hit.pts); return { x: a.x, y: a.y + hit.frame.top }; })(),
              value: hit.drawing.text ?? "",
              bold: hit.drawing.style.bold,
              italic: hit.drawing.style.italic,
            });
          } else if (hit) {
            e.preventDefault();
            openSettings(hit.drawing.id);
          }
        }
      }}
      onContextMenu={onContextMenu}
    >
      <defs>
        {/* One clip per pane (overlay coordinates) + the whole drawing area. */}
        <For each={frames()}>
          {(f) => (
            <clipPath id={f.clip}>
              <rect x={0} y={f.top} width={f.dims.w} height={f.dims.h} />
            </clipPath>
          )}
        </For>
        <clipPath id={`${paneClipId}-all`}>
          <rect x={0} y={0} width={chartDims().w} height={chartDims().h} />
        </clipPath>
      </defs>
      <DrawingLayer />

      {crosshairElement()}
      <Show when={frameByKey(placeKey())}>
        {(f) => (
          <g clip-path={`url(#${f().clip})`}>
            <g transform={f().top ? `translate(0 ${f().top})` : undefined}>{previewElement()}</g>
          </g>
        )}
      </Show>
      {/* Alert mark: a small alarm clock in the colour of the drawing, 24 px
          under it, on every drawing an alert reads. */}
      <AlertMarks />
      {/* Axis parts of drawings (drawn in the axis panes, outside the pane
          clip): vertical / cross line time label, position price
          labels. */}
      <AxisParts />
      {scaleMarksElement()}
      {highlighterElement()}
      {demoCursorElement()}
      {regionElement()}
    </svg>
    <TextEditor />
    {/* Table in-place cell editor (multi-line; Tab / Shift+Tab = next /
        previous cell, Escape closes it and clears the active cell). The text
        is written to the cell on every change. */}
    <TableCellEditor />
    <ImageDialogHost />
    <DrawingPopups />
    </>
  );
}
