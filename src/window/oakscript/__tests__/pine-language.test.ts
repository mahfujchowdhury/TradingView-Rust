import { describe, expect, it } from "vitest";
import {
  PINE_BUILTIN_FUNCTIONS,
  PINE_BUILTIN_NAMESPACES,
  PINE_KEYWORDS,
  PINE_LANGUAGE_CONFIGURATION,
  PINE_LANGUAGE_DEFINITION,
  PINE_LANGUAGE_ID,
  PINE_OPERATORS,
  pineMarkers,
} from "../pine-language";

describe("Pine language data", () => {
  it("registers under the pine id with a tokenizer and word pattern", () => {
    expect(PINE_LANGUAGE_ID).toBe("pine");
    expect(PINE_LANGUAGE_DEFINITION.tokenizer.root).toBeDefined();
    expect(PINE_LANGUAGE_DEFINITION.wordPattern).toBeInstanceOf(RegExp);
    expect(PINE_LANGUAGE_CONFIGURATION.wordPattern).toBeInstanceOf(RegExp);
  });

  it("lists the Pine v6 keywords", () => {
    const keywords = [
      "if",
      "else",
      "for",
      "while",
      "var",
      "varip",
      "switch",
      "type",
      "method",
      "import",
      "export",
      "and",
      "or",
      "not",
      "true",
      "false",
      "na",
    ];
    expect(new Set(PINE_KEYWORDS).size).toBe(PINE_KEYWORDS.length);
    for (const keyword of keywords) expect(PINE_KEYWORDS).toContain(keyword);
  });

  it("lists the builtin functions and namespaces", () => {
    const functions = [
      "plotshape",
      "plot",
      "plotchar",
      "plotarrow",
      "plotcandle",
      "plotbar",
      "bgcolor",
      "barcolor",
      "alert",
      "alertcondition",
      "hline",
      "fill",
    ];
    const namespaces = [
      "ta",
      "math",
      "request",
      "strategy",
      "input",
      "color",
      "label",
      "line",
      "box",
      "table",
      "array",
      "matrix",
      "map",
    ];
    expect(new Set(PINE_BUILTIN_FUNCTIONS).size).toBe(PINE_BUILTIN_FUNCTIONS.length);
    expect(new Set(PINE_BUILTIN_NAMESPACES).size).toBe(PINE_BUILTIN_NAMESPACES.length);
    for (const name of functions) expect(PINE_BUILTIN_FUNCTIONS).toContain(name);
    for (const name of namespaces) expect(PINE_BUILTIN_NAMESPACES).toContain(name);
  });

  it("lists the operators", () => {
    for (const operator of [":=", "==", "!=", "<=", ">=", "=>", "+", "-", "*", "/", "%", "?", ":"]) {
      expect(PINE_OPERATORS).toContain(operator);
    }
  });

  it("uses // as the only comment and does not define a block comment", () => {
    expect(PINE_LANGUAGE_CONFIGURATION.comments?.lineComment).toBe("//");
    expect(PINE_LANGUAGE_CONFIGURATION.comments?.blockComment).toBeUndefined();
  });
});

describe("pineMarkers", () => {
  it("maps a diagnostic to 1-based Monaco positions", () => {
    const [marker] = pineMarkers([
      { line: 2, column: 3, endLine: 4, endColumn: 7, severity: "error", message: "unknown variable" },
    ]);
    expect(marker).toEqual({
      severity: 8,
      message: "unknown variable",
      startLineNumber: 2,
      startColumn: 3,
      endLineNumber: 4,
      endColumn: 7,
    });
  });

  it("maps every severity", () => {
    const severities = ["error", "warning", "info", "hint"] as const;
    const markers = pineMarkers(
      severities.map((severity, index) => ({ line: index + 1, column: 1, severity, message: severity })),
    );
    expect(markers.map((marker) => marker.severity)).toEqual([8, 4, 2, 1]);
  });

  it("defaults a missing column and end position", () => {
    const [marker] = pineMarkers([{ line: 5, severity: "warning", message: "here" }]);
    expect(marker).toMatchObject({
      startLineNumber: 5,
      startColumn: 1,
      endLineNumber: 5,
      endColumn: 2,
    });
  });

  it("defaults a missing end column to the first column of a later end line", () => {
    const [marker] = pineMarkers([{ line: 2, column: 3, endLine: 4, severity: "warning", message: "spans" }]);
    expect(marker).toMatchObject({ endLineNumber: 4, endColumn: 1 });
  });

  it("keeps a compiler code and omits a null one", () => {
    const [withCode] = pineMarkers([{ line: 1, severity: "error", message: "x", code: "PINE001" }]);
    const [withoutCode] = pineMarkers([{ line: 1, severity: "error", message: "x", code: null }]);
    expect(withCode.code).toBe("PINE001");
    expect(withoutCode).not.toHaveProperty("code");
  });

  it("clamps a line past the end of the model", () => {
    const [marker] = pineMarkers([{ line: 99, severity: "error", message: "x" }], "one\ntwo\nthree");
    expect(marker).toMatchObject({
      startLineNumber: 3,
      startColumn: 1,
      endLineNumber: 3,
      endColumn: 2,
    });
  });

  it("keeps columns when only the line is out of range", () => {
    const [marker] = pineMarkers(
      [{ line: 99, column: 4, endLine: 99, endColumn: 9, severity: "error", message: "x" }],
      "one\ntwo\nthree",
    );
    expect(marker).toMatchObject({
      startLineNumber: 3,
      startColumn: 4,
      endLineNumber: 3,
      endColumn: 9,
    });
  });

  it("clamps an end line past the model onto the last line", () => {
    const [marker] = pineMarkers(
      [{ line: 2, column: 2, endLine: 99, endColumn: 99, severity: "error", message: "x" }],
      "one\ntwo\nthree",
    );
    expect(marker).toMatchObject({
      startLineNumber: 2,
      endLineNumber: 3,
    });
  });

  it("pulls an end line before the start line back onto the start line", () => {
    const [marker] = pineMarkers(
      [{ line: 3, column: 2, endLine: 1, endColumn: 4, severity: "error", message: "x" }],
      "one\ntwo\nthree",
    );
    expect(marker).toMatchObject({
      startLineNumber: 3,
      startColumn: 2,
      endLineNumber: 3,
      endColumn: 4,
    });
  });

  it("clamps positions below one", () => {
    const [marker] = pineMarkers([{ line: 0, column: 0, severity: "error", message: "x" }]);
    expect(marker).toMatchObject({
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: 1,
      endColumn: 2,
    });
  });

  it("counts CRLF lines and accepts a line array", () => {
    const [fromText] = pineMarkers([{ line: 9, severity: "error", message: "x" }], "a\r\nb\r\nc");
    const [fromLines] = pineMarkers([{ line: 9, severity: "error", message: "x" }], ["a", "b"]);
    expect(fromText).toMatchObject({ startLineNumber: 3, endLineNumber: 3 });
    expect(fromLines).toMatchObject({ startLineNumber: 2, endLineNumber: 2 });
  });
});
