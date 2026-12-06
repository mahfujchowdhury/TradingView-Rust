/*
 * Pine strategy runs -> the Strategy Tester's `BacktestOutput`.
 *
 * The PineWASM host returns a `PineRunResult`: the report outcome
 * (`strategy`), and the same drawing output a Pine indicator has (plots,
 * markers, arrows, colours, fills, drawings). `mapPineStrategy`
 * (backtester/pine-report.ts) turns the outcome into the app's
 * `BacktestReport`; this adapter adds the visuals the chart and the Strategy
 * Tester read from a strategy entry, in the shape the legacy JavaScript strategy
 * runner gives (`script.result` plus the run's logs / alerts / drawing kinds).
 *
 * Pure: the run, the bars and the properties are not changed.
 */
import type { IndicatorResult } from "oakscriptjs";
import { mapPineStrategy, type PineStrategyOutcomeInput } from "../../backtester/pine-report";
import { DEFAULT_PROPERTIES, type Bar, type StrategyProperties } from "../../backtester/types";
import type { BacktestOutput } from "../../backtester/worker-types";
import type { PineRunResult } from "./engine";

/** How often an `alert()` call may fire (the study alert system's frequencies). */
type AlertFrequency = "all" | "once_per_bar" | "once_per_bar_close";

/** The drawing kinds the Style tab lists, in its order. */
type DrawingField = "boxes" | "labels" | "linefills" | "lines" | "polylines" | "tables";

const DRAWING_KINDS: [DrawingField, string][] = [
  ["boxes", "box"],
  ["labels", "label"],
  ["linefills", "linefill"],
  ["lines", "line"],
  ["polylines", "polyline"],
  ["tables", "table"],
];

/** The drawing output of a Pine strategy run: an indicator result plus the run's logs, alerts and drawing kinds. */
export type PineStrategyVisuals = IndicatorResult & {
  logs: PineRunResult["logs"];
  alerts: PineRunResult["alerts"];
  /** The `alert()` calls on the chart's bar times, as the alert system reads them. */
  alertCalls?: { time: number; message: string; freq: AlertFrequency }[];
  drawingKinds?: string[];
};

function alertFrequency(value: string): AlertFrequency | undefined {
  return value === "all" || value === "once_per_bar" || value === "once_per_bar_close" ? value : undefined;
}

/** The run's `alert()` calls, with the time of the bar they were made on. */
function alertCallsOf(run: PineRunResult, bars: Bar[]): NonNullable<PineStrategyVisuals["alertCalls"]> {
  const calls: NonNullable<PineStrategyVisuals["alertCalls"]> = [];
  for (const alert of run.alerts) {
    const bar = bars[alert.bar];
    const freq = alertFrequency(alert.freq);
    if (!bar || !freq) continue;
    calls.push({ time: bar.time, message: alert.message, freq });
  }
  return calls;
}

function drawingKindsOf(result: IndicatorResult): string[] {
  const kinds: string[] = [];
  for (const [field, kind] of DRAWING_KINDS) {
    const value = result[field];
    if (Array.isArray(value) && value.length) kinds.push(kind);
  }
  return kinds;
}

/**
 * The run's drawing output for the Strategy Tester. `plots` is always given;
 * the other fields only when the run produced them, as the legacy JavaScript runner
 * does.
 */
function visualsOf(run: PineRunResult, bars: Bar[], scriptName: string): PineStrategyVisuals {
  const result = run.result;
  const visuals: PineStrategyVisuals = {
    metadata: { ...result.metadata, title: result.metadata.title || scriptName },
    plots: result.plots,
    logs: run.logs,
    alerts: run.alerts,
  };
  if (result.hlines?.length) visuals.hlines = result.hlines;
  if (result.fills?.length) visuals.fills = result.fills;
  if (result.markers?.length) visuals.markers = result.markers;
  if (result.arrows?.length) visuals.arrows = result.arrows;
  if (result.bgColors?.length) visuals.bgColors = result.bgColors;
  if (result.barColors?.length) visuals.barColors = result.barColors;
  if (result.plotCandles && Object.keys(result.plotCandles).length) visuals.plotCandles = result.plotCandles;
  if (result.plotBars && Object.keys(result.plotBars).length) visuals.plotBars = result.plotBars;
  if (result.lines?.length) visuals.lines = result.lines;
  if (result.labels?.length) visuals.labels = result.labels;
  if (result.boxes?.length) visuals.boxes = result.boxes;
  if (result.polylines?.length) visuals.polylines = result.polylines;
  if (result.linefills?.length) visuals.linefills = result.linefills;
  if (result.tables?.length) visuals.tables = result.tables;
  const kinds = drawingKindsOf(result);
  if (kinds.length) visuals.drawingKinds = kinds;
  const calls = alertCallsOf(run, bars);
  if (calls.length) visuals.alertCalls = calls;
  return visuals;
}

/** An outcome with no trades, for a script that did not run as a strategy: flat equity at the initial capital. */
function emptyOutcome(properties: Partial<StrategyProperties> | undefined, bars: Bar[]): PineStrategyOutcomeInput {
  const initialCapital = properties?.initialCapital ?? DEFAULT_PROPERTIES.initialCapital;
  return {
    initialCapital,
    trades: [],
    equity: bars.map(() => initialCapital),
    marginUsed: bars.map(() => 0),
  };
}

/**
 * A Pine run as the Strategy Tester's output: the report from the run's
 * strategy outcome (a zeroed report when the script declared none) and the
 * run's drawing output.
 */
export function pineStrategyOutput(
  run: PineRunResult,
  bars: Bar[],
  scriptName: string,
  properties?: Partial<StrategyProperties>,
  elapsedMs?: number,
): BacktestOutput {
  const report = mapPineStrategy(run.strategy ?? emptyOutcome(properties, bars), bars, {
    properties,
    elapsedMs: elapsedMs ?? run.runMs,
  });
  return {
    report,
    visuals: visualsOf(run, bars, scriptName),
    fullRunReason: run.fullRunReason,
  };
}
