/*
 * Converted catalog strategies on PineWASM.
 *
 * The Strategy Tester catalog keeps each strategy's id, title, inputs and
 * properties. A key with a converted source in `backtester/pine-scripts` runs
 * that source instead of the PineScript / TypeScript body: the existing Pine
 * strategy path (`pineEngineHost.backtest`, then `pineStrategyOutput` /
 * `mapPineStrategy`) produces a `BacktestOutput` in the same shape a legacy run
 * gives, so the Strategy Tester report and its views stay the same.
 *
 * The host is passed in (the window's `pineEngineHost`) so this module stays
 * testable without a Tauri window. Compiled sources are cached per host; a
 * source that moved is compiled again.
 */
import type { ChartContext } from "oakscriptjs/script";
import type { Bar, StrategyProperties } from "../../backtester/types";
import type { BacktestOutput } from "../../backtester/worker-types";
import { pineStrategyScript } from "../../backtester/pine-scripts/lookup";
import type { PineCompileResult, PineInputs, PineRunResult } from "./engine";
import { pineStrategyOutput } from "./strategy";

/** Where a catalog strategy runs: a converted Pine source, or its legacy body. */
export type CatalogStrategyTarget =
  | { kind: "pine"; key: string; source: string }
  | { kind: "legacy" };

/** The catalog run passed to the Pine path. */
export type CatalogStrategyRun = {
  /** The catalog title; the report falls back to it when the run declares none. */
  title: string;
  bars: Bar[];
  inputs: Record<string, unknown>;
  properties?: Partial<StrategyProperties>;
  /** The chart the run is for (timeframe, symbol): the VM answers its
   *  `timeframe.*`/`syminfo.*` builtins. */
  chart?: ChartContext;
};

/** The host surface the Pine path needs (`pineEngineHost` in the window). */
export type PineCatalogHost = {
  compile(scriptId: string, source: string): Promise<PineCompileResult>;
  backtest(
    scriptId: string | null,
    source: string | null,
    bars: Bar[],
    inputs?: PineInputs,
    properties?: Partial<StrategyProperties>,
    chart?: ChartContext,
  ): Promise<PineRunResult>;
};

/** The route of a catalog strategy key, derived from `PINE_SCRIPTS`. */
export function catalogStrategyTarget(key: string): CatalogStrategyTarget {
  const script = pineStrategyScript(key);
  return script ? { kind: "pine", key: script.key, source: script.source } : { kind: "legacy" };
}

/** Sources already compiled on a host, so a strategy on a chart does not compile on every run. */
const compiled = new WeakMap<PineCatalogHost, Map<string, string>>();

async function ensureCompiled(host: PineCatalogHost, key: string, source: string): Promise<void> {
  let sources = compiled.get(host);
  if (!sources) {
    sources = new Map();
    compiled.set(host, sources);
  }
  if (sources.get(key) === source) return;
  const result = await host.compile(key, source);
  if (!result.success || !result.meta) {
    sources.delete(key);
    const messages = result.diagnostics.map((diagnostic) => diagnostic.message).join("\n");
    throw new Error(messages || "pine_compile_failed");
  }
  sources.set(key, source);
}

/** Run a converted Pine source as a catalog strategy (the route must be `pine`). */
export async function runPineCatalogStrategy(
  host: PineCatalogHost,
  target: Extract<CatalogStrategyTarget, { kind: "pine" }>,
  req: CatalogStrategyRun,
): Promise<BacktestOutput> {
  await ensureCompiled(host, target.key, target.source);
  const startedAt = performance.now();
  const run = req.chart
    ? await host.backtest(target.key, target.source, req.bars, req.inputs, req.properties, req.chart)
    : await host.backtest(target.key, target.source, req.bars, req.inputs, req.properties);
  return pineStrategyOutput(run, req.bars, req.title, req.properties, performance.now() - startedAt);
}

/**
 * Run a resolved catalog strategy target: its converted Pine source, or
 * `legacy()` (the existing PineScript / TypeScript body). `catalogStrategyTarget`
 * resolves the target from the same `PINE_SCRIPTS` list the catalog metadata
 * uses; the catalog entry keeps the same key/source for the run.
 */
export async function runCatalogStrategy(
  host: PineCatalogHost,
  target: CatalogStrategyTarget,
  req: CatalogStrategyRun,
  legacy: () => Promise<BacktestOutput | null>,
): Promise<BacktestOutput | null> {
  if (target.kind === "legacy") return legacy();
  return runPineCatalogStrategy(host, target, req);
}
