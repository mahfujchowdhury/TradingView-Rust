/*
 * user-scripts — bridges kv-stored legacy JavaScript indicators into the indicator
 * registry as dynamic entries with id `user:<scriptId>`. registry.ts routes
 * those ids here, so the whole existing pipeline (controller, layer, settings
 * dialog, legend, object tree, alerts) treats a user script like any shipped
 * indicator.
 *
 * The pipeline calls `entry.calculate(bars, inputs, context)` synchronously, but user
 * code runs in the execution worker. The adapter closes the gap with a
 * stale-while-revalidate cache: calculate() returns the last worker result
 * immediately and, when the staleness key (bars tip + inputs) has moved,
 * schedules an async worker run; a fresh result fires PINE_EDITOR_UPDATED_EVENT
 * and ChartView re-renders — now hitting the cache. Runs are serialized per
 * study instance on a chart (a newer request supersedes a queued one), so a
 * live-tick burst costs at most one in-flight run plus one queued. Each
 * instance keeps its own result: two instances (or two charts) of a script
 * with different inputs or bars do not overwrite each other. The worker keeps
 * the run of each instance too (engine.update): a live update sends the
 * changed bars only, and the script calculates the newest bars when it can.
 *
 * One entry OBJECT per script, mutated in place on recompile — every layer
 * re-reads plotConfig etc. from the entry on render, so non-structural shape
 * changes apply on the next render. An overlay flip is structural (the pane
 * assignment is fixed at add time) and is flagged so ChartView refresh()es
 * the study instead.
 */
import type { IndicatorRegistryEntry } from "lightweight-charts-indicators";
import type { ChartContext, LogEntry } from "oakscriptjs/script";
import * as scripts from "../../../data/script-store";
import { ScriptEngineError } from "../../pine-editor/engine-error";
import { pineEngineHost } from "../../pine/engine";
import { lowerTimeframeData, lowerTimeframePlan } from "../../pine/lower-timeframe";
import type { ScriptBar, ScriptCompiledMeta } from "../../pine-editor/engine-types";
import { BUILTIN_SOURCES, externalSource } from "oakscriptjs";
import type { StudyCalcContext } from "./indicator-layer";
import { addRequests, enterScope, noRequests, readRequests, seriesOf, type SymbolRequests } from "./symbol-requests";
import { emitAppEvent, type AppEvents } from "../../../data/app-events";
import { onPluginScriptsChanged } from "../../../data/plugin-scripts";
import { USER_INDICATOR_PREFIX } from "./script-studies";

export { scriptIdOfStudy, USER_INDICATOR_PREFIX } from "./script-studies";

export const PINE_EDITOR_UPDATED_EVENT = "pine-editor-updated" as const;

export type ScriptUpdatedDetail = AppEvents[typeof PINE_EDITOR_UPDATED_EVENT];

/** The run error of a stored non-Pine (legacy JavaScript) script: only Pine is a runtime, so the chart shows the
 *  study as blocked instead of running it in the legacy JavaScript worker. */
export const LEGACY_JAVASCRIPT_READ_ONLY = "legacy_javascript_read_only";

export function isUserIndicatorId(id: string): boolean {
  return id.startsWith(USER_INDICATOR_PREFIX);
}

export function userIndicatorId(scriptId: string): string {
  return USER_INDICATOR_PREFIX + scriptId;
}

/** Window event: open an PineScript in the editor panel ({ scriptId }). */
export const PINE_EDITOR_OPEN_EVENT = "pine-editor-open" as const;

const EMPTY_RESULT = { metadata: { title: "", overlay: true }, plots: {} };
/** What calculate() returns while the study waits for its first result (worker run, other symbols' bars): the chart
 *  shows the study as loading. */
const PENDING_RESULT = { ...EMPTY_RESULT, pending: true };

type QueuedRun = {
  bars: ScriptBar[];
  inputs: Record<string, unknown>;
  chart: ChartContext | undefined;
  key: string;
  /** Pine source after the host's lower-timeframe rewrite (undefined: as written). */
  source?: string;
};

/** Run state of one study instance on one chart. */
type Run = {
  /** Staleness key `result` was computed for (null = nothing computed). */
  key: string | null;
  result: unknown | null;
  /** The series `result` was calculated on (seriesOf). */
  resultSeries: string | null;
  running: boolean;
  queued: QueuedRun | null;
  /** Bars of other symbols the script asked for (`request.security`): given with every run. */
  requests: SymbolRequests;
  /** Message of the failed run for `key` (null = it did not fail). */
  error: string | null;
  /** Why the last run calculated every bar instead of the newest ones (null: it did not). */
  fullRunReason: string | null;
};

type Runtime = {
  entry: IndicatorRegistryEntry;
  /** Source last compiled by the Rust Pine engine (null = not compiled there). */
  pineSource: string | null;
  /** Runs by `${chartId}|${studyId}`. */
  runs: Map<string, Run>;
};

const runtimes = new Map<string, Runtime>();

/** Cheap change detector: history loads/prepends move length, live ticks move
 *  the tip's time/close, settings move the inputs. */
function stalenessKey(bars: ScriptBar[], inputs: Record<string, unknown>): string {
  const last = bars[bars.length - 1];
  const first = bars[0];
  return `${bars.length}:${first?.time}:${last?.time}:${last?.close}:${JSON.stringify(inputs)}`;
}

function dispatchUpdated(scriptId: string, structural: boolean): void {
  emitAppEvent(PINE_EDITOR_UPDATED_EVENT, { scriptId, structural });
}

/** Mutate the shared entry object to the given compiled meta (or the stored
 *  fallback when a script has never compiled). */
function applyMeta(entry: IndicatorRegistryEntry, name: string, meta: ScriptCompiledMeta | undefined): void {
  const e = entry as unknown as Record<string, unknown>;
  e.name = name;
  e.shortName = meta?.shortTitle ?? name;
  e.overlay = meta?.overlay ?? true;
  e.metadata = {
    title: meta?.title ?? name,
    shortTitle: meta?.shortTitle ?? name,
    overlay: meta?.overlay ?? true,
  };
  e.inputConfig = meta?.inputConfig ?? [];
  e.plotConfig = meta?.plotConfig ?? [];
  e.hlineConfig = meta?.hlineConfig;
  e.fillConfig = meta?.fillConfig;
  e.shapeConfig = meta?.shapeConfig;
  e.barColorConfig = meta?.barColorConfig;
  e.arrowConfig = meta?.arrowConfig;
  e.plotCandleConfig = meta?.candleConfig;
  e.markerDrawing = meta?.markerDrawing;
  // Kinds seen in the runs stay (the declaration run makes no drawing: the kinds come with the results).
  e.drawingKinds = [...new Set([...((e.drawingKinds as string[] | undefined) ?? []), ...(meta?.drawingKinds ?? [])])];
  e.outputs = meta?.outputs;
  e.defaultInputs = meta?.defaultInputs ?? {};
  e.alertConditions = meta?.alertConditions;
  e.hasAlertFunction = meta?.hasAlertFunction;
  e.usesVisibleRange = meta?.usesVisibleRange;
}

async function runInWorker(
  rt: Runtime,
  run: Run,
  runKey: string,
  scriptId: string,
  bars: ScriptBar[],
  inputs: Record<string, unknown>,
  chart: ChartContext | undefined,
  key: string,
  source?: string,
): Promise<void> {
  const script = scripts.loadScript(scriptId);
  const requests = run.requests.list;
  // The first compile of the script may move its study to or from a pane of its own.
  let structural = false;
  try {
    if (!script) throw new ScriptEngineError({ message: "Script no longer exists." });
    if (scripts.scriptLanguage(script) === "pine") {
      const engine = pineEngineHost;
      if (rt.pineSource !== script.source) {
        const compiled = await engine.compile(scriptId, script.source);
        if (!compiled.success || !compiled.meta) {
          const message = compiled.diagnostics.map((d) => d.message).join("\n");
          throw new Error(message || "pine_compile_failed");
        }
        rt.pineSource = script.source;
        scripts.saveCompiledMeta(scriptId, compiled.meta);
        structural = (rt.entry.overlay ?? true) !== compiled.meta.overlay;
        applyMeta(rt.entry, script.name, compiled.meta);
      }
      const runSource = source ?? script.source;
      const out = chart
        ? await engine.update(scriptId, runSource, bars, inputs, chart)
        : await engine.update(scriptId, runSource, bars, inputs);
      if (out.runtimeErrors?.length) throw new Error(out.runtimeErrors.map((error) => error.message).join("\n"));
      run.result = out.result;
      run.resultSeries = seriesOf(chart);
      run.fullRunReason = out.fullRunReason;
      noteDrawingKinds(rt.entry, run.result);
      run.key = key;
      run.error = null;
    } else {
      // Legacy JavaScript is read-only at runtime: the legacy JavaScript engine is never asked to run it. The empty,
      // non-pending result replaces any stale plots and the structured error tells the study why it is blocked.
      run.result = EMPTY_RESULT;
      run.resultSeries = seriesOf(chart);
      run.fullRunReason = null;
      run.key = key;
      run.error = LEGACY_JAVASCRIPT_READ_ONLY;
    }
  } catch (err) {
    const missing = err instanceof ScriptEngineError ? err.detail.missing : undefined;
    if (missing?.length) {
      // The script reads other symbols: ask the chart for them and run again once they are loaded.
      addRequests(requests, missing);
      run.key = null;
      return;
    }
    // Cache the failure under this key too — otherwise every render would
    // re-schedule a doomed run in a hot loop.
    run.result = null;
    run.key = key;
    run.error = err instanceof Error ? err.message : String(err);
    console.warn(`[pine-editor] "${scriptId}" run failed:`, err instanceof Error ? err.message : err);
  } finally {
    run.running = false;
    const next = run.queued;
    run.queued = null;
    if (next && next.key !== run.key) {
      run.running = true;
      if (structural) dispatchUpdated(scriptId, true);
      void runInWorker(rt, run, runKey, scriptId, next.bars, next.inputs, next.chart, next.key, next.source);
    } else {
      dispatchUpdated(scriptId, structural);
    }
  }
}

/** The kinds of drawings a run created join the entry's (the Style tab lists one row per kind). */
function noteDrawingKinds(entry: IndicatorRegistryEntry, result: unknown): void {
  const kinds = (result as { drawingKinds?: string[] } | null)?.drawingKinds;
  if (!kinds?.length) return;
  const e = entry as unknown as { drawingKinds?: string[] };
  const have = new Set(e.drawingKinds ?? []);
  if (kinds.every((k) => have.has(k))) return;
  e.drawingKinds = [...new Set([...have, ...kinds])];
}

function makeCalculate(scriptId: string): IndicatorRegistryEntry["calculate"] {
  return (bars: unknown, inputs?: unknown, ctx?: unknown) => {
    const rt = runtimes.get(scriptId);
    if (!rt) return EMPTY_RESULT;
    const typedBars = bars as ScriptBar[];
    const typedInputs = (inputs ?? {}) as Record<string, unknown>;
    // The chart context without the app's own fields and the accessors (functions do not cross to the worker: the
    // lower-timeframe bars and chart events accessors of the profile studies neither).
    const { chartId, studyId, heikinAshi: _heikinAshi, bars: symbolBars, symbolInfo, events: symbolEvents, ...withFns } = (ctx ?? {}) as Partial<StudyCalcContext>;
    const chart = Object.fromEntries(Object.entries(withFns).filter(([, v]) => typeof v !== "function")) as typeof withFns;
    const runKey = `${chartId ?? ""}|${studyId ?? ""}`;
    let run = rt.runs.get(runKey);
    if (!run) rt.runs.set(runKey, (run = { key: null, result: null, resultSeries: null, running: false, queued: null, requests: noRequests(), error: null, fullRunReason: null }));
    // The result before stays while a run calculates on the same series (a live update, more history); on another
    // series it would be drawn on bars it was not calculated on (#308): the study shows loading instead.
    const kept = run.resultSeries === seriesOf(chart) ? run.result : null;
    // Bars of the other symbols the script reads: read on every calculation (the chart loads them and keeps
    // them while a study reads them); one not loaded yet holds the run until it arrives.
    enterScope(run.requests, `${seriesOf(chart)}|${JSON.stringify(typedInputs)}`);
    const read = readRequests(run.requests.list, symbolBars, symbolInfo, symbolEvents);
    if (!read) return kept ?? PENDING_RESULT;
    const { key: symbolsKey } = read;
    // PineWASM resamples the chart feed upwards only: a lower-timeframe
    // request.security on the chart symbol would abort the run. Serve those
    // calls from the chart's lower-timeframe bars through the host lane.
    let runChart = chart;
    let runSource: string | undefined;
    let lowerKey = "";
    const currentScript = scripts.loadScript(scriptId);
    if (currentScript && scripts.scriptLanguage(currentScript) === "pine" && symbolBars && chart.tickerid) {
      const plan = lowerTimeframePlan(currentScript.source, chart);
      if (plan) {
        const lower = lowerTimeframeData(plan, typedBars, chart.timeframe, (request) => symbolBars(request.symbol, request.timeframe));
        if (!lower) return kept ?? PENDING_RESULT;
        runChart = { ...chart, requestData: lower.data } as typeof chart;
        runSource = plan.source;
        lowerKey = lower.key;
      }
    }
    // Source inputs naming another source of the chart (study on study): its values take part in the cache key, so a
    // change to the source invalidates the cached result.
    let sourcesKey = "";
    for (const v of Object.values(typedInputs)) {
      if (typeof v !== "string" || BUILTIN_SOURCES.has(v)) continue;
      const values = externalSource(v);
      if (!values) continue;
      const arr = Array.from(values);
      sourcesKey += `|${v}:${arr.length}:${arr[arr.length - 1]}:${arr.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0)}`;
    }
    const key = `${stalenessKey(typedBars, typedInputs)}:${JSON.stringify(runChart)}${symbolsKey}${sourcesKey}${lowerKey}`;
    if (run.key !== key) {
      // Snapshot the array (ChartView mutates `raw` in place on live ticks).
      const snapshot = typedBars.slice();
      if (run.running) {
        run.queued = { bars: snapshot, inputs: typedInputs, chart: runChart, key, source: runSource };
      } else {
        run.running = true;
        void runInWorker(rt, run, runKey, scriptId, snapshot, typedInputs, runChart, key, runSource);
      }
    }
    // The run for these bars and inputs failed: the chart shows the error with the study.
    if (run.error !== null && run.key === key) throw new Error(run.error);
    if (run.key === key) return run.result ?? EMPTY_RESULT;
    return kept ?? PENDING_RESULT;
  };
}

/** Resolve `user:<scriptId>` to its dynamic registry entry (undefined when
 *  the script was deleted). Called by registry.getIndicatorEntry. */
export function getUserIndicatorEntry(id: string): IndicatorRegistryEntry | undefined {
  // `id` is a type id (registry.getIndicatorEntry drops the instance suffix).
  if (!isUserIndicatorId(id)) return undefined;
  const scriptId = id.slice(USER_INDICATOR_PREFIX.length);
  const existing = runtimes.get(scriptId);
  if (existing) return existing.entry;

  const script = scripts.loadScript(scriptId);
  if (!script) return undefined;
  const entry = {
    id,
    group: "community",
    category: "Trend",
    calculate: makeCalculate(scriptId),
  } as unknown as IndicatorRegistryEntry;
  applyMeta(entry, script.name, script.meta);
  runtimes.set(scriptId, { entry, pineSource: null, runs: new Map() });
  return entry;
}

/** Editor-side hook: a script was renamed — refresh the entry's display name
 *  (dialog rows, object tree). The legend keeps showing the script-declared
 *  metadata title. */
export function notifyScriptRenamed(scriptId: string): void {
  const rt = runtimes.get(scriptId);
  if (!rt) return;
  const script = scripts.loadScript(scriptId);
  if (!script) return;
  applyMeta(rt.entry, script.name, script.meta);
  dispatchUpdated(scriptId, false);
}

/** Messages of the failed runs of a script (one per chart and study showing it): the coding-agent tools give them. */
export function userScriptErrors(scriptId: string): string[] {
  const rt = runtimes.get(scriptId);
  return rt ? [...rt.runs.values()].flatMap((r) => (r.error ? [r.error] : [])) : [];
}

/** Why a script recalculates every bar on the live updates of a chart showing it (null: it does not, or it is on no
 *  chart): the script editor shows it. */
export function userScriptFullRunReason(scriptId: string): string | null {
  const rt = runtimes.get(scriptId);
  if (!rt) return null;
  for (const r of rt.runs.values()) if (r.fullRunReason !== null) return r.fullRunReason;
  return null;
}

/** Editor-side hook: a script was deleted — drop its cached runtime so the
 *  registry stops resolving `user:<scriptId>` (charts skip unknown ids). */
export function dropUserScriptRuntime(scriptId: string): void {
  runtimes.delete(scriptId);
}

// A plugin sent another version of its script, or took it back: its entry is built again from the new source (the
// charts showing it refresh their studies, window-events.ts).
onPluginScriptsChanged((ids) => {
  for (const id of ids) runtimes.delete(id);
  void compilePluginScripts(ids);
});

/** Compile the Pine scripts a plugin sent: a stored script has the meta of its last compile, a plugin's has none
 *  yet, and without its plots an alert or the screener cannot use a script that is on no chart. A non-Pine plugin
 *  script is read-only at runtime, so it is never compiled here. */
async function compilePluginScripts(ids: Iterable<string>): Promise<void> {
  for (const id of ids) {
    const script = scripts.loadScript(id);
    if (!script || script.meta || scripts.scriptLanguage(script) !== "pine") continue;
    try {
      const compiled = await pineEngineHost.compile(id, script.source);
      if (!compiled.success || !compiled.meta) continue;
      // Sent again meanwhile: that one is compiled in its turn.
      if (scripts.loadScript(id)?.source !== script.source) continue;
      scripts.saveCompiledMeta(id, compiled.meta);
      const rt = runtimes.get(id);
      if (!rt) continue;
      const structural = (rt.entry.overlay ?? true) !== compiled.meta.overlay;
      applyMeta(rt.entry, script.name, compiled.meta);
      dispatchUpdated(id, structural);
    } catch {
      // Its run on a chart shows the error.
    }
  }
}

/** Editor-side hook: the panel compiled `scriptId` (after a save). Persists
 *  the fresh meta, invalidates the cached result and tells charts to redraw
 *  — structurally when the overlay flag flipped (pane move). */
export function notifyScriptCompiled(scriptId: string, meta: ScriptCompiledMeta): void {
  scripts.saveCompiledMeta(scriptId, meta);
  const rt = runtimes.get(scriptId);
  if (!rt) return; // not on any chart — nothing to redraw
  const structural = (rt.entry.overlay ?? true) !== meta.overlay;
  const script = scripts.loadScript(scriptId);
  applyMeta(rt.entry, script?.name ?? meta.title, meta);
  // A Pine script was compiled by the panel just now; the next run reuses that host cache unless the source moved.
  rt.pineSource = script && scripts.scriptLanguage(script) === "pine" ? script.source : null;
  for (const run of rt.runs.values()) {
    run.key = null; // force a fresh run on the next render
    run.result = null; // old plots may not match the new plotConfig
  }
  dispatchUpdated(scriptId, structural);
}

/** The log.*() messages of the last result of a script's study (#323): of study `studyId` (any chart) when given, else
 *  of the first study of the script with a result. Null: no study of the script has a result. */
export function userScriptLogs(scriptId: string, studyId?: string): LogEntry[] | null {
  const rt = runtimes.get(scriptId);
  if (!rt) return null;
  for (const [key, run] of rt.runs) {
    if (studyId !== undefined && key.slice(key.indexOf("|") + 1) !== studyId) continue;
    if (run.result) return (run.result as { logs?: LogEntry[] }).logs ?? [];
  }
  return null;
}

