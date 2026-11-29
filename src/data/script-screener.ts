/*
 * Script screener scan: one indicator of the Indicators dialog (a built-in, a
 * Pine script or the user's own OakScript) run over every symbol of a list,
 * read on the newest bar (./script-screen). A user script is compiled once
 * (Pine through the PineWASM host, OakScript in the script worker) and run on
 * every symbol; the compile is reused while the source does not change.
 *
 * Bars and gateway load:
 *  - daily, weekly, monthly: the daily history comes from the same command
 *    as the charts (disk cache of the closed sessions, memoised for the
 *    day), so a symbol costs at most one history load a day; the session in
 *    progress comes from the screener's live table (one scan for the whole
 *    list), not from a request per symbol. Weekly and monthly bars are built
 *    from the daily ones.
 *  - intraday: the chart's minute history (closed sessions from the disk
 *    cache), one request per symbol and scan for the session in progress;
 *    the screen caps the list (INTRADAY_MAX_SYMBOLS) and fewer loads run at
 *    once.
 * The indicator gets the newest MAX_BARS bars of the regular session; with
 * "Wait for timeframe closes" a bar still forming is left out.
 */
import type { Bar } from "oakscriptjs";
import { seedSymbol } from "./symbol-name";
import { MissingSymbolDataError } from "oakscriptjs/script";
import type { IndicatorRegistryEntry } from "lightweight-charts-indicators";
import { commands, type Candle } from "../bindings";
import { getBars, isAdjusted } from "./datafeed";
import { isLocalSymbol, localDailyBars } from "./local-series";
import { symbolSessions } from "./session";
import { screenerScan } from "./screener-api";
import * as scripts from "./oakscript-store";
import { aggregateCandles, periodStart, type AggregatePeriod } from "../window/chart/chart-aggregate";
import { scriptChartContext } from "../window/chart/indicators/script-chart";
import { OtherSymbolBars } from "../window/chart/indicators/other-symbols";
import { USER_INDICATOR_PREFIX, isUserIndicatorId } from "../window/chart/indicators/user-scripts";
import { getOakEngine, OakEngineError } from "../window/oakscript/engine";
import { pineEngineHost, type PineRunResult } from "../window/pine/engine";
import type { OakCompiledMeta } from "../window/oakscript/engine-types";
import { scriptBars, type OtherSymbolData } from "../backtester/oakscript";
import { localDay } from "./session/zone";
import {
  MAX_BARS,
  bareTicker,
  intradayMinutes,
  readRun,
  withSession,
  type ScriptInterval,
  type ScriptRow,
  type SessionBar,
} from "./script-screen";
import { serverNow } from "./server-clock";

/** Trading days of daily history per interval: ~3 years of daily bars, ~5 years of weekly and monthly ones (within
 *  the recent history window, so no archive download). */
const HISTORY_DAYS = { "1D": 750, "1W": 1250, "1M": 1250 } as const;
const AGGREGATE: Record<"1D" | "1W" | "1M", AggregatePeriod | null> = {
  "1D": null,
  "1W": { unit: "week", n: 1 },
  "1M": { unit: "month", n: 1 },
};
/** History loads in flight at once (daily family / intraday). */
const CONCURRENCY = 6;
const INTRADAY_CONCURRENCY = 3;
/** Market data comes 15 minutes late (the "Delayed 15 min" badge): a bar ending after that is still forming. */
const DATA_DELAY_SEC = 15 * 60;

/** Tickers of an index (its code in the live table: "SPX"...), by name. */
export async function indexTickers(code: string): Promise<string[]> {
  const res = await screenerScan({
    columns: [],
    filter: [{ left: "indexes", operation: "in_range", right: [code] }],
    sort: { sortBy: "name", sortOrder: "asc" },
    range: [0, 10_000],
    tickers: null,
  });
  return res.rows.map((r) => r.s);
}

/** Company names of tickers, from the live table's reference list. */
export async function tickerNames(symbols: string[]): Promise<Map<string, string>> {
  const tickers = [...new Set(symbols.map(bareTicker))];
  const out = new Map<string, string>();
  if (!tickers.length) return out;
  const res = await screenerScan({ columns: ["description"], filter: [], sort: null, range: [0, tickers.length], tickers });
  for (const r of res.rows) if (typeof r.d[0] === "string") out.set(r.s, r.d[0]);
  return out;
}

/** The live session of every ticker of the list: one scan of the screener's table. */
async function sessionBars(symbols: string[]): Promise<Map<string, SessionBar>> {
  const tickers = [...new Set(symbols.map(bareTicker))];
  const out = new Map<string, SessionBar>();
  if (!tickers.length) return out;
  const res = await screenerScan({
    columns: ["open", "high", "low", "close", "volume", "session_day"],
    filter: [],
    sort: null,
    range: [0, tickers.length],
    tickers,
  });
  for (const r of res.rows) {
    const [open, high, low, close, volume, time] = r.d.map((c) => (typeof c === "number" ? c : null));
    if (time == null || open == null || close == null) continue;
    out.set(r.s, { time, open, high: high ?? Math.max(open, close), low: low ?? Math.min(open, close), close, volume: volume ?? 0 });
  }
  return out;
}

export type ScanSpec = {
  entry: IndicatorRegistryEntry;
  inputs: Record<string, unknown>;
  interval: ScriptInterval;
  /** Leave out a newest bar that is still forming ("Wait for timeframe closes"). */
  closedOnly?: boolean;
  symbols: string[];
};

export type ScanEvents = {
  /** A symbol is done (its row, or its error). */
  onRow: (row: ScriptRow) => void;
  /** A new kind of mark was met (a column to add). */
  onMark: (key: string, title: string) => void;
  /** False once the scan is no longer wanted: the rest is skipped. */
  wanted: () => boolean;
};

/** How a user script runs during the scan: compiled once, then run on every symbol's bars. */
type UserPlan = {
  scriptId: string;
  language: "oakscript" | "pine";
  source: string;
  /** The declarative surface the cells are read with (a Pine script's fresh compile, an OakScript's stored one). */
  entry: IndicatorRegistryEntry;
};

/** Compiled Pine sources by script id: a scan, or a later one, reuses the compile while the source is the same. */
const pineCompiled = new Map<string, { source: string; plan: Promise<UserPlan> }>();

/** Waiters for bars of other symbols: every run waiting is woken when some arrive. */
class Arrivals {
  private waiters = new Set<() => void>();
  notify = (): void => {
    const w = [...this.waiters];
    this.waiters.clear();
    for (const f of w) f();
  };
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.waiters.add(done);
    });
  }
}

/** Run the indicator over every symbol. Resolves when every row is done (or the scan is no longer wanted). */
export async function runScriptScan(spec: ScanSpec, ev: ScanEvents): Promise<void> {
  const intraday = intradayMinutes(spec.interval) !== null;
  const live = intraday ? new Map<string, SessionBar>() : await sessionBars(spec.symbols).catch(() => new Map<string, SessionBar>());
  const marks = new Map<string, string>();
  // Bars of other symbols (request.security of another ticker, e.g. a relative strength against an index): loaded
  // once for the whole scan; a run that needs bars not loaded yet waits for them.
  const arrivals = new Arrivals();
  const others = new OtherSymbolBars(arrivals.notify, "script-screener");
  // A user script is compiled once for the scan (Pine: once per source, shared by later scans); every symbol then
  // runs on that compile.
  let user: Promise<UserPlan> | null = null;
  if (isUserIndicatorId(spec.entry.id)) {
    const scriptId = spec.entry.id.slice(USER_INDICATOR_PREFIX.length);
    const script = scripts.loadScript(scriptId);
    user = script ? compileUser(spec.entry, scriptId, script) : Promise.reject(new Error("Script no longer exists."));
    user.catch(() => undefined);
  }
  const queue = [...spec.symbols];
  const worker = async () => {
    for (let symbol = queue.shift(); symbol !== undefined && ev.wanted(); symbol = queue.shift()) {
      const row = await scanSymbol(symbol, spec, live, others, arrivals, user, marks, ev);
      if (ev.wanted()) ev.onRow(row);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(intraday ? INTRADAY_CONCURRENCY : CONCURRENCY, queue.length) }, worker));
  } finally {
    others.dispose();
  }
}

/** Compile a user script the way its language runs: Pine in the PineWASM host, an OakScript in the script worker. */
function compileUser(baseEntry: IndicatorRegistryEntry, scriptId: string, script: scripts.OakScript): Promise<UserPlan> {
  if (scripts.scriptLanguage(script) === "pine") return compilePine(baseEntry, scriptId, script.source);
  return getOakEngine()
    .compile(scriptId, script.source)
    .then(() => ({ scriptId, language: "oakscript" as const, source: script.source, entry: baseEntry }));
}

/** The compile of a Pine source, done once per script id and source (the host keeps the compiled surface too). */
function compilePine(baseEntry: IndicatorRegistryEntry, scriptId: string, source: string): Promise<UserPlan> {
  const cached = pineCompiled.get(scriptId);
  if (cached?.source === source) return cached.plan;
  const plan = pineEngineHost.compile(scriptId, source).then((compiled) => {
    if (!compiled.success || !compiled.meta) throw new Error(pineDiagnosticText(compiled.diagnostics));
    return { scriptId, language: "pine" as const, source, entry: pineEntry(baseEntry, compiled.meta) };
  });
  const record = { source, plan };
  pineCompiled.set(scriptId, record);
  // A failure is not cached: the next scan retries (the engine may have been unavailable).
  plan.catch(() => {
    if (pineCompiled.get(scriptId) === record) pineCompiled.delete(scriptId);
  });
  return plan;
}

/** The messages of a failed compile, as the row's error (an empty list still names the failure). */
function pineDiagnosticText(diagnostics: readonly { severity: string; message: string }[]): string {
  const errors = diagnostics.filter((d) => d.severity === "error").map((d) => d.message);
  return errors.join("\n") || diagnostics.map((d) => d.message).join("\n") || "pine_compile_failed";
}

/** The entry a Pine run is read with: the plain surface the compile just declared. */
function pineEntry(base: IndicatorRegistryEntry, meta: OakCompiledMeta): IndicatorRegistryEntry {
  return {
    ...base,
    plotConfig: meta.plotConfig ?? [],
    plotCandleConfig: meta.candleConfig,
    outputs: meta.outputs,
    alertConditions: meta.alertConditions,
    defaultInputs: meta.defaultInputs ?? {},
  } as unknown as IndicatorRegistryEntry;
}

/** The error of a Pine run (compile or runtime), null when it produced a result. */
function pineRunError(out: PineRunResult): string | null {
  const diagnostics = out.diagnostics.filter((d) => d.severity === "error").map((d) => d.message);
  if (diagnostics.length) return diagnostics.join("\n");
  const runtime = out.runtimeErrors.map((e) => e.message);
  return runtime.length ? runtime.join("\n") : null;
}

/** Bars of a symbol on the interval, regular session, oldest first; `forming`: the newest one is not closed yet. */
async function symbolBars(symbol: string, spec: ScanSpec, live: Map<string, SessionBar>): Promise<{ candles: Candle[]; forming: boolean }> {
  const now = serverNow() / 1000 - DATA_DELAY_SEC;
  const mins = intradayMinutes(spec.interval);
  if (mins !== null) {
    const { bars } = await getBars(symbol, spec.interval, "RTH");
    const last = bars[bars.length - 1];
    return { candles: bars, forming: !!last && (last.time as number) + mins * 60 > now };
  }
  const iv = spec.interval as "1D" | "1W" | "1M";
  const [history, sessions] = await Promise.all([
    isLocalSymbol(symbol)
      ? localDailyBars(symbol).then((bars) => ({ status: "ok" as const, data: { bars } }))
      : commands.getDailyHistory(symbol, HISTORY_DAYS[iv], isAdjusted()),
    symbolSessions(symbol),
  ]);
  if (history.status === "error") throw new Error(history.error);
  const daily = withSession(history.data.bars, live.get(bareTicker(symbol)));
  const regular = sessions.regular;
  const lastDay = daily[daily.length - 1];
  const dayEnd = lastDay ? regular.dayBounds(localDay(regular.timeZone, lastDay.time as number))?.end ?? null : null;
  const dayForming = dayEnd !== null && dayEnd > now;
  const agg = AGGREGATE[iv];
  if (!agg) return { candles: daily, forming: dayForming };
  const candles = aggregateCandles(daily, agg, regular);
  const last = candles[candles.length - 1];
  // A week or a month is forming while it is the current one, or while its last day still trades.
  return { candles, forming: !!last && (dayForming || periodStart(now, agg, regular) === last.time) };
}

async function scanSymbol(
  symbol: string,
  spec: ScanSpec,
  live: Map<string, SessionBar>,
  others: OtherSymbolBars,
  arrivals: Arrivals,
  user: Promise<UserPlan> | null,
  marks: Map<string, string>,
  ev: ScanEvents,
): Promise<ScriptRow> {
  try {
    const { candles, forming } = await symbolBars(symbol, spec, live);
    const kept = spec.closedOnly && forming ? candles.slice(0, -1) : candles;
    const recent = kept.slice(-MAX_BARS);
    if (!recent.length) return { symbol, cells: {}, error: "No data" };
    const context = {
      ...scriptChartContext(symbol, spec.interval, "RTH"),
      realtime: false,
      now: serverNow(),
      lastBarConfirmed: true,
      lastBarNew: true,
    };
    const dense: Bar[] = recent.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume ?? 0 }) as Bar);
    const given = scriptBars(dense, context);
    const run = user
      ? await runUserScript(spec, symbol, given, context, others, arrivals, user, ev)
      : { entry: spec.entry, result: await runBuiltIn(spec, given, context, others, arrivals, ev) };
    const before = marks.size;
    const cells = readRun(run.entry, run.result, given, dense.map((b) => b.time as number), spec.inputs, marks);
    if (marks.size > before) for (const [k, t] of marks) ev.onMark(k, t);
    return { symbol, cells };
  } catch (e) {
    return { symbol, cells: {}, error: e instanceof Error ? e.message : String(e) };
  }
}

/** A built-in: calculated here; a run that needs bars of another symbol not loaded yet waits for them (a few times). */
async function runBuiltIn(spec: ScanSpec, given: Bar[], context: object, others: OtherSymbolBars, arrivals: Arrivals, ev: ScanEvents): Promise<unknown> {
  const chart = {
    ...context,
    bars: (s: string, tf: string) => others.bars(s, tf, spec.interval),
    symbolInfo: (s: string) => others.symbolInfo(s),
    seedSymbol,
    chartId: "script-screener",
  };
  const calculate = spec.entry.calculate as (bars: Bar[], inputs: unknown, chart: unknown) => unknown;
  for (let attempt = 0; ; attempt++) {
    try {
      return calculate(given, structuredClone(spec.inputs), chart);
    } catch (e) {
      if (!(e instanceof MissingSymbolDataError) || attempt >= 3 || !ev.wanted()) throw e;
      await arrivals.wait(15_000);
    }
  }
}

/** A user script: Pine runs in the PineWASM host, an OakScript in the script worker (a run asking for bars of other
 *  symbols waits for them, a few times). */
async function runUserScript(
  spec: ScanSpec,
  symbol: string,
  given: Bar[],
  context: object,
  others: OtherSymbolBars,
  arrivals: Arrivals,
  user: Promise<UserPlan>,
  ev: ScanEvents,
): Promise<{ entry: IndicatorRegistryEntry; result: unknown }> {
  const plan = await user;
  if (plan.language === "pine") {
    const out = await pineEngineHost.run(plan.scriptId, plan.source, given, structuredClone(spec.inputs));
    const error = pineRunError(out);
    if (error) throw new Error(error);
    return { entry: plan.entry, result: out.result };
  }
  const symbols: OtherSymbolData = { bars: {}, info: {} };
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await getOakEngine().run(plan.scriptId, given, structuredClone(spec.inputs), { ...context, studyId: symbol } as never, symbols);
      return { entry: plan.entry, result };
    } catch (e) {
      const missing = e instanceof OakEngineError ? e.detail.missing : undefined;
      if (!missing?.length || attempt >= 3 || !ev.wanted()) throw e;
      for (const m of missing) {
        let bars = others.bars(m.symbol, m.timeframe, spec.interval);
        if (!bars) {
          await arrivals.wait(15_000);
          bars = others.bars(m.symbol, m.timeframe, spec.interval);
        }
        symbols.bars[`${m.symbol}|${m.timeframe}`] = bars ?? [];
        const info = others.symbolInfo(m.symbol);
        if (info) symbols.info[m.symbol] = info;
      }
    }
  }
}
