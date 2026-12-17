/*
 * PineEditorPanel — the Pine editor in the chart window: the right split-view
 * panel (like the Screener's) or the bottom-docked drawer under the chart,
 * chosen from its header's dock button.
 *
 * Vertical layout: resize handle | header | editor body | console (toggle) |
 * status bar. The header's script-name button opens the script menu (copy /
 * rename / create / recently-used / import / export / delete); scripts live
 * in the kv script store. Pine scripts execute on PineWASM; a legacy
 * JavaScript one is read-only (its source still opens and exports).
 *
 * A built-in study's source (legend "Source code", study menu, Built-in…)
 * shows read-only, as in the reference app: its name as title, a banner
 * "This script is read-only. To edit its code you can make a copy." (the
 * link gives a new "Untitled script" with the source), "Make a copy…" in the
 * menu asks for the copy's name ("<name> copy"), "Add to chart" adds the
 * built-in study itself. The source is JavaScript with `runnable: false`,
 * so the editor never compiles or runs it as Pine.
 *
 * The ⋮ button at the right of the header opens the More menu (#324): Editor settings…, Logs (#323: the right-side
 * panel of its log.*() messages) and Command palette.
 *
 * Out of its chart (#325, More menu "Open editor": in a tab, or in a window of its own, detached-editor.ts) the
 * panel fills its tab or window: no resize, minimize, maximize or close, the status bar says whether its chart tab
 * is still there ("Linked"), and "In-place" puts it back under the chart.
 */
import { For, Show, Suspense, createEffect, createSignal, lazy, on, onCleanup, onMount } from "solid-js";
import { Icon } from "../../components/Icon";
import { COMMUNITY_ENABLED } from "../../data/community/api";
import { requestShare } from "../../data/community/share";
import { Tooltip } from "../../components/Tooltip";
import * as kv from "../../data/kv";
import * as scripts from "../../data/script-store";
import { pineEngineHost } from "../pine/engine";
import {
  pineDiagnosticsFromCompile,
  type PineCompileDiagnostic,
  type PineDiagnosticsBridge,
} from "./pine-diagnostics";
import { PineEditorMenu } from "./PineEditorMenu";
import {
  notifyScriptCompiled,
  notifyScriptRenamed,
  PINE_EDITOR_OPEN_EVENT,
  PINE_EDITOR_UPDATED_EVENT,
  userIndicatorId,
  userScriptFullRunReason,
} from "../chart/indicators/user-scripts";
import { saveFile } from "../../data/save-file";
import {
  notifyUserStrategyCompiled,
  STRATEGY_UPDATED_EVENT,
  userStrategyFullRunReason,
  userStrategyId,
} from "../chart/indicators/strategy-entries";
import { typeIdOf } from "../chart/indicators/study-id";
import { onAppEvent } from "../../data/app-events";
import { confirmDelete, showRename } from "../../components/Dialogs";
import {
  builtinName,
  builtinScriptId,
  builtinTypeOf,
  isBuiltinSourceId,
  loadBuiltinSourceInfo,
} from "./builtin-sources";
import { isPluginScriptId, isPluginStrategy, onPluginScriptsChanged, pluginScript } from "../../data/plugin-scripts";
import { setOpenedScript, setShownScriptName } from "./editor-state";
import type { DetachMode } from "./detached-editor";
import { isTauri } from "../shell/window-bridge";
import { chartsShowingScript } from "../shell/tabs";
import { setPineEditorPlacement, setShortcutsOpen } from "../shell/app-dialogs";
import { pineEditorPanel } from "../../data/pine-editor-store";
import { releaseNotesNew } from "./help-links";
import { BuiltinScriptDialog } from "./BuiltinScriptDialog";
import { OpenScriptDialog } from "./OpenScriptDialog";
import { PineEditorMoreMenu } from "./PineEditorMoreMenu";
import { EditorSettingsDialog } from "./EditorSettingsDialog";
import { openScriptLogs } from "./logs/script-logs";
import { translate, translateAs, translatePlural, translateWith } from "../../i18n/translator";

// Monaco (and the oakscriptjs typings) stay in this lazy chunk — nothing
// editor-sized loads until the drawer first opens.
const PineEditor = lazy(() => import("./PineEditor"));

const HEIGHT_KEY = "ot:pine-editor:panelHeight";
const MINIMIZED_KEY = "ot:pine-editor:panelMinimized";
const CONSOLE_KEY = "ot:pine-editor:consoleOpen";
const MAX_LOG_ENTRIES = 200;
/** Bottom-dock default (275px on a 994px window). */
const DEFAULT_HEIGHT = 275;
const MIN_HEIGHT = 120;
/** Keep the chart at least this tall when the editor grows or maximizes off. */
const CHART_MIN = 150;
/** Engine label shown in the status bar. */
const ENGINE_LABEL = "Pine Script v6";

function loadHeight(): number {
  const n = Number(kv.getItem(HEIGHT_KEY));
  return Number.isFinite(n) && n >= MIN_HEIGHT ? n : DEFAULT_HEIGHT;
}

type Props = {
  theme: "dark" | "light";
  /** Active pane's indicator ids — drives the Add/Remove button state. */
  indicators: string[];
  /** Same add/remove toggle the indicators dialog uses. */
  onToggleIndicator: (id: string) => void;
  /** Add a study (a new instance) to the focused chart: "Add to chart" of a built-in. */
  onAddIndicator: (id: string) => void;
  onClose: () => void;
  /** Where the editor is: under the chart (default), in a tab, or in a window of its own. */
  placement?: "in-place" | DetachMode;
  /** Out of its chart: its chart tab is still there. */
  linked?: boolean;
  /** More menu "Open editor": New window / New tab (under the chart), In-place (out of it). */
  onOpenEditor?: (where: "in-place" | DetachMode) => void;
  /** More menu "Logs" (default: this window's logs panel). */
  onLogs?: (scriptId: string) => void;
  /** What the script runtime of the chart window must know (an editor window of its own). */
  onScriptChange?: (change: { kind: "compiled"; scriptId: string; source: string } | { kind: "renamed"; scriptId: string }) => void;
};

/** A source the editor shows read-only (a built-in's JavaScript source, a data plugin's script). */
type ReadOnlySource = {
  typeId: string;
  name: string;
  source: string;
  language: scripts.ScriptLanguage;
  runnable: boolean;
  script?: string;
};

export function PineEditorPanel(props: Props) {
  const detached = () => (props.placement ?? "in-place") !== "in-place";
  /** In the chart window's right split-view panel rather than the bottom drawer. */
  const rightDock = () => !detached() && pineEditorPanel.placement() === "right";
  /** The right panel floats over the chart (split ↔ overlay, the other right panels' first header button). */
  const overlay = () => pineEditorPanel.mode() === "overlay";
  /** Header button label: the other dock the editor can move to. */
  const otherPlacement = () => (rightDock() ? translate("Bottom panel") : translate("Right panel"));
  const [height, setHeight] = createSignal<number>(loadHeight());
  const [minimizedUnder, setMinimized] = createSignal(kv.getItem(MINIMIZED_KEY) === "1");
  // Minimized is the drawer's: out of its chart, or on the right, the editor is never minimized.
  const minimized = () => !detached() && !rightDock() && minimizedUnder();
  // Maximized fills the chart-pane column; not persisted (restores docked).
  const [maximized, setMaximized] = createSignal(false);
  const [cursor, setCursor] = createSignal<{ line: number; col: number } | null>(null);
  let rootRef: HTMLElement | undefined;

  // ── Script store state ────────────────────────────────────────────────────
  // The editor's current item: a built-in or a plugin's script shown read-only, else the stored script
  // `currentScript` (kept as the one to come back to).
  const startBuiltin = builtinTypeOf(scripts.currentScriptId() ?? "");
  const startPlugin = isPluginScriptId(scripts.currentScriptId() ?? "") ? scripts.currentScriptId() : null;
  const [currentScript, setCurrentScript] = createSignal(startBuiltin || startPlugin ? storedFallback() : scripts.ensureCurrentScript());
  /** The read-only item shown: `typeId` is what Add to chart adds; `script`, a plugin's script id (#402).
   *  Built-in sources carry `language: "javascript"` and `runnable: false`: the editor only displays them. */
  const [builtin, setBuiltin] = createSignal<ReadOnlySource | null>(null);
  const [menuOpen, setMenuOpen] = createSignal(false);
  let nameBtn!: HTMLButtonElement;
  const [renaming, setRenaming] = createSignal(false);
  const [builtinDialog, setBuiltinDialog] = createSignal(false);
  const [openDialog, setOpenDialog] = createSignal(false);
  const [moreOpen, setMoreOpen] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  let moreBtn!: HTMLButtonElement;
  let editorApi: ({ commandPalette: () => void; save: () => void } & PineDiagnosticsBridge) | undefined;
  /** The last compile's diagnostics per Pine script, replayed if the editor was not ready yet. */
  const pineCompiled = new Map<string, { diagnostics: readonly PineCompileDiagnostic[]; source: string }>();
  let importInputRef: HTMLInputElement | undefined;

  /** A stored script to hold while a built-in is current (the current id stays the built-in's); none stored: an
   *  empty placeholder, not saved (opening a built-in creates no script). */
  function storedFallback(): scripts.PineScript {
    const first = scripts.listScripts()[0];
    return (first && scripts.loadScript(first.id)) || { id: "", name: "", source: "", createdAt: 0, updatedAt: 0 };
  }

  /** Name and id of what the editor shows. */
  const shownName = () => builtin()?.name ?? currentScript().name;
  const shownId = () => {
    const b = builtin();
    return b ? (b.script ?? builtinScriptId(b.typeId)) : currentScript().id;
  };

  function openScript(id: string): void {
    const typeId = builtinTypeOf(id);
    if (typeId) {
      void openBuiltin(typeId);
      return;
    }
    if (isPluginScriptId(id)) {
      openPluginScript(id);
      return;
    }
    const s = scripts.loadScript(id);
    if (!s) return;
    scripts.setCurrentScriptId(id);
    // Back from a built-in to the held script: the id does not change, so log here.
    if (builtin() && s.id === currentScript().id) {
      log("info", translateWith("\"{0}\" opened", s.name));
      void compileScript(s.id, s.source);
    }
    setBuiltin(null);
    setCurrentScript(s);
    setIsStrategy(!!s.meta?.strategy);
  }

  /** Show built-in `typeId` read-only (its source loads first). The shape carries the JavaScript/non-runnable
   *  policy: `compileScript` refuses a `builtin:` id, so the editor never compiles or runs it as Pine. */
  async function openBuiltin(typeId: string): Promise<void> {
    const info = await loadBuiltinSourceInfo(typeId);
    if (!info) return;
    scripts.setCurrentScriptId(builtinScriptId(typeId));
    const was = builtin();
    setBuiltin(info);
    setIsStrategy(false);
    if (was?.typeId !== typeId) log("info", translateWith("\"{0}\" opened", info.name));
  }
  if (startBuiltin) onMount(() => void openBuiltin(startBuiltin));

  /** Show a data plugin's script read-only: Add to chart adds it as the Indicators dialog does. */
  function openPluginScript(id: string): void {
    const s = scripts.loadScript(id);
    if (!s) return;
    scripts.setCurrentScriptId(id);
    const was = builtin();
    setBuiltin({
      typeId: isPluginStrategy(id) ? userStrategyId(id) : userIndicatorId(id),
      name: s.name,
      source: s.source,
      script: id,
      // The editor only displays a plugin's script; it is never compiled or run from here.
      language: scripts.scriptLanguage(s),
      runnable: false,
    });
    setIsStrategy(false);
    if (was?.script !== id) log("info", translateWith("\"{0}\" opened", s.name));
  }
  if (startPlugin) onMount(() => openPluginScript(startPlugin));
  // The plugin sent another version of the shown script (shown then), or took it back (the held script is shown).
  onCleanup(
    onPluginScriptsChanged((ids) => {
      const id = builtin()?.script;
      if (!id || !ids.has(id)) return;
      if (scripts.loadScript(id)) openPluginScript(id);
      else if (currentScript().id) openScript(currentScript().id);
      else setBuiltin(null);
    }),
  );

  // The legends show "Opened in Pine Editor" on the studies of the shown script; its name titles an editor tab
  // or window.
  createEffect(() => setOpenedScript(shownId()));
  createEffect(() => setShownScriptName(shownName()));
  onCleanup(() => setOpenedScript(null));

  // Legend "Source code" of a study: its script in the editor, the panel
  // restored when minimized.
  onCleanup(
    onAppEvent(PINE_EDITOR_OPEN_EVENT, (d) => {
      const id = d?.scriptId;
      if (!id) return;
      openScript(id);
      setMinimized(false);
    }),
  );

  // ── Console + execution engine ────────────────────────────────────────────
  type LogEntry = {
    time: string;
    kind: "info" | "error";
    text: string;
    loc?: { line: number; col: number };
  };
  const [consoleOpen, setConsoleOpen] = createSignal(kv.getItem(CONSOLE_KEY) === "1");
  const [logs, setLogs] = createSignal<LogEntry[]>([]);
  let consoleRef: HTMLDivElement | undefined;
  // A script that declares strategy() goes on the chart as a strategy
  // (Strategy Tester) rather than as an indicator.
  const [isStrategy, setIsStrategy] = createSignal(!!currentScript().meta?.strategy);
  const chartIdsOf = (scriptId: string) => [userIndicatorId(scriptId), userStrategyId(scriptId)];
  /** The type id this script is on the chart with (any instance), if any. */
  const idOnChart = () => chartIdsOf(currentScript().id).find((id) => props.indicators.some((x) => typeIdOf(x) === id));
  const onChart = () => idOnChart() !== undefined;
  /** The shown script is Pine (a built-in's JavaScript source and a legacy script are not). */
  const scriptIsPine = () => (builtin() ? builtin()!.language === "pine" : scripts.scriptLanguage(currentScript()) === "pine");
  /** Add to chart is meaningful: a built-in study, or a Pine script. A JavaScript script cannot run. */
  const canAddToChart = () => (builtin() ? !builtin()!.script || builtin()!.language === "pine" : scriptIsPine());
  const removeFromChart = () => !builtin() && onChart();
  function toggleOnChart(): void {
    if (!canAddToChart() && !removeFromChart()) {
      log("error", translate("JavaScript scripts cannot run. Rewrite it in Pine Script v6."));
      return;
    }
    // A built-in: "Add to chart" adds the built-in study (one more instance), as the reference does.
    const b = builtin();
    if (b) {
      props.onAddIndicator(b.typeId);
      log("info", translateWith("\"{0}\" added to chart.", b.name));
      return;
    }
    const id = currentScript().id;
    props.onToggleIndicator(idOnChart() ?? (isStrategy() ? userStrategyId(id) : userIndicatorId(id)));
  }

  function log(kind: LogEntry["kind"], text: string, loc?: LogEntry["loc"]): void {
    const time = new Date().toLocaleTimeString("en-GB", { hour12: false });
    setLogs((l) => [...l.slice(-(MAX_LOG_ENTRIES - 1)), { time, kind, text, loc }]);
  }

  /** The editor was not ready for the last Pine compile: show those markers now. */
  function replayPineDiagnostics(scriptId: string): void {
    const compiled = pineCompiled.get(scriptId);
    if (compiled) editorApi?.setPineDiagnostics(scriptId, compiled.diagnostics, compiled.source);
  }

  async function compileScript(scriptId: string, source: string): Promise<void> {
    // Built-in sources are JavaScript from the indicator library: they are shown read-only and never compiled or
    // run, by Pine or otherwise. The guard keeps every caller (open, save) on that policy.
    if (isBuiltinSourceId(scriptId)) return;
    const script = scripts.loadScript(scriptId);
    if (!script) return;
    const name = script.name;
    // Legacy JavaScript is read-only at runtime: its source still opens and exports here, but it is never compiled
    // or run by the legacy JavaScript engine again.
    if (scripts.scriptLanguage(script) !== "pine") {
      log("error", translate("JavaScript scripts cannot run. Rewrite it in Pine Script v6."));
      return;
    }
    log("info", "Compiling...");
    try {
      const compiled = await pineEngineHost.compile(scriptId, source);
      pineCompiled.set(scriptId, { diagnostics: compiled.diagnostics, source });
      editorApi?.setPineDiagnostics(scriptId, compiled.diagnostics, source);
      if (!compiled.success || !compiled.meta) {
        const first = compiled.diagnostics.find((d) => d.severity === "error") ?? compiled.diagnostics[0];
        if (first) {
          const [positioned] = pineDiagnosticsFromCompile([first], source);
          log("error", positioned?.message ?? first.message, positioned ? { line: positioned.line, col: positioned.column ?? 1 } : undefined);
        } else {
          log("error", translate("Compilation failed"));
        }
        return;
      }
      const meta = compiled.meta;
      notifyScriptCompiled(scriptId, meta);
      notifyUserStrategyCompiled(scriptId, meta);
      props.onScriptChange?.({ kind: "compiled", scriptId, source });
      if (scriptId === currentScript().id) setIsStrategy(!!meta.strategy);
      log("info", translateWith("\"{0}\" compiled.", name));
    } catch (err) {
      log("error", String(err));
    }
  }

  // Why the shown script, on a chart, calculates every bar on each live update instead of the newest bars only (the
  // runtime names what it cannot resume): shown in the status bar and logged once per reason.
  const [fullRun, setFullRun] = createSignal<string | null>(null);
  function readFullRun(): void {
    const id = currentScript().id;
    const reason = builtin() ? null : (userScriptFullRunReason(id) ?? userStrategyFullRunReason(id));
    if (reason === fullRun()) return;
    setFullRun(reason);
    if (reason) log("info", translateWith("Live updates recalculate every bar: {0}.", reason));
  }
  onCleanup(onAppEvent(PINE_EDITOR_UPDATED_EVENT, readFullRun));
  onCleanup(onAppEvent(STRATEGY_UPDATED_EVENT, readFullRun));
  createEffect(on(() => [currentScript().id, builtin()], readFullRun));

  // Opening a script (including the initial one) logs + compiles it. When the
  // editor opens on a built-in, the held stored script is not "opened".
  let holding = !!startBuiltin;
  createEffect(
    on(
      () => currentScript().id,
      (id) => {
        if (holding) {
          holding = false;
          return;
        }
        const s = scripts.loadScript(id);
        if (!s) return;
        log("info", translateWith("\"{0}\" opened", s.name));
        void compileScript(id, s.source);
      },
    ),
  );

  // ── Script menu actions ───────────────────────────────────────────────────
  /** "Make a copy…": the reference's "Make copy of script" dialog, name "<name> copy" selected; the copy is a
   *  stored script, opened. */
  function copyScript(): void {
    const b = builtin();
    const held = currentScript();
    showRename({
      title: "Make copy of script",
      label: "New script name",
      maxLength: 128,
      names: [],
      replaceText: () => "",
      initialValue: `${shownName()} copy`,
      saveText: "Make copy",
      onSave: (name) => {
        const copy = b ? scripts.createScript(name, b.source, b.language) : scripts.duplicateScript(held.id, name);
        if (copy) openScript(copy.id);
      },
    });
  }

  /** Banner link "make a copy.": a new script with the built-in's source, named as a new script is
   *  ("Untitled script"; the reference opens an unsaved "Untitled script"). */
  function copyBuiltinQuick(): void {
    const b = builtin();
    if (!b) return;
    openScript(scripts.createScript(undefined, b.source, b.language).id);
  }

  /** Built-in… pick: a new script with that built-in's source, explicitly kept JavaScript (never converted to
   *  Pine). The built-in itself stays read-only and is not run. */
  async function newFromBuiltin(typeId: string): Promise<void> {
    setBuiltinDialog(false);
    const info = await loadBuiltinSourceInfo(typeId);
    if (!info) return;
    openScript(scripts.createScript(undefined, info.source, info.language).id);
  }

  function createNewScript(): void {
    const s = scripts.createScript();
    openScript(s.id);
  }

  function commitRename(value: string): void {
    setRenaming(false);
    const id = currentScript().id;
    scripts.renameScript(id, value);
    const s = scripts.loadScript(id);
    if (!s) return;
    notifyScriptRenamed(id);
    props.onScriptChange?.({ kind: "renamed", scriptId: id });
    setCurrentScript(s);
  }

  /** A new Community post in Technical Analysis holding the script's code (and the chart it runs on). */
  function shareScript(): void {
    const s = builtin() ?? currentScript();
    const fence = scripts.scriptLanguage(s) === "pine" ? "pine" : "js";
    requestShare({ to: "c:general", attach: true, title: s.name, body: `\`\`\`${fence}\n` + s.source.trim() + "\n```\n" });
  }

  function exportScript(): void {
    const s = builtin() ?? currentScript();
    const pine = scripts.scriptLanguage(s) === "pine";
    void saveFile(`${s.name.replace(/[\\/:*?"<>|]/g, "_")}.${pine ? "pine" : "js"}`, s.source, pine ? "text/plain" : "text/javascript");
  }

  function importScript(file: File): void {
    void file.text().then((text) => {
      const name = file.name.replace(/\.[^.]*$/, "") || "Imported script";
      // A .js/.mjs/.ts file is a legacy JavaScript script (read-only); anything else is Pine.
      const s = scripts.createScript(name, text, scripts.languageOfFile(file.name));
      openScript(s.id);
    });
  }

  /** Open script… pick: the stored script, made the current one. */
  function openFromList(id: string): void {
    setOpenDialog(false);
    openScript(id);
    setMinimized(false);
  }

  /** Script menu "Delete script": the current one (a built-in cannot be deleted). */
  function deleteScript(): void {
    if (builtin()) return;
    const { id, name } = currentScript();
    askDeleteScript(id, name);
  }

  /** Asks first (reference rule): the source cannot be had back. */
  function askDeleteScript(id: string, name: string): void {
    const charts = chartsShowingScript(id);
    confirmDelete({
      title: "Delete script?",
      text: charts
        ? translatePlural(
            charts,
            {
              one: "\"{1}\" will be deleted with its source code, and removed from {0} chart. This cannot be undone.",
              other: "\"{1}\" will be deleted with its source code, and removed from {0} charts. This cannot be undone.",
            },
            charts,
            name,
          )
        : translateWith("\"{0}\" will be deleted with its source code. This cannot be undone.", name),
      // The charts drop its studies on the store's notice (editor-placements).
      onConfirm: () => scripts.deleteScript(id),
    });
  }
  // The script the editor holds was deleted (here or in another window): the next stored one, or a fresh template.
  const offDeleted = scripts.onScriptDeleted((id) => {
    const s = currentScript();
    if (s.id !== id) return;
    log("info", translateWith("\"{0}\" deleted.", s.name));
    // Behind a built-in: the script to come back to, the built-in stays shown.
    if (builtin()) {
      const shown = scripts.currentScriptId();
      setCurrentScript(scripts.ensureCurrentScript());
      if (shown) scripts.setCurrentScriptId(shown);
      return;
    }
    const next = scripts.listScripts().find((m) => scripts.loadScript(m.id));
    if (next) openScript(next.id);
    else {
      const fresh = scripts.ensureCurrentScript();
      setCurrentScript(fresh);
      setIsStrategy(!!fresh.meta?.strategy);
    }
  });
  onCleanup(offDeleted);

  // Pin the console to its newest entry.
  createEffect(() => {
    logs();
    if (consoleRef) consoleRef.scrollTop = consoleRef.scrollHeight;
  });

  createEffect(() => {
    kv.setItem(HEIGHT_KEY, String(Math.round(height())));
    kv.setItem(MINIMIZED_KEY, minimized() ? "1" : "0");
    kv.setItem(CONSOLE_KEY, consoleOpen() ? "1" : "0");
  });

  /** Parent is the chart-pane flex column (chart canvas + this + BottomBar). */
  const maxHeight = () => Math.max(MIN_HEIGHT, (rootRef?.parentElement?.clientHeight ?? 0) - CHART_MIN);

  function beginResize(e: MouseEvent) {
    if (minimized() || maximized()) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = height();
    const maxH = maxHeight();
    const onMove = (ev: MouseEvent) =>
      setHeight(Math.min(maxH, Math.max(MIN_HEIGHT, startH + (startY - ev.clientY))));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "row-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  const styleHeight = () => {
    if (maximized() || detached() || rightDock()) return "100%";
    if (minimized()) return "auto"; // header only
    return `${height()}px`;
  };

  // ── Shared controls (the bottom drawer's header, the right panel's toolbar) ─
  /** Script name: the rename field, or the button opening the script menu. */
  const nameControl = (iconSize = 18, chevron = 12) => (
    <Show
      when={!renaming()}
      fallback={
        <input
          class="oak-panel__rename-input"
          value={currentScript().name}
          ref={(el) => setTimeout(() => { el.focus(); el.select(); })}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename((e.currentTarget as HTMLInputElement).value);
            else if (e.key === "Escape") setRenaming(false);
          }}
          onBlur={(e) => commitRename((e.currentTarget as HTMLInputElement).value)}
        />
      }
    >
      <button
        ref={nameBtn}
        type="button"
        class="oak-panel__name-btn"
        aria-haspopup="menu"
        aria-expanded={menuOpen()}
        onClick={() => setMenuOpen((o) => !o)}
      >
        <span class="oak-panel__logo">
          <Icon name="oak-script-wave" size={iconSize} />
        </span>
        <span class="oak-panel__title">{shownName()}</span>
        <svg width={chevron} height={chevron} viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M2.5 7.5 6 4l3.5 3.5" stroke="currentColor" stroke-width="1.2" />
        </svg>
      </button>
    </Show>
  );

  const onChartLabel = () => (!builtin() && onChart() ? "Remove from chart" : "Add to chart");

  /** "Add to chart": the drawer's compact text button, or (right panel) the reference's bordered button with a play icon. */
  const addToChartButton = (large = false) => (
    <button
      type="button"
      class={large ? "scr-light-btn scr-light-btn--secondary" : "oak-panel__action-btn"}
      disabled={!canAddToChart() && !removeFromChart()}
      title={canAddToChart() || removeFromChart() ? undefined : "JavaScript scripts cannot run. Rewrite it in Pine Script v6."}
      onClick={toggleOnChart}
    >
      <Show when={large && onChartLabel() === "Add to chart"}>
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <path
            fill="currentColor"
            fill-rule="evenodd"
            d="m10.82 6.82 8.16 6.8a.5.5 0 0 1 0 .76l-8.16 6.8a.5.5 0 0 1-.82-.38V7.2c0-.42.5-.65.82-.38m8.8 6.03c.72.6.72 1.7 0 2.3l-8.16 6.8A1.5 1.5 0 0 1 9 20.8V7.2a1.5 1.5 0 0 1 2.46-1.15z"
          />
        </svg>
      </Show>
      <span class={large ? "scr-light-btn-text" : undefined}>{onChartLabel()}</span>
    </button>
  );

  const moreButton = (large = false) => (
    <Tooltip text="More" side="top">
      <button
        ref={moreBtn}
        type="button"
        class={large ? "scr-light-btn scr-light-btn--secondary is-icon-only oak-panel__more-btn" : "oak-panel__chrome-btn oak-panel__more-btn"}
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={moreOpen()}
        onClick={() => setMoreOpen((o) => !o)}
      >
        <Icon name="dt-more" size={large ? 24 : 22} />
        {/* The release notes of this engine version are not read yet. */}
        <Show when={releaseNotesNew()}>
          <span class="oak-panel__more-dot" aria-hidden="true" />
        </Show>
      </button>
    </Tooltip>
  );

  /** The reference's Save: flushes the editor's autosave now (the source is already persisted on a short delay). */
  const saveButton = () => (
    <Tooltip text="Save script" side="top">
      <button type="button" class="scr-light-btn oak-panel__save-btn" onClick={() => editorApi?.save()}>
        <Icon name="scr-save" size={24} />
        <span class="scr-light-btn-text">Save</span>
      </button>
    </Tooltip>
  );

  return (
    <section
      ref={rootRef}
      class={detached() ? "oak-panel oak-panel--detached" : rightDock() ? "oak-panel oak-panel--side" : "oak-panel"}
      style={{ height: styleHeight() }}
      aria-label="Pine Editor"
    >
      <Show when={!minimized() && !maximized() && !detached() && !rightDock()}>
        <div
          class="oak-panel__resizer"
          onMouseDown={beginResize}
          role="separator"
          aria-orientation="horizontal"
          title="Resize"
        />
      </Show>
      <Show
        when={rightDock()}
        fallback={
          /* Bottom drawer (and its editor window): the compact header. */
          <header class="oak-panel__header">
            <div class="oak-panel__header-left">{nameControl()}</div>
            <div class="oak-panel__header-right">
              {addToChartButton()}
              {moreButton()}
              <Show when={!detached()}>
                <Tooltip text={otherPlacement()} side="top">
                  <button
                    type="button"
                    class="oak-panel__chrome-btn"
                    aria-label={otherPlacement()}
                    onClick={() => setPineEditorPlacement(rightDock() ? "bottom" : "right")}
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <rect x="2" y="3" width="12" height="10" rx="1" stroke="currentColor" stroke-width="1.2" />
                      <path d="M10 3v10" stroke="currentColor" stroke-width="1.2" />
                    </svg>
                  </button>
                </Tooltip>
                <Tooltip text={minimized() ? "Restore" : "Minimize"} side="top">
                  <button
                    type="button"
                    class="oak-panel__chrome-btn"
                    aria-label={minimized() ? "Restore" : "Minimize"}
                    onClick={() => {
                      setMaximized(false);
                      setMinimized((m) => !m);
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d={minimized() ? "M4 9.5 8 5.5l4 4" : "M4 6.5l4 4 4-4"} stroke="currentColor" stroke-width="1.2" />
                    </svg>
                  </button>
                </Tooltip>
                <Tooltip text={maximized() ? "Restore" : "Maximize"} side="top">
                  <button
                    type="button"
                    class="oak-panel__chrome-btn"
                    aria-label={maximized() ? "Restore" : "Maximize"}
                    onClick={() => {
                      setMinimized(false);
                      setMaximized((m) => !m);
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <Show
                        when={maximized()}
                        fallback={<rect x="3.5" y="3.5" width="9" height="9" stroke="currentColor" stroke-width="1.2" />}
                      >
                        <path d="M5.5 3.5h7v7M3.5 5.5h7v7h-7z" stroke="currentColor" stroke-width="1.2" />
                      </Show>
                    </svg>
                  </button>
                </Tooltip>
                <Tooltip text={translateAs("Close", "action")} side="top">
                  <button type="button" class="oak-panel__chrome-btn" aria-label="Close" onClick={props.onClose}>
                    <Icon name="tab-close" size={16} />
                  </button>
                </Tooltip>
              </Show>
            </div>
          </header>
        }
      >
        {/* Right split-view panel: the same header as the Screener's, Macro Maps' and Yield Curves' — a move
            button, the panel title, then collapse / fullscreen / close; the script's own controls sit in the
            toolbar below. */}
        <header class="scr-panel-header">
          <div class="scr-panel-title-block">
            <Show when={!pineEditorPanel.fullscreen()}>
              <button
                type="button"
                class="scr-light-btn scr-light-btn--ghost is-icon-only"
                title={overlay() ? "Move overlay to split-view" : "Move split-view to overlay"}
                aria-label={overlay() ? "Move overlay to split-view" : "Move split-view to overlay"}
                onClick={() => pineEditorPanel.setMode(overlay() ? "split" : "overlay")}
              >
                <Icon name={overlay() ? "scr-overlay-to-split" : "scr-split-to-overlay"} size={28} />
              </button>
            </Show>
            <div class="scr-panel-title">{translate("Pine Editor")}</div>
          </div>
          <div class="scr-panel-buttons">
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              title={translate("Collapse panel")}
              aria-label={translate("Collapse panel")}
              onClick={() => pineEditorPanel.collapse()}
            >
              <Icon name="st-footer-collapse-panel" size={28} />
            </button>
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              title={pineEditorPanel.fullscreen() ? translate("Restore panel") : translate("Fullscreen mode")}
              aria-label={pineEditorPanel.fullscreen() ? "Restore panel" : "Fullscreen mode"}
              onClick={() => {
                // Fullscreen is a split-view state: from the overlay, leave it first (set true explicitly, don't
                // re-read the signal the mode reset just cleared).
                if (overlay()) {
                  pineEditorPanel.setMode("split");
                  pineEditorPanel.setFullscreen(true);
                } else {
                  pineEditorPanel.setFullscreen(!pineEditorPanel.fullscreen());
                }
              }}
            >
              <Icon name={pineEditorPanel.fullscreen() ? "scr-panel-restore" : "scr-panel-fullscreen"} size={28} />
            </button>
            <button
              type="button"
              class="scr-light-btn scr-light-btn--ghost is-icon-only"
              title={translateAs("Close", "action")}
              aria-label="Close"
              onClick={props.onClose}
            >
              <Icon name="scr-panel-close" size={28} />
            </button>
          </div>
        </header>
        <div class="oak-panel__toolbar">
          <div class="oak-panel__toolbar-left">
            {nameControl(28, 16)}
            {addToChartButton(true)}
            {saveButton()}
          </div>
          <div class="oak-panel__toolbar-right">{moreButton(true)}</div>
        </div>
      </Show>
      <input
        ref={importInputRef}
        type="file"
        accept=".pine,.txt,.js,.mjs,.ts,text/plain,text/javascript"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = (e.currentTarget as HTMLInputElement).files?.[0];
          if (file) importScript(file);
          (e.currentTarget as HTMLInputElement).value = "";
        }}
      />
      <Show when={menuOpen()}>
        <PineEditorMenu
          anchor={nameBtn}
          scriptsList={scripts.recentScripts((id) => {
            const t = builtinTypeOf(id);
            return t ? builtinName(t) : pluginScript(id)?.name;
          })}
          currentId={shownId()}
          readOnly={builtin() !== null}
          onSave={() => editorApi?.save()}
          onSelect={openScript}
          onCopy={copyScript}
          onShare={COMMUNITY_ENABLED ? shareScript : undefined}
          onRename={() => setRenaming(true)}
          onMoveToBottom={rightDock() ? () => setPineEditorPlacement("bottom") : undefined}
          onCreateNew={createNewScript}
          onBuiltin={() => setBuiltinDialog(true)}
          onOpen={() => setOpenDialog(true)}
          onExport={exportScript}
          onImport={() => importInputRef?.click()}
          onDelete={deleteScript}
          onClose={() => setMenuOpen(false)}
        />
      </Show>
      <Show when={moreOpen()}>
        <PineEditorMoreMenu
          anchor={moreBtn}
          openEditor={
            !props.onOpenEditor
              ? []
              : detached()
                ? ["in-place"]
                : isTauri()
                  ? ["window", "tab"]
                  : ["tab"]
          }
          onOpenEditor={(where) => props.onOpenEditor?.(where)}
          onEditorSettings={() => setSettingsOpen(true)}
          onLogs={() => (props.onLogs ? props.onLogs(currentScript().id) : openScriptLogs({ scriptId: currentScript().id }))}
          onCommandPalette={() => {
            setMinimized(false);
            editorApi?.commandPalette();
          }}
          onShortcuts={props.placement === "window" ? undefined : () => setShortcutsOpen(true)}
          onClose={() => setMoreOpen(false)}
        />
      </Show>
      <Show when={settingsOpen()}>
        <EditorSettingsDialog onClose={() => setSettingsOpen(false)} />
      </Show>
      <Show when={builtin() && !minimized()}>
        <div
          class="oak-panel__readonly"
          role="note"
          data-qa-id="pine-editor-readonly"
          data-source-language={builtin()?.language}
          data-source-runnable={builtin() ? String(builtin()!.runnable) : undefined}
        >
          <span class="oak-panel__readonly-icon" aria-hidden="true">
            <svg viewBox="0 0 18 18" width="22" height="22">
              <path fill="currentColor" fill-rule="evenodd" d="M9 1a8 8 0 1 1 0 16A8 8 0 0 1 9 1Zm-.9 3.5h1.8l-.3 6.2H8.4l-.3-6.2ZM9 12a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z" />
            </svg>
          </span>
          <span>
            <span class="oak-panel__readonly-header">This script is read-only.</span>
            <span>To edit its code you can</span>
            <a class="oak-panel__readonly-link" role="button" onClick={copyBuiltinQuick}>make a copy.</a>
          </span>
        </div>
      </Show>
      <Show when={!builtin() && !scriptIsPine() && !minimized()}>
        <div class="oak-panel__readonly" role="note" data-qa-id="pine-editor-legacy">
          <span class="oak-panel__readonly-icon" aria-hidden="true">
            <svg viewBox="0 0 18 18" width="22" height="22">
              <path fill="currentColor" fill-rule="evenodd" d="M9 1a8 8 0 1 1 0 16A8 8 0 0 1 9 1Zm-.9 3.5h1.8l-.3 6.2H8.4l-.3-6.2ZM9 12a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z" />
            </svg>
          </span>
          <span>
            <span class="oak-panel__readonly-header">This script is read-only.</span>
            <span>Export it and rewrite it in Pine Script v6.</span>
            <a class="oak-panel__readonly-link" role="button" onClick={exportScript}>Export script…</a>
          </span>
        </div>
      </Show>
      <Show when={builtinDialog()}>
        <BuiltinScriptDialog onPick={(t) => void newFromBuiltin(t)} onClose={() => setBuiltinDialog(false)} />
      </Show>
      <Show when={openDialog()}>
        <OpenScriptDialog
          currentId={builtin() ? "" : currentScript().id}
          onPick={openFromList}
          onDelete={askDeleteScript}
          onClose={() => setOpenDialog(false)}
        />
      </Show>
      <Show when={!minimized()}>
        <div class="oak-panel__body">
          <Suspense fallback={<div class="ot-empty-state">Loading editor…</div>}>
            <PineEditor
              theme={props.theme}
              scriptId={currentScript().id}
              readOnly={
                builtin()
                  ? { id: shownId(), source: builtin()!.source, language: builtin()!.language }
                  : !scriptIsPine()
                    ? { id: currentScript().id, source: currentScript().source, language: "javascript" }
                    : null
              }
              onCursor={(line, col) => setCursor({ line, col })}
              onSaved={(scriptId, source) => void compileScript(scriptId, source)}
              onReady={(api) => {
                editorApi = api;
                replayPineDiagnostics(shownId());
              }}
              onOpenScript={() => setOpenDialog(true)}
              onOpenEditor={!detached() && props.onOpenEditor ? (where) => props.onOpenEditor?.(where) : undefined}
              canOpenWindow={isTauri()}
            />
          </Suspense>
        </div>
        <Show when={consoleOpen()}>
          <div class="oak-console" ref={consoleRef} role="log" aria-label="Pine console">
            <For each={logs()}>
              {(e) => (
                <div class={"oak-console__row" + (e.kind === "error" ? " oak-console__row--error" : "")}>
                  <span class="oak-console__time">{e.time}</span>
                  <span class="oak-console__msg">
                    <Show when={e.loc}>
                      <span class="oak-console__badge">{translateWith("Error at {0}:{1}", e.loc!.line, e.loc!.col)}</span>
                    </Show>
                    {e.text}
                  </span>
                </div>
              )}
            </For>
          </div>
        </Show>
        <footer class="oak-panel__status">
          <div class="oak-panel__status-left">
            <Tooltip text="Console" side="top">
              <button
                type="button"
                class="oak-panel__chrome-btn"
                aria-label="Console"
                aria-pressed={consoleOpen()}
                onClick={() => setConsoleOpen((o) => !o)}
              >
                <Icon name="oak-console" size={16} />
              </button>
            </Tooltip>
          </div>
          <div class="oak-panel__status-right">
            <Show when={detached()}>
              <Tooltip
                text={props.linked ? "Linked with chart, all is fine." : "Link with chart was lost. Open the editor in the closed tab to relink."}
                side="top"
              >
                <span class="oak-panel__status-item oak-panel__link" classList={{ "is-linked": !!props.linked }} data-qa-id="pine-editor-link-status">
                  {props.linked ? "Linked" : "Unlinked"}
                  <span class="oak-panel__link-mark">
                    <Icon name="oak-linked" size={14} />
                  </span>
                </span>
              </Tooltip>
            </Show>
            <Show when={fullRun()}>
              {(reason) => (
                <Tooltip text={translateWith("Live updates recalculate every bar: {0}", translate(reason()))} side="top">
                  <span class="oak-panel__status-item">Full recalculation</span>
                </Tooltip>
              )}
            </Show>
            <Show when={cursor()}>
              {(c) => (
                <span class="oak-panel__status-item">{translateWith("Line {0}, Col {1}", c().line, c().col)}</span>
              )}
            </Show>
            <span class="oak-panel__status-item" data-no-translate>{ENGINE_LABEL}</span>
          </div>
        </footer>
      </Show>
    </section>
  );
}

