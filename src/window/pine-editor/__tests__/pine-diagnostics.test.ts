import { describe, expect, it } from "vitest";
import type { editor } from "monaco-editor";
import {
  applyPineMarkers,
  clearPineMarkers,
  PINE_MARKER_OWNER,
  pineDiagnosticsFromCompile,
  type PineCompileDiagnostic,
  type PineMarkerModel,
} from "../pine-diagnostics";

const SOURCE = "//@version=6\nplot(close)\n";

describe("pineDiagnosticsFromCompile", () => {
  it("turns a raw label span into a 1-based line and column", () => {
    const raw: PineCompileDiagnostic[] = [
      {
        severity: "error",
        code: "PINE001",
        message: "Undeclared identifier",
        labels: [{ span: { source: 0, start: 13, end: 17 }, message: "plot is not declared" }],
        notes: ["Did you mean plot?"],
      },
    ];

    const [diagnostic] = pineDiagnosticsFromCompile(raw, SOURCE);

    expect(diagnostic).toMatchObject({
      line: 2,
      column: 1,
      endLine: 2,
      endColumn: 5,
      severity: "error",
      code: "PINE001",
    });
    expect(diagnostic.message).toContain("Undeclared identifier");
    expect(diagnostic.message).toContain("plot is not declared");
    expect(diagnostic.message).toContain("Did you mean plot?");
  });

  it("counts UTF-8 bytes before the span", () => {
    const unicodeSource = "// é\nplot(close)\n";
    const raw: PineCompileDiagnostic[] = [
      {
        severity: "error",
        message: "bad call",
        labels: [{ span: { source: 0, start: 6, end: 10 }, message: "bad call" }],
      },
    ];

    const [diagnostic] = pineDiagnosticsFromCompile(raw, unicodeSource);

    expect(diagnostic).toMatchObject({ line: 2, column: 1, endLine: 2, endColumn: 5 });
  });

  it("passes typed line and column diagnostics through", () => {
    const [diagnostic] = pineDiagnosticsFromCompile([
      {
        severity: "warning",
        code: "W42",
        message: "careful",
        line: 3,
        column: 7,
        endLine: 3,
        endColumn: 12,
      },
    ]);

    expect(diagnostic).toEqual({
      line: 3,
      column: 7,
      endLine: 3,
      endColumn: 12,
      severity: "warning",
      message: "careful",
      code: "W42",
    });
  });

  it("keeps a missing code off the diagnostic", () => {
    const [diagnostic] = pineDiagnosticsFromCompile([{ severity: "error", code: null, message: "x", line: 1 }]);

    expect(diagnostic).not.toHaveProperty("code");
  });
});

describe("Pine markers", () => {
  type Model = PineMarkerModel & { id: string };

  function fakeApi() {
    const calls: { model: Model; owner: string; markers: editor.IMarkerData[] }[] = [];
    return {
      calls,
      api: {
        setModelMarkers(model: Model, owner: string, markers: editor.IMarkerData[]) {
          calls.push({ model, owner, markers });
        },
      },
    };
  }

  it("applies a compile's diagnostics to the model under the pine owner", () => {
    const { calls, api } = fakeApi();
    const model: Model = { id: "script", getValue: () => SOURCE };
    const raw: PineCompileDiagnostic[] = [
      {
        severity: "error",
        message: "bad call",
        labels: [{ span: { source: 0, start: 13, end: 17 }, message: "bad call" }],
      },
    ];

    const markers = applyPineMarkers(api, model, raw, SOURCE);

    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe(model);
    expect(calls[0].owner).toBe(PINE_MARKER_OWNER);
    expect(calls[0].markers).toBe(markers);
    expect(markers[0]).toMatchObject({
      severity: 8,
      message: "bad call",
      startLineNumber: 2,
      startColumn: 1,
      endLineNumber: 2,
      endColumn: 5,
    });
  });

  it("clears this module's markers by setting none", () => {
    const { calls, api } = fakeApi();
    const model: Model = { id: "script", getValue: () => SOURCE };

    clearPineMarkers(api, model);

    expect(calls).toEqual([{ model, owner: PINE_MARKER_OWNER, markers: [] }]);
    expect(PINE_MARKER_OWNER).toBe("pine");
  });
});
