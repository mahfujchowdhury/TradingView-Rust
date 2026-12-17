/*
 * The Pine editor panel: open state, where it docks (the right split view or
 * the bottom drawer under the chart), the right panel's width and full screen
 * — its own kv keys, so it keeps its placement and size apart from the other
 * right panels.
 */
import { createRoot, createSignal } from "solid-js";
import * as kv from "./kv";

export type PineEditorPlacement = "right" | "bottom";
export const PINE_EDITOR_MIN_WIDTH = 420;
export const PINE_EDITOR_DEFAULT_WIDTH = 620;

const OPEN_KEY = "ot:pine-editor:panelOpen";
const PLACEMENT_KEY = "ot:pine-editor:placement";
const WIDTH_KEY = "ot:pine-editor:width";

const panel = createRoot(() => {
  const [open, setOpenRaw] = createSignal(kv.getItem(OPEN_KEY) === "1");
  const w = Number(kv.getItem(WIDTH_KEY));
  const [width, setWidthRaw] = createSignal(Number.isFinite(w) && w >= PINE_EDITOR_MIN_WIDTH ? w : PINE_EDITOR_DEFAULT_WIDTH);
  const [placement, setPlacementRaw] = createSignal<PineEditorPlacement>(kv.getItem(PLACEMENT_KEY) === "bottom" ? "bottom" : "right");
  const [fullscreen, setFullscreen] = createSignal(false);
  const [collapsed, setCollapsed] = createSignal(false);
  return { open, setOpenRaw, width, setWidthRaw, placement, setPlacementRaw, fullscreen, setFullscreen, collapsed, setCollapsed };
});

export const pineEditorPanel = {
  open: panel.open,
  width: panel.width,
  placement: panel.placement,
  fullscreen: panel.fullscreen,
  collapsed: panel.collapsed,
  setOpen(v: boolean): void {
    panel.setOpenRaw(v);
    panel.setCollapsed(false);
    if (!v) panel.setFullscreen(false);
    kv.setItem(OPEN_KEY, v ? "1" : "0");
  },
  /** Collapse panel: close it and leave the rail button's dot. */
  collapse(): void {
    pineEditorPanel.setOpen(false);
    panel.setCollapsed(true);
  },
  setPlacement(p: PineEditorPlacement): void {
    panel.setPlacementRaw(p);
    panel.setFullscreen(false);
    kv.setItem(PLACEMENT_KEY, p);
  },
  /** Live right-panel width while dragging; `commit` persists it. */
  setWidth(px: number, commit = false): void {
    panel.setWidthRaw(Math.max(PINE_EDITOR_MIN_WIDTH, Math.round(px)));
    if (commit) kv.setItem(WIDTH_KEY, String(panel.width()));
  },
  setFullscreen: panel.setFullscreen,
  toggle(): void {
    pineEditorPanel.setOpen(!panel.open());
  },
};
