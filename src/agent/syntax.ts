/*
 * Where a script error is. Pine diagnostics come from PineWASM with their line and column; this module maps the
 * compiler's wire shape to what an agent reads. The Monaco JavaScript service is kept only for legacy JavaScript
 * (JavaScript) scripts, whose engine reports a syntax error without its place. Loaded on the first such error only.
 */
import { pineDiagnosticsFromCompile, type PineCompileDiagnostic } from "../window/pine-editor/pine-diagnostics";

export type ScriptDiagnostic = {
  severity: "error" | "warning" | "info" | "hint";
  message: string;
  /** 1-based; null when the compiler gave no source position. */
  line: number | null;
  /** 1-based; null when the compiler gave no source position. */
  column: number | null;
  endLine: number | null;
  endColumn: number | null;
  code: string | null;
  notes?: string[];
};

function severityName(value: string | null | undefined): ScriptDiagnostic["severity"] {
  return value === "warning" || value === "info" || value === "hint" ? value : "error";
}

/** Pine compile diagnostics with 1-based positions. The raw wire shape states positions as UTF-8 spans, so the
 *  compiled source is needed to turn them into line and column; the typed `pine_diagnostics` shape already has them. */
export function pineScriptDiagnostics(
  diagnostics: readonly PineCompileDiagnostic[],
  source: string,
): ScriptDiagnostic[] {
  return diagnostics.map((diagnostic) => {
    const [positioned] = pineDiagnosticsFromCompile([diagnostic], source);
    const notes = (diagnostic.notes ?? []).filter((note): note is string => typeof note === "string");
    return {
      severity: positioned?.severity ?? severityName(diagnostic.severity),
      message: positioned?.message ?? diagnostic.message,
      line: positioned?.line ?? diagnostic.line ?? null,
      column: positioned?.column ?? diagnostic.column ?? null,
      endLine: positioned?.endLine ?? diagnostic.endLine ?? null,
      endColumn: positioned?.endColumn ?? diagnostic.endColumn ?? null,
      code: diagnostic.code ?? positioned?.code ?? null,
      ...(notes.length ? { notes } : {}),
    };
  });
}

export type SyntaxPlace = { message: string; line: number; column: number };

const CHECK_URI = "file:///pine-editor/agent-syntax-check.js";

/** Legacy JavaScript (JavaScript) only: Pine errors carry their position from the compiler. */
export async function locateSyntaxError(source: string): Promise<SyntaxPlace | null> {
  const { monaco, setupMonaco } = await import("../window/pine-editor/monaco-setup");
  setupMonaco();
  const uri = monaco.Uri.parse(CHECK_URI);
  const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(source, "javascript", uri);
  if (model.getValue() !== source) model.setValue(source);
  const getWorker = await monaco.typescript.getJavaScriptWorker();
  const worker = await getWorker(uri);
  const diags = await worker.getSyntacticDiagnostics(uri.toString());
  const d = diags.find((x) => x.start !== undefined);
  if (!d || d.start === undefined) return null;
  const pos = model.getPositionAt(d.start);
  const text = typeof d.messageText === "string" ? d.messageText : d.messageText.messageText;
  return { message: text, line: pos.lineNumber, column: pos.column };
}
