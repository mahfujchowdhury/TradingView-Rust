/*
 * strategy-entries â€” the backtester's strategy ports as registry entries with
 * id `strategy:<key>`. registry.ts routes those ids here, so a strategy is
 * added, persisted, listed in the legend and recomputed (load, history
 * paging, live bars) by the same pipeline as any indicator.
 *
 * Built-in and community strategies (backtester/scripts, backtester/builtins) have the id `strategy:<key>`; their
 * title, inputs, properties and drawing configs come from the static catalog declarations
 * (backtester/pine-scripts/declarations.json), generated once from the archived JavaScript bodies.
 *
 * A built-in or community key with a converted Pine v6 source
 * (backtester/pine-scripts: `PINE_SCRIPTS`) keeps that same catalog entry but
 * runs the source on PineWASM through window/pine/catalog-strategy.ts, so the
 * id, title, inputs and properties still resolve saved layouts and reports.
 *
 * User strategies (editor panel scripts that declare strategy()) use the same
 * pipeline with key `user:<scriptId>` (id `strategy:user:<scriptId>`): a Pine
 * script runs on PineWASM; a legacy JavaScript one is read-only and reports
 * `legacy_javascript_read_only` instead of reaching the legacy JavaScript worker.
 *
 * `calculate(bars, inputs, { chartId })` is synchronous; the backtest runs in
 * a worker. Same stale-while-revalidate scheme as user-scripts.ts, but the
 * cache is per chart AND strategy (a report belongs to one chart's bars):
 * calculate() returns the last result and schedules a run when the bars or
 * inputs moved; the worker's answer is published to the Strategy Tester store
 * and STRATEGY_UPDATED_EVENT makes that chart re-render.
 */
import type { IndicatorRegistryEntry } from "lightweight-charts-indicators";
import type { ChartContext, LogEntry, StrategyProperties as ScriptStrategyProperties } from "oakscriptjs/script";
import { BacktestFailed, getBacktestClient } from "../../../backtester/client";
import type { StudyCalcContext } from "./indicator-layer";
import { brokerProperties } from "../../../backtester/strategy-properties";
import type { OtherSymbolData } from "../../../backtester/script-data";
import { catalogDeclaration, catalogDeclarations, type CatalogStrategyDeclaration } from "../../../backtester/pine-scripts/declarations";
import { STRATEGIES } from "../../../backtester/strategies";
import { DEFAULT_PROPERTIES, type Bar, type StrategyProperties } from "../../../backtester/types";
import type { BacktestError, BacktestOutput } from "../../../backtester/worker-types";
import * as scripts from "../../../data/script-store";
import { strategyTester } from "../../../data/strategy-tester-store";
import { ScriptEngineError } from "../../pine-editor/engine-error";
import { pineEngineHost } from "../../pine/engine";
import { catalogStrategyTarget, runCatalogStrategy, runPineCatalogStrategy } from "../../pine/catalog-strategy";
import { pineStrategyOutput } from "../../pine/strategy";
import { typeIdOf } from "./study-id";
import { addRequests, enterScope, noRequests, readRequests, seriesOf, type SymbolRequests } from "./symbol-requests";
import { emitAppEvent, type AppEvents } from "../../../data/app-events";
import type { ScriptCompiledMeta } from "../../pine-editor/engine-types";
import { onPluginScriptsChanged } from "../../../data/plugin-scripts";

export const STRATEGY_PREFIX = "strategy:";
/** Study input key holding the strategy() property overrides (initial capital...). */
export const PROPERTIES_INPUT = "__properties";
/** Study input key holding the Settings > Style options (trade marks only, no rerun). */
export const STYLE_INPUT = "__style";
export type StrategyStyle = { tradesOnChart: boolean; signalLabels: boolean; quantity: boolean };
export const DEFAULT_STRATEGY_STYLE: StrategyStyle = { tradesOnChart: true, signalLabels: true, quantity: true };
export function strategyStyleOf(inputs: Record<string, unknown> | null | undefined): StrategyStyle {
  return { ...DEFAULT_STRATEGY_STYLE, ...((inputs?.[STYLE_INPUT] as Partial<StrategyStyle> | undefined) ?? {}) };
}
export const STRATEGY_UPDATED_EVENT = "strategy-report-updated" as const;
export type StrategyUpdatedDetail = AppEvents[typeof STRATEGY_UPDATED_EVENT];

export const isStrategyId = (id: string): boolean => id.startsWith(STRATEGY_PREFIX);
export const strategyId = (key: string): string => STRATEGY_PREFIX + key;
/** Run key of a strategy study: its key plus the instance suffix ("ma-cross#2"),
 *  so each instance has its own backtest and report. */
export const strategyKeyOf = (id: string): string => id.slice(STRATEGY_PREFIX.length);
/** Definition key of a strategy study (instance suffix dropped). */
export const strategyDefKeyOf = (id: string): string => strategyKeyOf(typeIdOf(id));

/** A non-Pine user strategy is read-only at runtime: only Pine runs, so its error never reaches the legacy JavaScript worker. */
const LEGACY_JAVASCRIPT_READ_ONLY = "legacy_javascript_read_only";

/** legacy JavaScript strategies: key `user:<scriptId>`, id `strategy:user:<scriptId>`. */
const USER_KEY_PREFIX = "user:";
export const userStrategyId = (scriptId: string): string => strategyId(USER_KEY_PREFIX + scriptId);
const userScriptIdOf = (key: string): string | null => (key.startsWith(USER_KEY_PREFIX) ? key.slice(USER_KEY_PREFIX.length) : null);

const EMPTY_RESULT = { metadata: { title: "", overlay: true }, plots: {} };
/** What calculate() returns while the study waits for its first result (worker run, other symbols' bars): the chart
 *  shows the study as loading. */
const PENDING_RESULT = { ...EMPTY_RESULT, pending: true };

type Runtime = {
  /** Staleness key of the last requested run. */
  key: string | null;
  running: boolean;
  queued: { bars: Bar[]; inputs: Record<string, unknown>; chart: ChartContext | undefined; heikinAshi: boolean; symbols: OtherSymbolData | undefined; key: string } | null;
  /** Drawing output of the last finished run (legacy JavaScript strategies), what calculate() returns. */
  visuals: unknown;
  /** The series `visuals` was calculated on (seriesOf): on another one it is not drawn. */
  visualsSeries: string | null;
  /** Bars of other symbols the script asked for (`request.security`): given with every run. */
  requests: SymbolRequests;
  /** Why the last run calculated every bar instead of the newest ones (null: it did not, or not known). */
  fullRunReason: string | null;
};

const runtimes = new Map<string, Runtime>();
const entries = new Map<string, IndicatorRegistryEntry>();

function stalenessKey(bars: Bar[], inputs: Record<string, unknown>): string {
  const last = bars[bars.length - 1];
  return `${bars.length}:${bars[0]?.time}:${last?.time}:${last?.close}:${last?.high}:${last?.low}:${JSON.stringify(inputs)}`;
}

/** Runs one backtest: resolves with the report, or null when a newer run superseded it. `heikinAshi`: the chart
 *  shows Heikin Ashi bars of `bars`. */
type Execute = (
  channel: string,
  bars: Bar[],
  inputs: Record<string, unknown>,
  properties: Partial<StrategyProperties>,
  chart: ChartContext | undefined,
  heikinAshi: boolean,
  symbols: OtherSymbolData | undefined,
) => Promise<BacktestOutput | null>;

async function run(
  strategyKey: string,
  execute: Execute,
  chartId: string,
  rt: Runtime,
  bars: Bar[],
  allInputs: Record<string, unknown>,
  chart: ChartContext | undefined,
  heikinAshi: boolean,
  symbols: OtherSymbolData | undefined,
  key: string,
): Promise<void> {
  const { [PROPERTIES_INPUT]: properties, ...inputs } = allInputs;
  rt.running = true;
  rt.key = key;
  const requests = rt.requests.list;
  const prev = strategyTester.run(chartId, strategyKey);
  strategyTester.setRun(chartId, strategyKey, { status: "running", report: prev?.report ?? null, error: null, bars: bars.length });
  try {
    const out = await execute(`${chartId}|${strategyKey}`, bars, inputs, (properties ?? {}) as Partial<StrategyProperties>, chart, heikinAshi, symbols);
    if (out) {
      rt.visuals = out.visuals ?? null;
      rt.visualsSeries = seriesOf(chart);
      rt.fullRunReason = out.fullRunReason ?? null;
      strategyTester.setRun(chartId, strategyKey, { status: "done", report: out.report, error: null, bars: bars.length });
    }
  } catch (err) {
    const error: BacktestError =
      err instanceof BacktestFailed || err instanceof ScriptEngineError ? err.detail : { message: String(err) };
    if (error.missing?.length) {
      // The script reads other symbols: the chart loads them and the run starts again with them (the run stays
      // "running" meanwhile).
      addRequests(requests, error.missing);
      rt.key = null;
      return;
    }
    rt.visuals = null;
    strategyTester.setRun(chartId, strategyKey, { status: "error", report: null, error, bars: bars.length });
  } finally {
    rt.running = false;
    const next = rt.queued;
    rt.queued = null;
    if (next) void run(strategyKey, execute, chartId, rt, next.bars, next.inputs, next.chart, next.heikinAshi, next.symbols, next.key);
    else emitAppEvent(STRATEGY_UPDATED_EVENT, { chartId, key: strategyKey });
  }
}

function makeCalculate(
  strategyKey: string,
  defaultInputs: () => Record<string, unknown>,
  execute: Execute,
): IndicatorRegistryEntry["calculate"] {
  return ((bars: Bar[], inputs?: Record<string, unknown>, ctx?: StudyCalcContext) => {
    // The chart context without the app's own fields. A forming newest bar is a realtime bar (`realtime`):
    // the strategy runs on it only with "On realtime bar tick".
    // The accessors of other symbols stay out: functions do not cross to the worker (the lower-timeframe bars and
    // chart events accessors of the profile studies neither).
    const { chartId = "", studyId, heikinAshi: ha, bars: symbolBars, symbolInfo, events: symbolEvents, ...withFns } = (ctx ?? {}) as Partial<StudyCalcContext>;
    const chart = Object.fromEntries(Object.entries(withFns).filter(([, v]) => typeof v !== "function")) as typeof withFns;
    const heikinAshi = ha === true;
    // One backtest per study instance: two instances of a strategy on a chart
    // run (and report) separately.
    const runKey = studyId ? strategyKeyOf(studyId) : strategyKey;
    // Strategy properties (Strategy Tester pills / Properties) ride in the
    // study inputs under PROPERTIES_INPUT, so they persist with the pane.
    const { [PROPERTIES_INPUT]: props, [STYLE_INPUT]: _style, ...rest } = (inputs ?? {}) as Record<string, unknown>;
    const typedInputs = { ...defaultInputs(), ...rest, [PROPERTIES_INPUT]: props ?? {} };
    const rtKey = `${chartId}|${runKey}`;
    let rt = runtimes.get(rtKey);
    if (!rt) runtimes.set(rtKey, (rt = { key: null, running: false, queued: null, visuals: null, visualsSeries: null, requests: noRequests(), fullRunReason: null }));
    // Bars of the other symbols the script reads: read on every calculation (the chart loads them and keeps them
    // while a study reads them); one not loaded yet holds the run until it arrives.
    enterScope(rt.requests, `${seriesOf(chart)}|${JSON.stringify(typedInputs)}`);
    const read = readRequests(rt.requests.list, symbolBars, symbolInfo, symbolEvents);
    const kept = rt.visualsSeries === seriesOf(chart) ? rt.visuals : null;
    if (!read) return kept ?? PENDING_RESULT;
    const { symbols, key: symbolsKey } = read;
    // A report belongs to a chart configuration, not to its live bars: a
    // ticking `now` or a new bar used to re-run the whole Pine backtest every
    // update (the strategy report flickered and hit backtest timeouts). Keep
    // the live key only for alerts and "On realtime bar tick".
    const properties = typedInputs[PROPERTIES_INPUT] as Partial<StrategyProperties> | undefined;
    const liveKey = chartId === "alerts" || properties?.calcOnEveryTick === true;
    let key: string;
    if (liveKey) {
      key = `${stalenessKey(bars, typedInputs)}:${JSON.stringify(chart)}:${heikinAshi}${symbolsKey}`;
    } else {
      const config = { ...(chart as Record<string, unknown>) };
      for (const field of ["now", "realtime", "lastBarConfirmed", "lastBarNew", "leftVisibleBarTime", "rightVisibleBarTime", "chartId", "studyId", "bars"]) {
        delete config[field];
      }
      key = `${JSON.stringify(config)}:${JSON.stringify(typedInputs)}:${heikinAshi}${symbolsKey}`;
    }
    if (bars.length && rt.key !== key && rt.queued?.key !== key) {
      // Snapshot: ChartView mutates its bar array in place on live ticks.
      const snapshot = bars.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }));
      if (rt.running) rt.queued = { bars: snapshot, inputs: typedInputs, chart, heikinAshi, symbols, key };
      else void run(runKey, execute, chartId, rt, snapshot, typedInputs, chart, heikinAshi, symbols, key);
    }
    // The last run for these bars and inputs stopped on an error: the chart shows it with the study.
    const last = strategyTester.run(chartId, runKey);
    if (!rt.running && rt.key === key && last?.status === "error" && last.error) throw new Error(last.error.message);
    return kept ?? (rt.running || rt.key !== key ? PENDING_RESULT : EMPTY_RESULT);
  }) as IndicatorRegistryEntry["calculate"];
}

// â”€â”€ User strategies (editor panel scripts) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/** Source each Pine user strategy was compiled with (the Pine host's compile
 *  cache moves with the source). */
const pineSource = new Map<string, string>();

function applyUserMeta(entry: IndicatorRegistryEntry, name: string, meta: ScriptCompiledMeta | undefined): void {
  const e = entry as unknown as Record<string, unknown>;
  e.name = name;
  e.shortName = meta?.shortTitle ?? name;
  const overlay = meta?.overlay ?? true;
  e.overlay = overlay;
  e.metadata = { title: meta?.title ?? name, shortTitle: meta?.shortTitle ?? name, overlay };
  e.inputConfig = meta?.inputConfig ?? [];
  e.defaultInputs = meta?.defaultInputs ?? {};
  // The script calls alert(): its alert conditions add the calls to the order fills.
  e.hasAlertFunction = meta?.hasAlertFunction;
  e.usesVisibleRange = meta?.usesVisibleRange;
  applyDrawingConfigs(e, meta ?? {});
}

/** The plot / hline / fill / shape / bar color / arrow declarations a script's drawing output needs. */
function applyDrawingConfigs(e: Record<string, unknown>, c: DrawingConfigs): void {
  e.plotConfig = c.plotConfig ?? [];
  e.hlineConfig = c.hlineConfig?.length ? c.hlineConfig : undefined;
  e.fillConfig = c.fillConfig?.length ? c.fillConfig : undefined;
  e.shapeConfig = c.shapeConfig?.length ? c.shapeConfig : undefined;
  e.barColorConfig = c.barColorConfig?.length ? c.barColorConfig : undefined;
  e.arrowConfig = c.arrowConfig?.length ? c.arrowConfig : undefined;
  e.plotCandleConfig = c.candleConfig?.length ? c.candleConfig : undefined;
  e.drawingKinds = c.drawingKinds?.length ? c.drawingKinds : undefined;
  // The outputs in declaration order (the Style tab lists them so).
  e.outputs = c.outputs?.length ? c.outputs : undefined;
}

type DrawingConfigs = {
  plotConfig?: unknown[];
  hlineConfig?: unknown[];
  fillConfig?: unknown[];
  shapeConfig?: unknown[];
  barColorConfig?: unknown[];
  arrowConfig?: unknown[];
  candleConfig?: unknown[];
  drawingKinds?: string[];
  outputs?: unknown[];
};

function userExecute(scriptId: string, entry: IndicatorRegistryEntry): Execute {
  return async (_channel, bars, inputs, properties, chart) => {
    const script = scripts.loadScript(scriptId);
    if (!script) throw new ScriptEngineError({ message: "Script no longer exists." });
    // Legacy JavaScript is read-only at runtime: never reach the legacy JavaScript worker or the legacy backtest path.
    if (scripts.scriptLanguage(script) !== "pine") {
      throw new ScriptEngineError({ message: LEGACY_JAVASCRIPT_READ_ONLY });
    }
    // The Pine host keeps the last compiled surface of each script: compile
    // again only when the stored source moved.
    if (pineSource.get(scriptId) !== script.source) {
      const compiled = await pineEngineHost.compile(scriptId, script.source);
      if (!compiled.success || !compiled.meta) {
        const message = compiled.diagnostics.map((d) => d.message).join("\n");
        throw new Error(message || "pine_compile_failed");
      }
      pineSource.set(scriptId, script.source);
      scripts.saveCompiledMeta(scriptId, compiled.meta);
      applyUserMeta(entry, script.name, compiled.meta);
    }
    const startedAt = performance.now();
    const run = chart
      ? await pineEngineHost.backtest(scriptId, script.source, bars, inputs, properties, chart)
      : await pineEngineHost.backtest(scriptId, script.source, bars, inputs, properties);
    const out = pineStrategyOutput(run, bars, script.name, properties, performance.now() - startedAt);
    noteDrawingKinds(entry, out.visuals);
    return out;
  };
}

/** The kinds of drawings a run created join the entry's (the Style tab lists one row per kind). */
function noteDrawingKinds(entry: IndicatorRegistryEntry, visuals: unknown): void {
  const kinds = (visuals as { drawingKinds?: string[] } | null)?.drawingKinds;
  if (!kinds?.length) return;
  const e = entry as unknown as { drawingKinds?: string[] };
  e.drawingKinds = [...new Set([...(e.drawingKinds ?? []), ...kinds])];
}

function userStrategyEntry(id: string, scriptId: string): IndicatorRegistryEntry | undefined {
  const script = scripts.loadScript(scriptId);
  if (!script) return undefined;
  const entry = { id, group: "community", category: "Trend", overlay: true, plotConfig: [] } as unknown as IndicatorRegistryEntry;
  applyUserMeta(entry, script.name, script.meta);
  (entry as unknown as Record<string, unknown>).calculate = makeCalculate(
    USER_KEY_PREFIX + scriptId,
    () => (entry.defaultInputs ?? {}) as Record<string, unknown>,
    userExecute(scriptId, entry),
  );
  return entry;
}

/** Editor-side hook: the panel compiled `scriptId`. Refreshes its strategy
 *  entry (name, inputs) and reruns its backtest on every chart holding it. */
export function notifyUserStrategyCompiled(scriptId: string, meta: ScriptCompiledMeta): void {
  // The next run compiles the Pine source again: an edit may have moved it.
  pineSource.delete(scriptId);
  const entry = entries.get(userStrategyId(scriptId));
  if (!entry) return;
  applyUserMeta(entry, scripts.loadScript(scriptId)?.name ?? meta.title, meta);
  const key = USER_KEY_PREFIX + scriptId;
  for (const [rtKey, rt] of runtimes) {
    // `${chartId}|${runKey}`, the run key carrying the instance suffix.
    const bar = rtKey.indexOf("|");
    const runKey = rtKey.slice(bar + 1);
    if (typeIdOf(runKey) !== key) continue;
    rt.key = null; // rerun on the next render
    const chartId = rtKey.slice(0, bar);
    emitAppEvent(STRATEGY_UPDATED_EVENT, { chartId, key: runKey });
  }
}

/** Why a user strategy recalculates every bar on the live updates of a chart showing it (null: it does not, or it is
 *  on no chart): the script editor shows it. */
export function userStrategyFullRunReason(scriptId: string): string | null {
  const key = USER_KEY_PREFIX + scriptId;
  for (const [rtKey, rt] of runtimes) {
    if (rt.fullRunReason !== null && typeIdOf(rtKey.slice(rtKey.indexOf("|") + 1)) === key) return rt.fullRunReason;
  }
  return null;
}

/** Editor-side hook: a script was deleted. */
export function dropUserStrategy(scriptId: string): void {
  entries.delete(userStrategyId(scriptId));
  pineSource.delete(scriptId);
}

// A plugin sent another version of its script, or took it back: its strategy entry is built again from the new source.
onPluginScriptsChanged((ids) => {
  for (const id of ids) dropUserStrategy(id);
});

// â”€â”€ Built-in legacy JavaScript strategies â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function scriptStrategyEntry(id: string, key: string, d: CatalogStrategyDeclaration): IndicatorRegistryEntry {
  const target = catalogStrategyTarget(key);
  if (target.kind !== "pine") throw new Error(`Strategy ${key} has no Pine source`);
  const entry = {
    id,
    group: d.family === "builtin" ? "standard" : "community",
    category: "Trend",
    name: d.title,
    shortName: d.shortTitle,
    overlay: d.overlay,
    metadata: { title: d.title, shortTitle: d.shortTitle, overlay: d.overlay },
    inputConfig: d.inputConfig,
    defaultInputs: d.defaultInputs,
    calculate: makeCalculate(
      key,
      () => d.defaultInputs,
      async (_channel, bars, inputs, properties, chart) => {
        // The catalog id, title, inputs and properties stay its own; the source runs on PineWASM.
        const out = await runPineCatalogStrategy(pineEngineHost, target, { title: d.title, bars, inputs, properties, chart });
        noteDrawingKinds(entry as unknown as IndicatorRegistryEntry, out.visuals);
        return out;
      },
    ),
  } as Record<string, unknown>;
  entry.pineKey = target.key;
  entry.pineSource = target.source;
  applyDrawingConfigs(entry, d);
  return entry as unknown as IndicatorRegistryEntry;
}

/** Bar magnifier on for a run: the study override, else the strategy's declaration. */
function magnifies(key: string, overrides: Partial<StrategyProperties>): boolean {
  return (overrides.barMagnifier ?? strategyDefaults(strategyId(key))?.barMagnifier) === true;
}

/** The strategy's script has the "On history bar tick" input: not the built-in ports (their reference scripts have
 *  none, the reference app hides the option for them). */
export function hasHistoryTickOption(id: string): boolean {
  if (!isStrategyId(id)) return false;
  const key = strategyDefKeyOf(id);
  return userScriptIdOf(key) !== null || !STRATEGIES.some((d) => d.key === key);
}

/** strategy() properties of a strategy study before overrides: the port's
 *  declaration, or the compiled PineScript declaration (undefined when not
 *  compiled yet or not supported by the broker). */
export function strategyDefaults(id: string): StrategyProperties | undefined {
  if (!isStrategyId(id)) return undefined;
  const key = strategyDefKeyOf(id);
  const scriptId = userScriptIdOf(key);
  if (scriptId !== null) {
    const declared = scripts.loadScript(scriptId)?.meta?.strategy;
    if (!declared) return undefined;
    try {
      return brokerProperties(declared as unknown as ScriptStrategyProperties);
    } catch {
      return undefined;
    }
  }
  const def = STRATEGIES.find((d) => d.key === key);
  if (def) return { ...DEFAULT_PROPERTIES, ...def.properties };
  const declaration = catalogDeclaration(key);
  return declaration ? (declaration.properties as unknown as StrategyProperties) : undefined;
}

/** Resolve `strategy:<key>` (undefined for an unknown key). */
export function getStrategyEntry(studyId: string): IndicatorRegistryEntry | undefined {
  if (!isStrategyId(studyId)) return undefined;
  const id = typeIdOf(studyId);
  const cached = entries.get(id);
  if (cached) return cached;
  const scriptId = userScriptIdOf(strategyKeyOf(id));
  if (scriptId !== null) {
    const user = userStrategyEntry(id, scriptId);
    if (user) entries.set(id, user);
    return user;
  }
  const key = strategyKeyOf(id);
  const def = STRATEGIES.find((s) => s.key === key);
  if (!def) {
    const declaration = catalogDeclaration(key);
    if (!declaration) return undefined;
    // A catalog entry that cannot build is unknown to the callers (dialog rows, favourites, chart), not a crash.
    let entry: IndicatorRegistryEntry;
    try {
      entry = scriptStrategyEntry(id, key, declaration);
    } catch (err) {
      console.error(`Strategy ${id} could not be read`, err);
      return undefined;
    }
    entries.set(id, entry);
    return entry;
  }
  const target = catalogStrategyTarget(def.key);
  const entry = {
    id,
    group: "community",
    category: "Trend",
    name: def.title,
    shortName: def.shortTitle ?? def.title,
    overlay: true,
    metadata: { title: def.title, shortTitle: def.shortTitle ?? def.title, overlay: true },
    // Pine inputs; `time` / group / inline / tooltip ride along for the
    // strategy Inputs tab (IndicatorSettingsDialog).
    inputConfig: def.inputs.map((i) => ({ ...i, defval: (def.defaultInputs as Record<string, unknown>)[i.id] })),
    plotConfig: [],
    defaultInputs: def.defaultInputs as Record<string, unknown>,
    calculate: makeCalculate(
      def.key,
      () => def.defaultInputs as Record<string, unknown>,
      (channel, bars, inputs, properties, chart, heikinAshi) =>
        runCatalogStrategy(
          pineEngineHost,
          target,
          { title: def.title, bars, inputs, properties, chart },
          () => getBacktestClient().run(channel, { strategy: def.key, bars, inputs, properties, chart, heikinAshi }, { magnify: magnifies(def.key, properties), live: true }),
        ),
    ),
  } as Record<string, unknown>;
  if (target.kind === "pine") {
    entry.pineKey = target.key;
    entry.pineSource = target.source;
  }
  entries.set(id, entry as unknown as IndicatorRegistryEntry);
  return entry as unknown as IndicatorRegistryEntry;
}

/** The community strategies (ports and converted Pine scripts), for the Indicators dialog. */
export function strategyRows(): { id: string; name: string; author: string }[] {
  return [
    ...STRATEGIES.map((s) => ({ id: strategyId(s.key), name: s.source.name, author: s.source.author })),
    ...catalogDeclarations("script").map((d) => ({ id: strategyId(d.key), name: d.name, author: d.author })),
  ];
}

/** The reference app's built-in strategies, for Built-In > Technicals > Strategies (by name, as the reference lists
 *  them). */
export function builtinStrategyRows(): { id: string; name: string }[] {
  return catalogDeclarations("builtin")
    .map((d) => ({ id: strategyId(d.key), name: d.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The log.*() messages of the last run of a user strategy (#323): of study `studyId` when given, else of its first
 *  study with a result. Null: none has a result. */
export function userStrategyLogs(scriptId: string, studyId?: string): LogEntry[] | null {
  const key = USER_KEY_PREFIX + scriptId;
  for (const [rtKey, rt] of runtimes) {
    const runKey = rtKey.slice(rtKey.indexOf("|") + 1);
    if (typeIdOf(runKey) !== key || (studyId !== undefined && runKey !== strategyKeyOf(studyId))) continue;
    if (rt.visuals) return (rt.visuals as { logs?: LogEntry[] }).logs ?? [];
  }
  return null;
}
