/*
 * Which dialogs, menus and panels of the window are open: the header
 * dropdown, the symbol search (plain, seeded by a typed key, compare mode),
 * the Change interval / Indicators / Chart settings / App settings / alert
 * dialogs, the indicator template name dialog, the right rail's page and the
 * Pine editor drawer. Module-level signals (one App per window), so the shell,
 * its keyboard shortcuts and its window-event handlers open them the same way.
 */
import type { ChildStudyParent } from "../../data/app-events";
import { createSignal } from "solid-js";
import * as kv from "../../data/kv";
import type { OpenAlertDialogDetail } from "../../data/app-events";
import { screenerPanel } from "../../data/screener-store";
import { macroMapsPanel } from "../../data/macro-maps-store";
import { yieldCurvesPanel } from "../../data/yield-curves-store";
import { marketCalendarPanel } from "../../data/market-calendar-store";
import { tradeJournal } from "../../data/trade-journal";
import type { AppSettingsTabId } from "../header/AppSettingsDialog";
import type { TabPanels } from "./tabs";
import { embedConfig } from "../../embed/config";

// ── Header dropdown ──────────────────────────────────────────────────────
const [openMenu, setOpenMenu] = createSignal<string | null>(null);
const [anchorRect, setAnchorRect] = createSignal<DOMRect | null>(null);
export { openMenu, anchorRect };

export function openMenuAt(id: string, anchor: DOMRect): void {
  // Toggle: clicking the same opener twice closes it.
  if (openMenu() === id) {
    setOpenMenu(null);
    setAnchorRect(null);
  } else {
    setOpenMenu(id);
    setAnchorRect(anchor);
  }
}

export function closeMenu(): void {
  setOpenMenu(null);
  setAnchorRect(null);
}

// ── Symbol search ────────────────────────────────────────────────────────
const [symbolDialogOpen, setSymbolDialogOpen] = createSignal(false);
// When the dialog is opened by typing a character (rather than clicking the
// symbol pill), the query is seeded with that character. `null` = clicked open.
const [symbolSearchSeed, setSymbolSearchSeed] = createSignal<string | null>(null);
export { symbolDialogOpen, setSymbolDialogOpen, symbolSearchSeed, setSymbolSearchSeed };

/** Open the symbol search, seeded with a typed character or not (`null`). An
 *  embedded chart whose site keeps its symbol (#338) opens none: a typed key
 *  goes to Change interval instead, which says when it is not an interval. A
 *  compared symbol's search stays open to it. */
export function openSymbolSearch(seed: string | null): void {
  if (!compareTarget() && embedConfig()?.allowSymbolChange === false) {
    if (seed) setIntervalDialog({ initVal: seed, selectOnInit: false });
    return;
  }
  setSymbolSearchSeed(seed);
  setSymbolDialogOpen(true);
}

// Header "Compare symbols": the symbol search in its compare mode.
const [compareDialogOpen, setCompareDialogOpen] = createSignal(false);
// Legend title of a compared symbol ("Change symbol"): the symbol search
// replaces that entry's symbol.
const [compareTarget, setCompareTarget] = createSignal<{ tabId: string; paneIndex: number; id: string } | null>(null);
export { compareDialogOpen, setCompareDialogOpen, compareTarget, setCompareTarget };

// ── Dialogs ──────────────────────────────────────────────────────────────
// "Change interval" dialog (digit keys, legend interval click).
const [intervalDialog, setIntervalDialog] = createSignal<{ initVal: string; selectOnInit: boolean } | null>(null);
const [indicatorsDialogOpen, setIndicatorsDialogOpen] = createSignal(false);
/** The source the studies picked in the Indicators dialog are calculated on ("Add indicator/strategy on …"). */
const [indicatorsParent, setIndicatorsParent] = createSignal<ChildStudyParent | null>(null);
const [settingsDialogOpen, setSettingsDialogOpen] = createSignal(false);
// Tab the Settings dialog opens on (axis menus → "More settings…" = Scales).
const [settingsDialogTab, setSettingsDialogTab] = createSignal<string | undefined>();
// Create/Edit-alert modal: null = closed; object carries the prefill (symbol +
// clicked price for new, or editId to edit an existing rule).
const [alertDialog, setAlertDialog] = createSignal<null | OpenAlertDialogDetail>(null);
// App Settings modal. `null` = closed; otherwise the tab to open on.
const [appSettingsTab, setAppSettingsTab] = createSignal<AppSettingsTabId | null>(null);
// Indicator templates "Save indicator template…" name dialog.
const [templateNameDialogOpen, setTemplateNameDialogOpen] = createSignal(false);
export {
  intervalDialog,
  setIntervalDialog,
  indicatorsDialogOpen,
  indicatorsParent,
  setIndicatorsParent,
  setIndicatorsDialogOpen,
  settingsDialogOpen,
  setSettingsDialogOpen,
  settingsDialogTab,
  setSettingsDialogTab,
  alertDialog,
  setAlertDialog,
  appSettingsTab,
  setAppSettingsTab,
  templateNameDialogOpen,
  setTemplateNameDialogOpen,
};

// App onboarding (AppOnboarding.tsx): open once on the desktop app's first
// start, in the main window (kv ot:app-onboarding), then from the main menu.
const ONBOARDING_KEY = "ot:app-onboarding";
const [onboardingOpen, setOnboardingOpen] = createSignal(false);
export { onboardingOpen, setOnboardingOpen };

/** The Keyboard shortcuts panel (account menu, Ctrl + /). */
const [shortcutsOpen, setShortcutsOpen] = createSignal(false);
export { shortcutsOpen, setShortcutsOpen };

/** First start: open the onboarding and remember it was shown. */
export function openFirstStartOnboarding(): void {
  if (kv.getItem(ONBOARDING_KEY)) return;
  kv.setItem(ONBOARDING_KEY, "shown");
  setOnboardingOpen(true);
}

// ── Panels ───────────────────────────────────────────────────────────────
const [activeRailTab, setActiveRailTab] = createSignal<string | null>("base");
export { activeRailTab, setActiveRailTab };
// Pine editor drawer (bottom of the chart pane). The right-rail script
// button toggles it — it never becomes the active rail tab (the button
// opens the drawer rather than a rail panel).
const [pineEditorOpen, setPineEditorOpenRaw] = createSignal(kv.getItem("ot:pine-editor:panelOpen") === "1");
export { pineEditorOpen };
export const setPineEditorOpen = (open: boolean): void => {
  setPineEditorOpenRaw(open);
  kv.setItem("ot:pine-editor:panelOpen", open ? "1" : "0");
};
/** A right-rail button: a page of the rail, or a toggle of the Pine editor drawer / the screener split view / the trade journal tab. */
export const onRailTabSelect = (id: string | null): void => {
  if (id === "pine-dialog-button") {
    setPineEditorOpen(!pineEditorOpen());
    return;
  }
  if (id === "trade-journal-button") {
    tradeJournal.setOpen(!tradeJournal.open());
    return;
  }
  // The large right panels (Screener, Macro Maps, Yield Curves, Calendar): one
  // is open at a time; opening one closes the others.
  if (id === "screener-dialog-button") {
    if (!screenerPanel.open()) {
      macroMapsPanel.setOpen(false);
      yieldCurvesPanel.setOpen(false);
      marketCalendarPanel.setOpen(false);
    }
    screenerPanel.toggle();
    return;
  }
  if (id === "macro-maps-builder-dialog-button") {
    if (!macroMapsPanel.open()) {
      screenerPanel.setOpen(false);
      yieldCurvesPanel.setOpen(false);
      marketCalendarPanel.setOpen(false);
    }
    macroMapsPanel.toggle();
    return;
  }
  if (id === "yield-curves-button") {
    if (!yieldCurvesPanel.open()) {
      screenerPanel.setOpen(false);
      macroMapsPanel.setOpen(false);
      marketCalendarPanel.setOpen(false);
    }
    yieldCurvesPanel.toggle();
    return;
  }
  if (id === "calendar-dialog-button") {
    if (!marketCalendarPanel.open()) {
      screenerPanel.setOpen(false);
      macroMapsPanel.setOpen(false);
      yieldCurvesPanel.setOpen(false);
    }
    marketCalendarPanel.toggle();
    return;
  }
  setActiveRailTab(id);
};

/** The shown tab's panels, read from their stores. */
export const shownPanels = (): TabPanels => ({
  rail: activeRailTab(),
  screener: screenerPanel.open(),
  editor: pineEditorOpen(),
  journal: tradeJournal.open(),
});
/** Show a tab's panels (a tab switch). The screener in its own window is not a tab's: it stays as it is. */
export const showPanels = (p: TabPanels): void => {
  setActiveRailTab(p.rail);
  if (screenerPanel.placement() !== "window" && screenerPanel.open() !== p.screener) screenerPanel.setOpen(p.screener);
  if (pineEditorOpen() !== p.editor) setPineEditorOpen(p.editor);
  if (tradeJournal.open() !== p.journal) tradeJournal.setOpen(p.journal);
};
