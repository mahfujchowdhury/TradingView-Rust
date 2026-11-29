/*
 * Main-thread host for the PineWASM engine commands. The Rust commands return
 * their result as a JSON string (`pine_compile_json` and the run variants) or a
 * typed value (`pine_diagnostics`); this module parses those, keeps the last
 * compiled surface of each script, and maps the wire shapes to the
 * `OakCompiledMeta` / `IndicatorResult` the chart already consumes.
 *
 * Failures are data here: a command error or a malformed JSON reply becomes a
 * diagnostic instead of a rejected promise, so the editor/legend can show it.
 */
import { commands } from '../../bindings';
import type { OakBar, OakCompiledMeta } from '../oakscript/engine-types';
import { pineMetaToOakMeta } from './meta';
import { pineRunToIndicatorResult, type PineMappedRun } from './result';
import type { PineCompileWire, PineDiagnosticWire, PineRunEnvelopeWire } from './pine-wire';

export type PineBar = OakBar;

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
export function pineDatasetKey(bars: PineBar[]): string {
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
  return `${count}:${first.time}:${last.time}:${last.close}:${last.volume ?? 0}:${fnv1a(samples.join(";"))}`;
}

export type PineInputOverride = {
  id: number;
  kind: 'int' | 'float' | 'bool' | 'string';
  value: string;
};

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
  meta: OakCompiledMeta | undefined;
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
) => Promise<CommandResult<string>>;

type DatasetScriptCommand = (
  scriptId: string | null,
  source: string | null,
  datasetId: string,
  inputs: PineInputOverride[],
) => Promise<CommandResult<string>>;

type DatasetPutCommand = (datasetId: string, bars: PineCommandBar[]) => Promise<CommandResult<unknown>>;

/** The command surface this module uses. The dataset commands are optional so
 *  an older generated binding still runs through the raw per-run commands. */
type PineCommands = {
  pineDatasetPut?: DatasetPutCommand;
  pineRunDatasetJson?: DatasetScriptCommand;
  pineUpdateDatasetJson?: DatasetScriptCommand;
  pineBacktestDatasetJson?: DatasetScriptCommand;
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

function failedRun(error: string | undefined, meta: OakCompiledMeta | undefined, bars: PineBar[], text?: string): PineRunResult {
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

export class PineEngineHost {
  private compiled = new Map<string, OakCompiledMeta>();
  private datasets = new Set<string>();
  private uploads = new Map<string, Promise<boolean>>();

  /** The dataset keys uploaded by this host; exposed for tests. */
  get datasetKeys(): string[] {
    return [...this.datasets];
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

  run(scriptId: string | null, source: string | null, bars: PineBar[], inputs: PineInputs = []): Promise<PineRunResult> {
    const overrides = this.overridesFor(scriptId, inputs);
    return this.executeScript('run', scriptId, source, bars, overrides);
  }

  update(scriptId: string | null, source: string | null, bars: PineBar[], inputs: PineInputs = []): Promise<PineRunResult> {
    const overrides = this.overridesFor(scriptId, inputs);
    return this.executeScript('update', scriptId, source, bars, overrides);
  }

  backtest(scriptId: string | null, source: string | null, bars: PineBar[], inputs: PineInputs = []): Promise<PineRunResult> {
    const overrides = this.overridesFor(scriptId, inputs);
    return this.executeScript('backtest', scriptId, source, bars, overrides);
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
  ): Promise<PineRunResult> {
    const table = pineCommands();
    const put = table.pineDatasetPut;
    const datasetCommand = datasetCommandFor(table, kind);
    const rawCommand = rawCommandFor(table, kind);
    if (put && datasetCommand) {
      const datasetId = pineDatasetKey(bars);
      if (await this.ensureDataset(datasetId, bars, put)) {
        return this.execute(() => datasetCommand(scriptId, source, datasetId, overrides), scriptId, bars);
      }
    }
    return this.execute(() => rawCommand(scriptId, source, commandBars(bars), overrides), scriptId, bars);
  }

  /** Upload the series for `datasetId` once, even when several runs ask at the
   *  same time; a failed upload is retried by the next run. */
  private async ensureDataset(datasetId: string, bars: PineBar[], put: DatasetPutCommand): Promise<boolean> {
    if (this.datasets.has(datasetId)) return true;
    const pending = this.uploads.get(datasetId);
    if (pending) return pending;
    const upload = commandStatus(() => put(datasetId, commandBars(bars)))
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
    const mapped = pineRunToIndicatorResult(envelope, meta, bars);
    return { ...mapped, barsExecuted: envelope.result.barsExecuted, runMs: envelope.result.runMs };
  }
}

/** The window's shared host: the editor and every chart share the compiled surface and command cache. */
export const pineEngineHost = new PineEngineHost();


