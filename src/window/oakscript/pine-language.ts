/*
 * Pine Script v6 for Monaco: a Monarch tokenizer, the editor configuration,
 * and the conversion of compiler diagnostics to markers.
 *
 * Monaco is imported as a type only, so this module can be unit-tested (and
 * imported by the panel) without pulling the editor runtime in. The queen
 * calls registerPineLanguage with the already-loaded monaco namespace.
 *
 * Pine has no block comments: `//` runs to the end of the line, and a line
 * starting with `//@` is an annotation (`//@version=6`).
 */
import type { editor, languages, MarkerSeverity } from "monaco-editor";

export const PINE_LANGUAGE_ID = "pine";

/** Reserved words of Pine v6. */
export const PINE_KEYWORDS = [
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
] as const;

/** Built-in functions that are not called through a namespace. */
export const PINE_BUILTIN_FUNCTIONS = [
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
] as const;

/** Built-in namespaces; their members are `ta.sma`, `math.max` and so on. */
export const PINE_BUILTIN_NAMESPACES = [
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
] as const;

export const PINE_OPERATORS = [
  "=",
  ":=",
  "==",
  "!=",
  "<",
  "<=",
  ">",
  ">=",
  "+",
  "-",
  "*",
  "/",
  "%",
  "?",
  ":",
  "=>",
  "&",
  "|",
  "^",
] as const;

const PINE_WORD_PATTERN = /[A-Za-z_][A-Za-z0-9_]*/;

/** `ta.sma`, `request.security` and the like: namespace plus member. Built
 *  from the namespace list so the export stays the only source of truth. */
const PINE_NAMESPACE_MEMBER = new RegExp(
  `(?:${PINE_BUILTIN_NAMESPACES.join("|")})\\.[A-Za-z_][A-Za-z0-9_]*`,
);

export const PINE_LANGUAGE_DEFINITION: languages.IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".pine",
  ignoreCase: false,
  wordPattern: PINE_WORD_PATTERN,
  keywords: [...PINE_KEYWORDS],
  builtins: [...PINE_BUILTIN_FUNCTIONS],
  brackets: [
    { open: "(", close: ")", token: "delimiter.parenthesis" },
    { open: "[", close: "]", token: "delimiter.square" },
    { open: "{", close: "}", token: "delimiter.curly" },
  ],
  tokenizer: {
    root: [
      // Annotations are whole comment lines; match them before the generic comment rule.
      [/\/\/[ \t]*@[A-Za-z_]\w*[^\n]*/, "comment.annotation"],
      [/\/\/[^\n]*/, "comment"],
      // A complete string, then the unterminated remainder of the line, then the opener that enters @string.
      [/"([^"\\]|\\.)*"/, "string"],
      [/"([^"\\]|\\.)*$/, "string.invalid"],
      [/"/, { token: "string", next: "@string" }],
      // Colour literals and numbers; the leading-dot form must beat the "." delimiter.
      [/#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?/, "number.hex"],
      [/\d+\.\d+(?:[eE][+-]?\d+)?/, "number.float"],
      [/\d+(?:[eE][+-]?\d+)?/, "number"],
      [/\.\d+(?:[eE][+-]?\d+)?/, "number.float"],
      [PINE_NAMESPACE_MEMBER, "type.identifier"],
      [
        PINE_WORD_PATTERN,
        {
          cases: {
            "@keywords": "keyword",
            "@builtins": "type.identifier",
            "@default": "identifier",
          },
        },
      ],
      [/[{}()\[\]]/, "@brackets"],
      [/[+\-*\/%=<>!?:&|^~]+/, "operator"],
      [/[;,.]/, "delimiter"],
    ],
    string: [
      [/[^\\"]+/, "string"],
      [/\\./, "string.escape"],
      [/"/, { token: "string", next: "@pop" }],
    ],
  },
};

export const PINE_LANGUAGE_CONFIGURATION: languages.LanguageConfiguration = {
  comments: { lineComment: "//" },
  brackets: [
    ["(", ")"],
    ["[", "]"],
    ["{", "}"],
  ],
  autoClosingPairs: [
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: "{", close: "}" },
    { open: '"', close: '"' },
  ],
  surroundingPairs: [
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: "{", close: "}" },
    { open: '"', close: '"' },
  ],
  wordPattern: PINE_WORD_PATTERN,
  indentationRules: {
    increaseIndentPattern: /^\s*(?:if|else|for|while|switch|type|method)\b.*$|^\s*.*=>\s*$/,
    decreaseIndentPattern: /^\s*[)\]}]/,
  },
};

/** The part of the monaco namespace registration needs. */
export type PineMonacoApi = {
  languages: Pick<
    typeof import("monaco-editor").languages,
    "register" | "setMonarchTokensProvider" | "setLanguageConfiguration"
  >;
};

const registeredWith = new WeakSet<object>();

/** Register the language, its tokenizer and its editor configuration once per monaco instance. */
export function registerPineLanguage(monaco: PineMonacoApi): void {
  if (registeredWith.has(monaco)) return;
  registeredWith.add(monaco);
  monaco.languages.register({ id: PINE_LANGUAGE_ID });
  monaco.languages.setMonarchTokensProvider(PINE_LANGUAGE_ID, PINE_LANGUAGE_DEFINITION);
  monaco.languages.setLanguageConfiguration(PINE_LANGUAGE_ID, PINE_LANGUAGE_CONFIGURATION);
}

export type PineDiagnosticSeverity = "error" | "warning" | "info" | "hint";

/** A compiler diagnostic in Monaco's 1-based coordinates. `endColumn` is
 *  exclusive, as Monaco expects; the end defaults to one character after the
 *  start on the same line, or to the first column of a later end line. */
export type PineDiagnostic = {
  /** 1-based line of the first character. */
  line: number;
  /** 1-based column of the first character (default 1). */
  column?: number;
  /** 1-based line of the end (default `line`). */
  endLine?: number;
  /** 1-based exclusive end column. */
  endColumn?: number;
  severity: PineDiagnosticSeverity;
  message: string;
  /** Compiler code shown in the problems view. */
  code?: string | null;
};

/** Monaco's MarkerSeverity values, kept local so no runtime import is needed. */
const MARKER_SEVERITY = {
  hint: 1,
  info: 2,
  warning: 4,
  error: 8,
} as const;

function markerSeverity(severity: PineDiagnosticSeverity): MarkerSeverity {
  return MARKER_SEVERITY[severity] as unknown as MarkerSeverity;
}

function modelLines(modelText: string | readonly string[] | undefined): readonly string[] | undefined {
  if (modelText === undefined) return undefined;
  return typeof modelText === "string" ? modelText.split(/\r\n|\r|\n/) : modelText;
}

function clampLine(line: number, lines: readonly string[] | undefined): number {
  const value = Number.isFinite(line) ? Math.trunc(line) : 1;
  const minimum = Math.max(1, value);
  return lines ? Math.min(minimum, Math.max(1, lines.length)) : minimum;
}

function normalizeColumn(column: number): number {
  return Number.isFinite(column) ? Math.max(1, Math.trunc(column)) : 1;
}

/** Convert compiler diagnostics to Monaco markers. When the model text (or
 *  its lines) is given, lines past the document are pulled back onto it, so a
 *  stale diagnostic cannot point outside the editor. */
export function pineMarkers(
  diagnostics: readonly PineDiagnostic[],
  modelText?: string | readonly string[],
): editor.IMarkerData[] {
  const lines = modelLines(modelText);
  return diagnostics.map((diagnostic) => {
    const startLine = clampLine(diagnostic.line, lines);
    const startColumn = normalizeColumn(diagnostic.column ?? 1);
    let endLine = clampLine(diagnostic.endLine ?? diagnostic.line, lines);
    if (endLine < startLine) endLine = startLine;
    const defaultEndColumn = endLine === startLine ? startColumn + 1 : 1;
    const endColumn = normalizeColumn(diagnostic.endColumn ?? defaultEndColumn);
    const marker: editor.IMarkerData = {
      severity: markerSeverity(diagnostic.severity),
      message: diagnostic.message,
      startLineNumber: startLine,
      startColumn,
      endLineNumber: endLine,
      endColumn,
    };
    if (diagnostic.code) marker.code = diagnostic.code;
    return marker;
  });
}
