/*
 * Pine compiler diagnostics to Monaco markers.
 *
 * A compile reply describes positions either as UTF-8 byte spans (`labels` of
 * the raw wire shape) or as 1-based lines and columns (the typed
 * `pine_diagnostics` shape). `pineMarkers` wants the latter, so this module
 * converts both, then sets the markers on a model through the small piece of
 * `monaco.editor` it needs. Monaco is imported as a type only, so the
 * conversion and the marker calls can be unit-tested without the editor.
 *
 * Only compile diagnostics come through here: runtime errors are not editor
 * markers.
 */
import type { editor } from "monaco-editor";
import { pineMarkers, type PineDiagnostic, type PineDiagnosticSeverity } from "./pine-language";
import type { PineSourceSpan } from "../pine/pine-wire";

/** The marker owner the panel and the editor share. */
export const PINE_MARKER_OWNER = "pine";

/** One diagnostic of a Pine compile: the raw wire shape, or the typed shape. */
export type PineCompileDiagnostic = {
  severity?: string | null;
  code?: string | null;
  message: string;
  labels?: readonly { span: PineSourceSpan; message?: string | null }[] | null;
  notes?: readonly string[] | null;
  line?: number | null;
  column?: number | null;
  endLine?: number | null;
  endColumn?: number | null;
};

/** The callbacks the panel uses to put a compile's diagnostics on the editor's model. */
export type PineDiagnosticsBridge = {
  setPineDiagnostics(scriptId: string, diagnostics: readonly PineCompileDiagnostic[], source?: string): void;
  clearPineDiagnostics(scriptId: string): void;
};

/** What markers need from a model. */
export type PineMarkerModel = {
  getValue(): string;
};

/** The part of `monaco.editor` markers use; a fake is enough in tests. */
export type PineMarkerApi<Model> = {
  setModelMarkers(model: Model, owner: string, markers: editor.IMarkerData[]): void;
};

const SEVERITY_NAMES: Readonly<Record<string, PineDiagnosticSeverity>> = {
  error: "error",
  warning: "warning",
  info: "info",
  hint: "hint",
};

function severityOf(value: string | null | undefined): PineDiagnosticSeverity {
  const name = value ?? "";
  return Object.prototype.hasOwnProperty.call(SEVERITY_NAMES, name) ? SEVERITY_NAMES[name] : "error";
}

/** The label and note text that is not already the message, so a marker keeps the compiler's hints. */
function messageOf(diagnostic: PineCompileDiagnostic): string {
  const extras: string[] = [];
  for (const label of diagnostic.labels ?? []) {
    const text = label.message?.trim();
    if (text && text !== diagnostic.message && !extras.includes(text)) extras.push(text);
  }
  for (const note of diagnostic.notes ?? []) {
    const text = note.trim();
    if (text && text !== diagnostic.message && !extras.includes(text)) extras.push(text);
  }
  return extras.length ? `${diagnostic.message}\n${extras.join("\n")}` : diagnostic.message;
}

function positiveInteger(value: number | null | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 1 ? Math.trunc(value) : undefined;
}

function utf8Length(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

type LineColumn = { line: number; column: number };

/** A UTF-8 byte offset as a 1-based line and column. An offset inside a code
 *  point lands on that character's start, which is safe for a marker. */
function utf8OffsetToPosition(source: string, offset: number): LineColumn {
  const target = Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0;
  let bytes = 0;
  let index = 0;
  let line = 1;
  let lineStart = 0;
  while (index < source.length) {
    if (target <= bytes) return { line, column: index - lineStart + 1 };
    const codePoint = source.codePointAt(index)!;
    const charLength = codePoint > 0xffff ? 2 : 1;
    if (codePoint === 0x0a) {
      if (target < bytes + 1) return { line, column: index - lineStart + 1 };
      bytes += 1;
      index += 1;
      line += 1;
      lineStart = index;
      continue;
    }
    if (codePoint === 0x0d) {
      const crlf = source.charCodeAt(index + 1) === 0x0a;
      const newlineBytes = crlf ? 2 : 1;
      if (target < bytes + newlineBytes) return { line, column: index - lineStart + 1 };
      bytes += newlineBytes;
      index += crlf ? 2 : 1;
      line += 1;
      lineStart = index;
      continue;
    }
    const size = utf8Length(codePoint);
    if (target < bytes + size) return { line, column: index - lineStart + 1 };
    bytes += size;
    index += charLength;
  }
  return { line, column: index - lineStart + 1 };
}

type DiagnosticPosition = { line: number; column: number; endLine?: number; endColumn?: number };

function positionOf(diagnostic: PineCompileDiagnostic, source: string | undefined): DiagnosticPosition | undefined {
  const line = positiveInteger(diagnostic.line);
  if (line !== undefined) {
    return {
      line,
      column: positiveInteger(diagnostic.column) ?? 1,
      endLine: positiveInteger(diagnostic.endLine),
      endColumn: positiveInteger(diagnostic.endColumn),
    };
  }
  if (source === undefined) return undefined;
  const label = diagnostic.labels?.find((candidate) => {
    const span = candidate.span;
    return Number.isFinite(span.start) && Number.isFinite(span.end);
  });
  if (!label) return undefined;
  const start = utf8OffsetToPosition(source, label.span.start);
  const end = utf8OffsetToPosition(source, label.span.end);
  let endLine = end.line;
  let endColumn = end.column;
  if (endLine < start.line) {
    endLine = start.line;
    endColumn = start.column + 1;
  } else if (endLine === start.line && endColumn <= start.column) {
    endColumn = start.column + 1;
  }
  return { line: start.line, column: start.column, endLine, endColumn };
}

/** Compile diagnostics as the `PineDiagnostic` list `pineMarkers` takes.
 *  Typed diagnostics keep their line and column; raw label spans are converted
 *  only when the compiled source is supplied (spans are UTF-8 byte offsets). */
export function pineDiagnosticsFromCompile(
  diagnostics: readonly PineCompileDiagnostic[],
  source?: string,
): PineDiagnostic[] {
  const converted: PineDiagnostic[] = [];
  for (const diagnostic of diagnostics) {
    const position = positionOf(diagnostic, source);
    if (!position) continue;
    const marker: PineDiagnostic = {
      line: position.line,
      column: position.column,
      severity: severityOf(diagnostic.severity),
      message: messageOf(diagnostic),
    };
    if (position.endLine !== undefined) marker.endLine = position.endLine;
    if (position.endColumn !== undefined) marker.endColumn = position.endColumn;
    if (diagnostic.code) marker.code = diagnostic.code;
    converted.push(marker);
  }
  return converted;
}

/** Set the compile's markers on `model` under the Pine owner. The supplied
 *  source is the compiled text the spans refer to; without it the model's
 *  current text is used for conversion. */
export function applyPineMarkers<Model extends PineMarkerModel>(
  api: PineMarkerApi<Model>,
  model: Model,
  diagnostics: readonly PineCompileDiagnostic[],
  source?: string,
): editor.IMarkerData[] {
  const modelSource = model.getValue();
  const converted = pineDiagnosticsFromCompile(diagnostics, source ?? modelSource);
  const markers = pineMarkers(converted, modelSource);
  api.setModelMarkers(model, PINE_MARKER_OWNER, markers);
  return markers;
}

/** Remove this module's markers from `model`, leaving other owners' markers. */
export function clearPineMarkers<Model>(api: PineMarkerApi<Model>, model: Model): void {
  api.setModelMarkers(model, PINE_MARKER_OWNER, []);
}
