/*
 * Main-thread host for the PineWASM engine commands. The Rust commands return
 * their result as a JSON string (`pine_compile_json` and the run variants) or a
 * typed value (`pine_diagnostics`); this module parses those, keeps the last
 * compiled surface of each script, and maps the wire shapes to the
 * `ScriptCompiledMeta` / `IndicatorResult` the chart already consumes.
 *
 * Failures are data here: a command error or a malformed JSON reply becomes a
 * diagnostic instead of a rejected promise, so the editor/legend can show it.
 */
import type { ChartContext } from 'oakscriptjs/script';
import { commands } from '../../bindings';
import type { StrategyProperties } from '../../backtester/types';
import type { ScriptBar, ScriptCompiledMeta } from '../pine-editor/engine-types';
import { pineMetaToOakMeta } from './meta';
import { pineRunToIndicatorResult, type PineMappedRun } from './result';
import type { PineCompileWire, PineDiagnosticWire, PineRunEnvelopeWire } from './pine-wire';
import { pineContextKey, pineContextOf, type PineContext } from './context';

export type PineBar = ScriptBar;

/** The command's `PineBar`: `volume` is required on the wire, so a chart bar
 *  without volume reaches the engine as zero. */
type PineCommandBar = Omit<PineBar, "volume"> & { volume: number };

function commandBars(bars: PineBar[]): PineCommandBar[] {
  return bars.map((bar) => ({
    time: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume ?? 0,
  }));
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * A stable identity for a bar series: length, endpoints and a cheap hash of
 * sampled OHLC. The same series always uploads once, and a changed series gets
 * a new key, so the Rust side never runs over stale bars.
 */
export function pineDatasetKey(bars: PineBar[], chart?: ChartContext): string {
  const count = bars.length;
  if (count === 0) return "empty";
  const first = bars[0];
  const last = bars[count - 1];
  const stride = Math.max(1, Math.floor(count / 16));
  const samples: string[] = [];
  for (let i = 0; i < count; i += stride) {
    const bar = bars[i];
    samples.push(`${bar.time},${bar.open},${bar.high},${bar.low},${bar.close},${bar.volume ?? 0}`);
  }
  const context = pineContextKey(pineContextOf(chart));
  return `${count}:${first.time}:${last.time}:${last.close}:${last.volume ?? 0}:${fnv1a(samples.join(";"))}${context ? `:${context}` : ""}`;
}

function barIdentity(bar: PineBar): string {
  return `${bar.time},${bar.open},${bar.high},${bar.low},${bar.close},${bar.volume ?? 0}`;
}

function copyBar(bar: PineBar): PineBar {
  return {
    time: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  };
}

function sameBar(left: PineBar | undefined, right: PineBar | undefined): boolean {
  return left !== undefined && right !== undefined && barIdentity(left) === barIdentity(right);
}

/** A stable identity for one bar series as it grows: the first bar stays the
 *  same while updates append, so its key names the same chart stream. */
export function pineDatasetStreamKey(bars: PineBar[], chart?: ChartContext): string {
  const first = bars[0];
  const context = pineContextKey(pineContextOf(chart));
  return first ? `${first.time}:${fnv1a(barIdentity(first))}${context ? `:${context}` : ""}` : "empty";
}

/** The identity of one live session. The source and inputs are part of it in
 *  full, so a changed script or setting cannot advance the previous VM state. */
export function pineSessionKey(
  scriptId: string | null,
  source: string | null,
  inputs: PineInputOverride[],
  bars: PineBar[] = [],
  chart?: ChartContext,
): string {
  return JSON.stringify([scriptId, source, inputs, pineDatasetStreamKey(bars, chart)]);
}

function extendsBars(stored: PineBar[], bars: PineBar[]): boolean {
  if (bars.length < stored.length) return false;
  for (let i = 0; i < stored.length; i++) {
    if (!sameBar(stored[i], bars[i])) return false;
  }
  return true;
}

export type PineInputOverride = {
  id: number;
  kind: 'int' | 'float' | 'bool' | 'string';
  value: string;
};

/** Strategy property overrides sent with a backtest. Every field is omitted
 *  when the app did not change it, so PineWASM keeps the script's declared
 *  value; only the properties the app exposes are mapped. */
export type PineStrategyOverrides = {
  initialCapital?: number;
  defaultQtyType?: StrategyProperties['defaultQtyType'];
  defaultQtyValue?: number;
  commissionType?: StrategyProperties['commissionType'];
  commissionValue?: number;
  slippage?: number;
  pyramiding?: number;
  backtestFillLimitsAssumption?: number;
  processOrdersOnClose?: boolean;
  closeEntriesRule?: StrategyProperties['closeEntriesRule'];
  calcOnEveryTick?: boolean;
  calcOnOrderFills?: boolean;
  calcOnEveryHistoryTick?: boolean;
  currency?: string;
  marginLong?: number;
  marginShort?: number;
  useBarMagnifier?: boolean;
  fillOrdersOnStandardOhlc?: boolean;
};

function finiteNumber(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Pine reads these as unsigned integers; a fractional or negative value is
 *  omitted rather than sent as something the command would reject. */
function unsignedInteger(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff ? value : undefined;
}

/** Map the Strategy Tester's camelCase properties to the wire overrides. */
export function pineStrategyOverrides(
  properties: Partial<StrategyProperties> | undefined,
): PineStrategyOverrides | undefined {
  if (!properties) return undefined;
  const overrides: PineStrategyOverrides = {};
  const initialCapital = finiteNumber(properties.initialCapital);
  if (initialCapital !== undefined) overrides.initialCapital = initialCapital;
  if (properties.defaultQtyType !== undefined) overrides.defaultQtyType = properties.defaultQtyType;
  const defaultQtyValue = finiteNumber(properties.defaultQtyValue);
  if (defaultQtyValue !== undefined) overrides.defaultQtyValue = defaultQtyValue;
  if (properties.commissionType !== undefined) overrides.commissionType = properties.commissionType;
  const commissionValue = finiteNumber(properties.commissionValue);
  if (commissionValue !== undefined) overrides.commissionValue = commissionValue;
  const slippage = unsignedInteger(properties.slippage);
  if (slippage !== undefined) overrides.slippage = slippage;
  const pyramiding = unsignedInteger(properties.pyramiding);
  if (pyramiding !== undefined) overrides.pyramiding = pyramiding;
  const fillLimits = unsignedInteger(properties.fillLimitsTicks);
  if (fillLimits !== undefined) overrides.backtestFillLimitsAssumption = fillLimits;
  if (properties.processOrdersOnClose !== undefined) overrides.processOrdersOnClose = properties.processOrdersOnClose;
  if (properties.closeEntriesRule !== undefined) overrides.closeEntriesRule = properties.closeEntriesRule;
  if (properties.calcOnEveryTick !== undefined) overrides.calcOnEveryTick = properties.calcOnEveryTick;
  if (properties.calcOnOrderFills !== undefined) overrides.calcOnOrderFills = properties.calcOnOrderFills;
  if (properties.calcOnEveryHistoryTick !== undefined) overrides.calcOnEveryHistoryTick = properties.calcOnEveryHistoryTick;
  if (properties.currency !== undefined) overrides.currency = properties.currency;
  const marginLong = finiteNumber(properties.marginLong);
  if (marginLong !== undefined) overrides.marginLong = marginLong;
  const marginShort = finiteNumber(properties.marginShort);
  if (marginShort !== undefined) overrides.marginShort = marginShort;
  if (properties.barMagnifier !== undefined) overrides.useBarMagnifier = properties.barMagnifier;
  if (properties.fillOrdersOnStandardOhlc !== undefined) overrides.fillOrdersOnStandardOhlc = properties.fillOrdersOnStandardOhlc;
  return Object.keys(overrides).length ? overrides : undefined;
}

/** The typed diagnostic of `pine_diagnostics` (source positions are 1-based). */
export type PineDiagnostic = {
  severity: string;
  code: string | null;
  message: string;
  line: number | null;
  column: number | null;
  endLine: number | null;
  endColumn: number | null;
  notes: string[];
};

export type PineCompileResult = {
  success: boolean;
  meta: ScriptCompiledMeta | undefined;
  diagnostics: PineDiagnosticWire[];
};

export type PineRunResult = PineMappedRun & { barsExecuted: number; runMs?: number };

/** Inputs may be overrides the adapter already built, or the settings' raw
 *  values (mapped with the last compile's input kinds). */
export type PineInputs = PineInputOverride[] | Record<string, unknown>;

type CommandResult<T> = { status: 'ok'; data: T } | { status: 'error'; error: string };

type PineRunKind = 'run' | 'update' | 'backtest';

type RawScriptCommand = (
  scriptId: string | null,
  source: string | null,
  bars: PineCommandBar[],
  inputs: PineInputOverride[],
  strategyOrContext?: PineStrategyOverrides | PineContext,
  context?: PineContext,
) => Promise<CommandResult<string>>;

type DatasetScriptCommand = (
  scriptId: string | null,
  source: string | null,
  datasetId: string,
  inputs: PineInputOverride[],
  strategy?: PineStrategyOverrides,
) => Promise<CommandResult<string>>;

type DatasetPutCommand = (datasetId: string, bars: PineCommandBar[], context?: PineContext) => Promise<CommandResult<unknown>>;

type SessionOpenCommand = (
  datasetId: string,
  scriptId: string,
  source: string,
  sessionId: string,
  inputs: PineInputOverride[],
) => Promise<CommandResult<string>>;

type SessionAdvanceCommand = (sessionId: string, bars: PineCommandBar[]) => Promise<CommandResult<string>>;

type SessionCloseCommand = (sessionId: string) => Promise<CommandResult<unknown>>;

/** The command surface this module uses. The dataset and session commands are
 *  optional so an older generated binding still runs through the raw per-run
 *  commands. */
type PineCommands = {
  pineDatasetPut?: DatasetPutCommand;
  pineRunDatasetJson?: DatasetScriptCommand;
  pineUpdateDatasetJson?: DatasetScriptCommand;
  pineBacktestDatasetJson?: DatasetScriptCommand;
  pineSessionOpen?: SessionOpenCommand;
  pineSessionAdvance?: SessionAdvanceCommand;
  pineSessionClose?: SessionCloseCommand;
  pineRunJson: RawScriptCommand;
  pineUpdateJson: RawScriptCommand;
  pineBacktestJson: RawScriptCommand;
};

function pineCommands(): PineCommands {
  return commands as unknown as PineCommands;
}

function rawCommandFor(table: PineCommands, kind: PineRunKind): RawScriptCommand {
  if (kind === 'run') return table.pineRunJson;
  if (kind === 'update') return table.pineUpdateJson;
  return table.pineBacktestJson;
}

function datasetCommandFor(table: PineCommands, kind: PineRunKind): DatasetScriptCommand | undefined {
  if (kind === 'run') return table.pineRunDatasetJson;
  if (kind === 'update') return table.pineUpdateDatasetJson;
  return table.pineBacktestDatasetJson;
}

function parseJson<T>(text: string): T | undefined {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function wireDiagnostic(text: string): PineDiagnosticWire {
  return { severity: 'error', code: null, message: text, labels: [], notes: [] };
}

function wireOf(value: Record<string, unknown>): PineDiagnosticWire | undefined {
  if (typeof value.message !== 'string') return undefined;
  const labels = Array.isArray(value.labels) ? (value.labels as PineDiagnosticWire['labels']) : [];
  const notes = Array.isArray(value.notes) ? value.notes.filter((note): note is string => typeof note === 'string') : [];
  return {
    severity: value.severity === 'warning' ? 'warning' : 'error',
    code: typeof value.code === 'string' ? value.code : null,
    message: value.message,
    labels,
    notes,
  };
}

function parsedDiagnostics(value: unknown): PineDiagnosticWire[] {
  if (typeof value === 'string') return value ? [wireDiagnostic(value)] : [];
  if (Array.isArray(value)) return value.flatMap(parsedDiagnostics);
  if (!isRecord(value)) return [];
  if (Array.isArray(value.diagnostics)) return parsedDiagnostics(value.diagnostics);
  const one = wireOf(value);
  return one ? [one] : [];
}

function failureDiagnostics(error: string | undefined, text?: string): PineDiagnosticWire[] {
  const source = error ?? text ?? '';
  const diagnostics = parsedDiagnostics(source ? parseJson<unknown>(source) : undefined);
  if (diagnostics.length) return diagnostics;
  return source ? [wireDiagnostic(source)] : [];
}

function typedDiagnostic(text: string): PineDiagnostic {
  return { severity: 'error', code: null, message: text, line: null, column: null, endLine: null, endColumn: null, notes: [] };
}

function typedOf(value: Record<string, unknown>): PineDiagnostic | undefined {
  if (typeof value.message !== 'string') return undefined;
  return {
    severity: typeof value.severity === 'string' ? value.severity : 'error',
    code: typeof value.code === 'string' ? value.code : null,
    message: value.message,
    line: numberOrNull(value.line),
    column: numberOrNull(value.column),
    endLine: numberOrNull(value.endLine),
    endColumn: numberOrNull(value.endColumn),
    notes: Array.isArray(value.notes) ? value.notes.filter((note): note is string => typeof note === 'string') : [],
  };
}

function typedDiagnosticsFrom(value: unknown): PineDiagnostic[] {
  if (typeof value === 'string') return value ? [typedDiagnostic(value)] : [];
  if (Array.isArray(value)) return value.flatMap(typedDiagnosticsFrom);
  if (!isRecord(value)) return [];
  if (Array.isArray(value.diagnostics)) return typedDiagnosticsFrom(value.diagnostics);
  const one = typedOf(value);
  return one ? [one] : [];
}

function typedDiagnosticsFromError(error: string): PineDiagnostic[] {
  const diagnostics = typedDiagnosticsFrom(parseJson<unknown>(error));
  return diagnostics.length ? diagnostics : [typedDiagnostic(error)];
}

function parseCompileWire(text: string): PineCompileWire | undefined {
  const value = parseJson<unknown>(text);
  if (!isRecord(value) || typeof value.success !== 'boolean' || !Array.isArray(value.diagnostics)) return undefined;
  if (value.success) {
    const meta = value.meta;
    if (!isRecord(meta) || !isRecord(meta.metadata)) return undefined;
    if (!Array.isArray(meta.inputs) || !Array.isArray(meta.plots) || !Array.isArray(meta.visuals) || !Array.isArray(meta.fills)) return undefined;
  }
  return value as unknown as PineCompileWire;
}

function parseRunEnvelope(text: string): PineRunEnvelopeWire | undefined {
  const value = parseJson<unknown>(text);
  if (!isRecord(value)) return undefined;
  const result = value.result;
  if (!isRecord(result)) return undefined;
  if (!Array.isArray(result.plots) || !Array.isArray(result.diagnostics) || !Array.isArray(result.runtimeErrors)) return undefined;
  if (typeof result.barsExecuted !== 'number') return undefined;
  return value as unknown as PineRunEnvelopeWire;
}

function envelopeFailed(envelope: PineRunEnvelopeWire): boolean {
  return envelope.result.diagnostics.some((diagnostic) => diagnostic.severity === 'error');
}

async function commandJson(call: () => Promise<CommandResult<string>>): Promise<{ json?: string; error?: string }> {
  try {
    const result = await call();
    return result.status === 'ok' ? { json: result.data } : { error: result.error };
  } catch (thrown) {
    return { error: thrown instanceof Error ? thrown.message : String(thrown) };
  }
}

/** `undefined` when the command succeeded, otherwise its failure text. */
async function commandStatus(call: () => Promise<CommandResult<unknown>>): Promise<string | undefined> {
  try {
    const result = await call();
    return result.status === 'ok' ? undefined : result.error;
  } catch (thrown) {
    return thrown instanceof Error ? thrown.message : String(thrown);
  }
}

function inputId(value: unknown): number | undefined {
  const id = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isInteger(id) && id >= 0 ? id : undefined;
}

function inputKind(value: unknown): PineInputOverride['kind'] | undefined {
  return value === 'int' || value === 'float' || value === 'bool' || value === 'string' ? value : undefined;
}

function inputText(value: unknown, kind: PineInputOverride['kind']): string | undefined {
  if (kind === 'bool') {
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    return value === 'true' || value === 'false' ? value : undefined;
  }
  if (kind === 'string') return typeof value === 'string' ? value : undefined;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/**
 * The input overrides of the settings' values, named by the compiled
 * `inputConfig`. Kinds the Rust command cannot read yet (source, color, enum,
 * time) are left out so the engine keeps their declared defaults.
 */
export function pineInputOverrides(values: Record<string, unknown>, inputConfig: readonly unknown[] | undefined): PineInputOverride[] {
  const overrides: PineInputOverride[] = [];
  for (const declaration of inputConfig ?? []) {
    if (!isRecord(declaration)) continue;
    const id = inputId(declaration.id);
    if (id === undefined) continue;
    const key = String(declaration.id);
    if (!(key in values)) continue;
    const value = values[key];
    if (value === undefined || value === null) continue;
    const kind = inputKind(declaration.type);
    if (!kind) continue;
    const text = inputText(value, kind);
    if (text === undefined) continue;
    overrides.push({ id, kind, value: text });
  }
  return overrides;
}

function failedRun(error: string | undefined, meta: ScriptCompiledMeta | undefined, bars: PineBar[], text?: string): PineRunResult {
  const envelope: PineRunEnvelopeWire = {
    fullRunReason: null,
    result: {
      diagnostics: failureDiagnostics(error, text),
      runtimeErrors: [],
      plots: [],
      barsExecuted: 0,
      compile: null,
    },
  };
  return { ...pineRunToIndicatorResult(envelope, meta, bars), barsExecuted: 0 };
}

const MAX_HOST_SESSIONS = 8;

type PineSessionState = {
  sessionId: string;
  streamKey: string;
  bars: PineBar[];
};

export class PineEngineHost {
  private compiled = new Map<string, ScriptCompiledMeta>();
  private datasets = new Set<string>();
  private uploads = new Map<string, Promise<boolean>>();
  private sessions = new Map<string, PineSessionState>();
  private sessionSeq = 0;

  /** The dataset keys uploaded by this host; exposed for tests. */
  get datasetKeys(): string[] {
    return [...this.datasets];
  }

  /** The live session keys; exposed for tests. */
  get sessionKeys(): string[] {
    return [...this.sessions.keys()];
  }

  async compile(scriptId: string, source: string): Promise<PineCompileResult> {
    const response = await commandJson(() => commands.pineCompileJson(scriptId, source));
    if (response.json === undefined) {
      this.compiled.delete(scriptId);
      return { success: false, meta: undefined, diagnostics: failureDiagnostics(response.error) };
    }
    const wire = parseCompileWire(response.json);
    if (!wire) {
      this.compiled.delete(scriptId);
      return { success: false, meta: undefined, diagnostics: failureDiagnostics(response.error, response.json) };
    }
    const meta = pineMetaToOakMeta(wire);
    if (wire.success && meta) this.compiled.set(scriptId, meta);
    else this.compiled.delete(scriptId);
    return { success: wire.success, meta, diagnostics: wire.diagnostics };
  }

  run(
    scriptId: string | null,
    source: string | null,
    bars: PineBar[],
    inputs: PineInputs = [],
    chart?: ChartContext,
  ): Promise<PineRunResult> {
    const overrides = this.overridesFor(scriptId, inputs);
    return this.executeScript('run', scriptId, source, bars, overrides, undefined, chart);
  }

  update(
    scriptId: string | null,
    source: string | null,
    bars: PineBar[],
    inputs: PineInputs = [],
    chart?: ChartContext,
  ): Promise<PineRunResult> {
    const overrides = this.overridesFor(scriptId, inputs);
    return this.executeIncremental(scriptId, source, bars, overrides, chart);
  }

  /** Close every live session; exposed for tests and for a window that drops
   *  its charts. The commands stay optional, so an older binding is a no-op. */
  async resetSessions(): Promise<void> {
    const sessions = [...this.sessions.values()];
    this.sessions.clear();
    await Promise.all(sessions.map((session) => this.closeSession(session)));
  }

  backtest(
    scriptId: string | null,
    source: string | null,
    bars: PineBar[],
    inputs: PineInputs = [],
    properties?: Partial<StrategyProperties>,
    chart?: ChartContext,
  ): Promise<PineRunResult> {
    const overrides = this.overridesFor(scriptId, inputs);
    return this.executeScript(
      'backtest',
      scriptId,
      source,
      bars,
      overrides,
      pineStrategyOverrides(properties),
      chart,
    );
  }

  async cancel(runId: string): Promise<boolean> {
    try {
      const result = await commands.pineCancel(runId);
      return result.status === 'ok' && result.data === true;
    } catch {
      return false;
    }
  }

  async diagnostics(source: string): Promise<PineDiagnostic[]> {
    try {
      const result = await commands.pineDiagnostics(source);
      return result.status === 'ok' ? (result.data as unknown as PineDiagnostic[]) : typedDiagnosticsFromError(result.error);
    } catch (thrown) {
      return typedDiagnosticsFromError(thrown instanceof Error ? thrown.message : String(thrown));
    }
  }

  private overridesFor(scriptId: string | null, inputs: PineInputs): PineInputOverride[] {
    if (Array.isArray(inputs)) return inputs;
    return pineInputOverrides(inputs, scriptId === null ? undefined : this.compiled.get(scriptId)?.inputConfig);
  }

  /** Prefer a dataset run; fall back to the raw command when the binding or
   *  the upload is unavailable, so tests and older builds keep working. */
  private async executeScript(
    kind: PineRunKind,
    scriptId: string | null,
    source: string | null,
    bars: PineBar[],
    overrides: PineInputOverride[],
    strategy?: PineStrategyOverrides,
    chart?: ChartContext,
  ): Promise<PineRunResult> {
    const table = pineCommands();
    const put = table.pineDatasetPut;
    const datasetCommand = datasetCommandFor(table, kind);
    const rawCommand = rawCommandFor(table, kind);
    const context = pineContextOf(chart);
    if (put && datasetCommand) {
      const datasetId = pineDatasetKey(bars, chart);
      if (await this.ensureDataset(datasetId, bars, put, context)) {
        return this.execute(
          () =>
            strategy === undefined
              ? datasetCommand(scriptId, source, datasetId, overrides)
              : datasetCommand(scriptId, source, datasetId, overrides, strategy),
          scriptId,
          bars,
        );
      }
    }
    return this.execute(
      () => {
        const call = commandBars(bars);
        if (kind === 'backtest') {
          if (context) return rawCommand(scriptId, source, call, overrides, strategy, context);
          return strategy === undefined
            ? rawCommand(scriptId, source, call, overrides)
            : rawCommand(scriptId, source, call, overrides, strategy);
        }
        return context
          ? rawCommand(scriptId, source, call, overrides, context)
          : rawCommand(scriptId, source, call, overrides);
      },
      scriptId,
      bars,
    );
  }

  /** A live update over a growing series: open a PineWASM session once, then
   *  send only the bars appended since the last update. A source, input or
   *  dataset change resets the session; a missing session command, a failed
   *  open or a fallback reason re-runs the full history as before. */
  private async executeIncremental(
    scriptId: string | null,
    source: string | null,
    bars: PineBar[],
    overrides: PineInputOverride[],
    chart?: ChartContext,
  ): Promise<PineRunResult> {
    const table = pineCommands();
    const open = table.pineSessionOpen;
    const advance = table.pineSessionAdvance;
    const fullRun = () => this.executeScript('update', scriptId, source, bars, overrides, undefined, chart);
    if (!open || !advance || scriptId === null || source === null) return fullRun();

    const id = scriptId;
    const script = source;
    const key = pineSessionKey(id, script, overrides, bars, chart);
    const streamKey = pineDatasetStreamKey(bars, chart);
    let state = this.sessions.get(key);
    let resetReason: string | null = null;
    if (state && (state.streamKey !== streamKey || !extendsBars(state.bars, bars))) {
      resetReason = "full run (the data changed; the Pine session was rebuilt)";
      this.sessions.delete(key);
      await this.closeSession(state);
      state = undefined;
    }

    if (state) {
      const current = state;
      const tail = bars.slice(current.bars.length);
      const response = await commandJson(() => advance(current.sessionId, commandBars(tail)));
      let advanceReason: string | null = null;
      if (response.json !== undefined) {
        const envelope = parseRunEnvelope(response.json);
        if (envelope) {
          if (envelope.fullRunReason === null && !envelopeFailed(envelope)) {
            current.bars = bars.map(copyBar);
            return this.mapEnvelope(envelope, id, bars);
          }
          advanceReason = envelope.fullRunReason;
        }
      }
      // The session could not advance; drop it and let the existing full-run
      // path answer with its own reason instead of pretending it was incremental.
      this.sessions.delete(key);
      await this.closeSession(current);
      const fallback = await fullRun();
      return advanceReason === null ? fallback : { ...fallback, fullRunReason: advanceReason };
    }

    if (await this.closeStreamSessions(streamKey, key)) {
      resetReason = "full run (the script source or inputs changed; the Pine session was rebuilt)";
    }

    const put = table.pineDatasetPut;
    const datasetId = pineDatasetKey(bars, chart);
    if (!put || !(await this.ensureDataset(datasetId, bars, put, pineContextOf(chart)))) return fullRun();

    // The local map keeps the full key (source and inputs included); the id the
    // engine sees is compact, and the sequence makes two opens distinct even if
    // the hash collides.
    const sessionId = `${fnv1a(key)}#${++this.sessionSeq}`;
    const response = await commandJson(() => open(datasetId, id, script, sessionId, overrides));
    if (response.json === undefined) return fullRun();
    const envelope = parseRunEnvelope(response.json);
    if (!envelope) return failedRun(response.error, this.compiled.get(id), bars, response.json);
    if (envelope.fullRunReason === null && !envelopeFailed(envelope)) {
      this.sessions.set(key, { sessionId, streamKey, bars: bars.map(copyBar) });
      this.trimSessions();
    }
    // A fallback with an error (for example an evicted dataset) still needs the
    // upload-and-run path; a strategy fallback carries a real result instead.
    if (envelope.fullRunReason !== null && envelopeFailed(envelope)) return fullRun();
    const mapped = this.mapEnvelope(envelope, id, bars);
    return resetReason !== null && envelope.fullRunReason === null
      ? { ...mapped, fullRunReason: resetReason }
      : mapped;
  }

  private async closeStreamSessions(streamKey: string, keepKey: string): Promise<boolean> {
    let closed = false;
    for (const [key, state] of [...this.sessions]) {
      if (key === keepKey || state.streamKey !== streamKey) continue;
      this.sessions.delete(key);
      await this.closeSession(state);
      closed = true;
    }
    return closed;
  }

  private async closeSession(state: PineSessionState): Promise<void> {
    const close = pineCommands().pineSessionClose;
    if (!close) return;
    await commandStatus(() => close(state.sessionId));
  }

  private trimSessions(): void {
    while (this.sessions.size > MAX_HOST_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) return;
      const state = this.sessions.get(oldest);
      this.sessions.delete(oldest);
      if (state) void this.closeSession(state);
    }
  }

  /** Upload the series for `datasetId` once, even when several runs ask at the
   *  same time; a failed upload is retried by the next run. */
  private async ensureDataset(
    datasetId: string,
    bars: PineBar[],
    put: DatasetPutCommand,
    context: PineContext | undefined,
  ): Promise<boolean> {
    if (this.datasets.has(datasetId)) return true;
    const pending = this.uploads.get(datasetId);
    if (pending) return pending;
    const upload = commandStatus(() =>
      context ? put(datasetId, commandBars(bars), context) : put(datasetId, commandBars(bars)),
    )
      .then((error) => {
        const stored = error === undefined;
        if (stored) this.datasets.add(datasetId);
        return stored;
      })
      .finally(() => {
        this.uploads.delete(datasetId);
      });
    this.uploads.set(datasetId, upload);
    return upload;
  }

  private async execute(call: () => Promise<CommandResult<string>>, scriptId: string | null, bars: PineBar[]): Promise<PineRunResult> {
    const response = await commandJson(call);
    const meta = scriptId === null ? undefined : this.compiled.get(scriptId);
    if (response.json === undefined) return failedRun(response.error, meta, bars);
    const envelope = parseRunEnvelope(response.json);
    if (!envelope) return failedRun(response.error, meta, bars, response.json);
    return this.mapEnvelope(envelope, scriptId, bars);
  }

  private mapEnvelope(envelope: PineRunEnvelopeWire, scriptId: string | null, bars: PineBar[]): PineRunResult {
    const meta = scriptId === null ? undefined : this.compiled.get(scriptId);
    const mapped = pineRunToIndicatorResult(envelope, meta, bars);
    return { ...mapped, barsExecuted: envelope.result.barsExecuted, runMs: envelope.result.runMs };
  }
}

/** The window's shared host: the editor and every chart share the compiled surface and command cache. */
export const pineEngineHost = new PineEngineHost();


