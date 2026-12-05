/*
 * The Macro Maps right panel: open state, width (split view and overlay) and
 * full screen — the same panel behavior as the Screener's right split view
 * (screener-store.ts), with its own kv keys so the two keep their sizes.
 */
import { createRoot, createSignal } from "solid-js";
import * as kv from "./kv";

export const MACRO_MAPS_MIN_WIDTH = 420;
export const MACRO_MAPS_OVERLAY_MIN_WIDTH = 320;
export const MACRO_MAPS_DEFAULT_WIDTH = 931;

const OPEN_KEY = "ot:macro-maps:open";
const WIDTH_KEY = "ot:macro-maps:width";
const MODE_KEY = "ot:macro-maps:mode";
const OVERLAY_WIDTH_KEY = "ot:macro-maps:overlay-width";

export type MacroMapsMode = "split" | "overlay";

const panel = createRoot(() => {
  const [open, setOpen] = createSignal(kv.getItem(OPEN_KEY) === "1");
  const w = Number(kv.getItem(WIDTH_KEY));
  const [width, setWidth] = createSignal(Number.isFinite(w) && w >= MACRO_MAPS_MIN_WIDTH ? w : MACRO_MAPS_DEFAULT_WIDTH);
  const [fullscreen, setFullscreen] = createSignal(false);
  const [mode, setModeRaw] = createSignal<MacroMapsMode>(kv.getItem(MODE_KEY) === "overlay" ? "overlay" : "split");
  const ow = Number(kv.getItem(OVERLAY_WIDTH_KEY));
  const [overlayWidth, setOverlayWidth] = createSignal<number | null>(Number.isFinite(ow) && ow >= MACRO_MAPS_OVERLAY_MIN_WIDTH ? ow : null);
  const [collapsed, setCollapsed] = createSignal(false);
  return { open, setOpen, width, setWidth, fullscreen, setFullscreen, mode, setModeRaw, overlayWidth, setOverlayWidth, collapsed, setCollapsed };
});

export const macroMapsPanel = {
  open: panel.open,
  width: panel.width,
  fullscreen: panel.fullscreen,
  setOpen(v: boolean): void {
    panel.setOpen(v);
    panel.setCollapsed(false);
    if (!v) panel.setFullscreen(false);
    kv.setItem(OPEN_KEY, v ? "1" : "0");
  },
  /** Collapse panel: close it and leave the rail button's dot. */
  collapse(): void {
    macroMapsPanel.setOpen(false);
    panel.setCollapsed(true);
  },
  collapsed: panel.collapsed,
  mode: panel.mode,
  setMode(m: MacroMapsMode): void {
    panel.setModeRaw(m);
    panel.setFullscreen(false);
    kv.setItem(MODE_KEY, m);
  },
  overlayWidth: panel.overlayWidth,
  /** Live overlay width while dragging; `commit` persists it. */
  setOverlayWidth(px: number, commit = false): void {
    panel.setOverlayWidth(Math.max(MACRO_MAPS_OVERLAY_MIN_WIDTH, Math.round(px)));
    if (commit) kv.setItem(OVERLAY_WIDTH_KEY, String(panel.overlayWidth()));
  },
  toggle(): void {
    macroMapsPanel.setOpen(!panel.open());
  },
  /** Live split-view width while dragging; `commit` persists it. */
  setWidth(px: number, commit = false): void {
    panel.setWidth(Math.max(MACRO_MAPS_MIN_WIDTH, Math.round(px)));
    if (commit) kv.setItem(WIDTH_KEY, String(panel.width()));
  },
  setFullscreen: panel.setFullscreen,
};
