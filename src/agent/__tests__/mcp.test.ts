import { beforeEach, describe, expect, it, vi } from "vitest";

// The agent's script tools run against the real stores and engines in the app; these tests keep one script store in
// memory and answer for the PineWASM and legacy OakScript hosts.
const state = vi.hoisted(() => ({
  scripts: new Map<
    string,
    { id: string; name: string; source: string; language?: "pine" | "javascript"; createdAt: number; updatedAt: number; meta?: unknown }
  >(),
  compile: vi.fn(),
  oakCompile: vi.fn(),
  notifyScriptCompiled: vi.fn(),
  notifyUserStrategyCompiled: vi.fn(),
  emitAppEvent: vi.fn(),
}));

vi.mock("../../data/app-events", () => ({ emitAppEvent: state.emitAppEvent }));
vi.mock("../../data/diagnostics", () => ({ diagnosticsText: () => "" }));
vi.mock("../../data/chart-state-registry", () => ({ chartBars: () => null, chartComparesFor: () => [] }));
vi.mock("../../data/datafeed", () => ({
  isChartableResolution: () => true,
  supportedResolutions: () => [],
  toFullSymbol: (symbol: string) => Promise.resolve(symbol),
}));
vi.mock("../../data/oakscript-store", () => ({
  listScripts: () => [...state.scripts.values()].map(({ id, name }) => ({ id, name })),
  loadScript: (id: string) => state.scripts.get(id) ?? null,
  createScript: (name: string | undefined, source: string, language: "pine" | "javascript") => {
    const script = {
      id: `s${state.scripts.size + 1}`,
      name: name ?? "Untitled script",
      source,
      language,
      createdAt: 0,
      updatedAt: 0,
    };
    state.scripts.set(script.id, script);
    return script;
  },
  saveSource: (id: string, source: string) => {
    const script = state.scripts.get(id);
    if (script) script.source = source;
  },
  renameScript: (id: string, name: string) => {
    const script = state.scripts.get(id);
    if (script) script.name = name;
  },
  saveScript: (script: { id: string }) => void state.scripts.set(script.id, script as never),
  saveCompiledMeta: vi.fn(),
  scriptLanguage: (script: { language?: "pine" | "javascript" }) => (script.language === "pine" ? "pine" : "javascript"),
  isLegacyScript: (script: { language?: "pine" | "javascript" }) => script.language == null,
}));
vi.mock("../../data/plugin-scripts", () => ({
  isPluginScriptId: () => false,
  isPluginStrategy: () => false,
  pluginScriptList: () => [],
}));
vi.mock("../../data/strategy-tester-store", () => ({ strategyTester: { run: () => null, activeChartId: () => "" } }));
vi.mock("../../window/chart/chart-export", () => ({ exportableCharts: () => [] }));
vi.mock("../../window/chart/layout-snapshot", () => ({ layoutSnapshot: vi.fn(), snapshotTheme: vi.fn() }));
vi.mock("../../window/chart/indicators/registry", () => ({
  CANDLESTICK_ROWS: [],
  COMMUNITY_ROWS: [],
  PROFILE_ROWS: [],
  STANDARD_ROWS: [],
  getIndicatorEntry: () => undefined,
  indicatorName: () => undefined,
  loadIndicatorLibrary: () => Promise.resolve(),
}));
vi.mock("../../window/chart/indicators/strategy-entries", () => ({
  builtinStrategyRows: () => [],
  isStrategyId: () => false,
  notifyUserStrategyCompiled: state.notifyUserStrategyCompiled,
  strategyKeyOf: () => "",
  strategyRows: () => [],
  userStrategyId: (id: string) => `strategy:${id}`,
}));
vi.mock("../../window/chart/indicators/study-id", () => ({ typeIdOf: (id: string) => id }));
vi.mock("../../window/chart/indicators/user-scripts", () => ({
  LEGACY_JAVASCRIPT_READ_ONLY: "legacy_javascript_read_only",
  notifyScriptCompiled: state.notifyScriptCompiled,
  scriptIdOfStudy: () => null,
  userIndicatorId: (id: string) => `user:${id}`,
  userScriptErrors: () => [],
}));
vi.mock("../../window/oakscript/engine", () => ({
  OakEngineError: class OakEngineError extends Error {
    detail: { message: string; line?: number; col?: number };
    constructor(detail: { message: string; line?: number; col?: number }) {
      super(detail.message);
      this.detail = detail;
    }
  },
  getOakEngine: () => ({ compile: state.oakCompile }),
}));
vi.mock("../../window/pine/engine", () => ({ pineEngineHost: { compile: state.compile } }));
vi.mock("../screener-tools", () => ({ createScreenerTools: () => [] }));
vi.mock("../journal-tools", () => ({ createJournalTools: () => [] }));
vi.mock("../series-tools", () => ({ createSeriesTools: () => [] }));
vi.mock("../watchlist-tools", () => ({ createWatchlistTools: () => [] }));
vi.mock("../alert-tools", () => ({ createAlertTools: () => [] }));
vi.mock("../community-tools", () => ({ createCommunityTools: () => [] }));
vi.mock("../filings-tools", () => ({ createFilingsTools: () => [] }));
vi.mock("../notes-tools", () => ({ createNotesTools: () => [] }));
vi.mock("../dev-tools", () => ({ DEV_TOOLS: false, createDevTools: () => [] }));
vi.mock("../layout-tools", () => ({ createLayoutTools: () => [] }));

import { AgentError, PROTOCOL_VERSIONS, handleMessage, type AgentServerDef } from "../mcp";
import { AGENT_INSTRUCTIONS, AGENT_PROMPTS, drawingToolsResource, libraryGuideResources } from "../guide";
import { pineScriptDiagnostics } from "../syntax";
import { createAgentTools } from "../tools";

const server: AgentServerDef = {
  name: "candlecraft",
  version: () => "1.2.3",
  instructions: "Use get_chart first.",
  tools: [
    {
      name: "echo",
      title: "Echo",
      description: "Gives its arguments back",
      inputSchema: { type: "object", properties: {} },
      run: async (args) => ({ got: args }),
    },
    {
      name: "fails",
      title: "Fails",
      description: "Always fails",
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        throw new AgentError("Nothing on the chart.");
      },
    },
  ],
  resources: () => [{ uri: "candlecraft://x", name: "x", description: "X", mimeType: "text/plain", read: () => "hello" }],
  prompts: AGENT_PROMPTS,
};

const call = async (method: string, params?: unknown, id: number | undefined = 1) =>
  JSON.parse(await handleMessage(server, JSON.stringify({ jsonrpc: "2.0", id, method, params })));

describe("agent MCP handler", () => {
  it("initializes with the asked protocol version when known, else the newest", async () => {
    const r = await call("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    expect(r.result.protocolVersion).toBe("2025-03-26");
    expect(r.result.serverInfo).toMatchObject({ name: "candlecraft", version: "1.2.3" });
    expect(r.result.capabilities).toHaveProperty("tools");
    expect(r.result.instructions).toBe("Use get_chart first.");
    const newest = await call("initialize", { protocolVersion: "1999-01-01" });
    expect(newest.result.protocolVersion).toBe(PROTOCOL_VERSIONS[0]);
  });

  it("does not answer notifications", async () => {
    expect(await handleMessage(server, JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }))).toBe("");
  });

  it("lists and calls tools; a tool failure is a result the agent reads", async () => {
    const list = await call("tools/list");
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(["echo", "fails"]);
    expect(list.result.tools[0]).not.toHaveProperty("run");
    const ok = await call("tools/call", { name: "echo", arguments: { a: 1 } });
    expect(JSON.parse(ok.result.content[0].text)).toEqual({ got: { a: 1 } });
    const bad = await call("tools/call", { name: "fails", arguments: {} });
    expect(bad.result.isError).toBe(true);
    expect(bad.result.content[0].text).toBe("Nothing on the chart.");
    const unknown = await call("tools/call", { name: "nope" });
    expect(unknown.error.code).toBe(-32602);
  });

  it("reads resources and prompts", async () => {
    const read = await call("resources/read", { uri: "candlecraft://x" });
    expect(read.result.contents[0]).toEqual({ uri: "candlecraft://x", mimeType: "text/plain", text: "hello" });
    const missing = await call("resources/read", { uri: "candlecraft://none" });
    expect(missing.error.code).toBe(-32002);
    const prompt = await call("prompts/get", { name: "new_indicator", arguments: { idea: "RSI of volume" } });
    expect(prompt.result.messages[0].content.text).toContain("RSI of volume");
    const noArg = await call("prompts/get", { name: "new_indicator", arguments: {} });
    expect(noArg.error.code).toBe(-32602);
  });

  it("answers errors for bad input", async () => {
    expect(JSON.parse(await handleMessage(server, "{")).error.code).toBe(-32700);
    expect((await call("no/such")).error.code).toBe(-32601);
  });
});

describe("agent guide resources", () => {
  it("lists every drawing kind with its point count", () => {
    const tools = JSON.parse(drawingToolsResource().read() as string) as { kind: string; points: number }[];
    expect(tools.find((t) => t.kind === "trend-line")?.points).toBe(2);
    expect(tools.length).toBeGreaterThan(50);
  });

  it("gives the libraries' guides with SKILL.md first", () => {
    const guides = libraryGuideResources();
    for (const lib of ["oakscriptjs", "lightweight-charts-indicators", "lightweight-charts-drawing"]) {
      const mine = guides.filter((g) => g.uri.startsWith(`candlecraft://guides/${lib}/`));
      // A library without a guide yet (older version installed) gives none.
      if (mine.length) expect(mine[0].uri.endsWith("/SKILL.md")).toBe(true);
      for (const g of mine) expect(String(g.read()).length).toBeGreaterThan(0);
    }
  });

  it("serves the Pine v6 guide first and explains PineWASM semantics", () => {
    const guides = libraryGuideResources();
    expect(guides[0].uri).toBe("candlecraft://guides/pine/SKILL.md");
    const text = String(guides[0].read());
    for (const phrase of ["//@version=6", "PineWASM", "request.security", "strategy.entry", "bgcolor", "barcolor", "drawings", "Legacy OakScript"]) {
      expect(text).toContain(phrase);
    }
    expect(AGENT_INSTRUCTIONS).toContain("Pine Script v6");
    expect(AGENT_INSTRUCTIONS).toContain("Legacy OakScript JavaScript");
    expect(AGENT_PROMPTS.find((p) => p.name === "new_indicator")?.description).toContain("Pine Script v6");
  });

  it("maps Pine compile diagnostics to 1-based line and column", () => {
    const typed = pineScriptDiagnostics(
      [{ severity: "error", code: "PINE001", message: "Expected ')'", line: 3, column: 9 }],
      '//@version=6\nindicator("x")\nplot(close',
    );
    expect(typed[0]).toMatchObject({ severity: "error", message: "Expected ')'", line: 3, column: 9, code: "PINE001" });

    // The raw wire shape positions a diagnostic with UTF-8 byte spans when the compiler gives no line.
    const source = "//@version=6\nplot(close)\n";
    const start = source.indexOf("close");
    const end = start + "close".length;
    const [raw] = pineScriptDiagnostics(
      [{ severity: "error", message: "Unknown identifier", labels: [{ span: { source: 0, start, end }, message: "close here" }] }],
      source,
    );
    expect(raw).toMatchObject({ line: 2, column: 6, endLine: 2, endColumn: 11 });
    expect(raw.message).toContain("Unknown identifier");
    expect(raw.message).toContain("close here");
  });
});

describe("agent script tools", () => {
  const host = {
    tabs: {
      activeTab: () => ({ id: "tab1", layout: "1", activePane: 0, panes: [] }),
      activePaneState: () => ({ symbol: "NASDAQ:AAPL", interval: "60", session: "RTH", indicators: [] }),
      tabs: () => [],
      activateTab: () => undefined,
    },
    edits: { addIndicator: () => undefined, removeIndicatorFromPane: () => undefined, patchStudyInputs: () => undefined },
    drawings: {
      drawingKeyFor: () => "tab1",
      drawingsFor: () => [],
      addDrawingToSymbol: () => "d1",
      updateDrawingForSymbol: () => undefined,
      removeDrawingForSymbol: () => undefined,
    },
    setSymbol: () => undefined,
    setInterval: () => undefined,
    layouts: {},
  };
  const tools = createAgentTools(host as never);
  const run = (name: string, args: Record<string, unknown> = {}) => tools.find((t) => t.name === name)!.run(args) as Promise<Record<string, unknown>>;

  const meta = { title: "My Script", overlay: false, inputConfig: [], plotConfig: [], strategy: false };

  beforeEach(() => {
    state.scripts.clear();
    vi.clearAllMocks();
  });

  it("writes a new script as Pine v6 by default and compiles it through PineWASM", async () => {
    state.compile.mockResolvedValue({ success: true, meta, diagnostics: [] });
    const result = await run("write_script", { name: "My Script", source: '//@version=6\nindicator("My Script")\nplot(close)' });
    expect(result).toMatchObject({ name: "My Script", language: "pine", compiled: true, success: true, title: "My Script", diagnostics: [] });
    expect(state.scripts.get(result.scriptId as string)?.language).toBe("pine");
    expect(state.compile).toHaveBeenCalledWith(result.scriptId, expect.stringContaining("//@version=6"));
    expect(state.notifyScriptCompiled).toHaveBeenCalledWith(result.scriptId, meta);
    expect(state.emitAppEvent).toHaveBeenCalledWith("oakscript-source-changed", expect.objectContaining({ scriptId: result.scriptId }));
  });

  it("returns Pine diagnostics with line and column from a failed compile", async () => {
    state.compile.mockResolvedValue({
      success: false,
      diagnostics: [{ severity: "error", code: "PINE001", message: "Expected ')'", line: 3, column: 9 }],
    });
    const result = await run("compile_script", { source: '//@version=6\nindicator("x"\nplot(close)' });
    expect(result).toMatchObject({ language: "pine", compiled: false, success: false });
    expect((result.diagnostics as unknown[])[0]).toMatchObject({ severity: "error", message: "Expected ')'", line: 3, column: 9, code: "PINE001" });
    expect(result.error).toMatchObject({ message: "Expected ')'", line: 3, column: 9 });
    expect(state.scripts.size).toBe(0);
  });

  it("saves language javascript but reports it read-only instead of compiling it", async () => {
    const result = await run("write_script", { source: 'indicator("Old")', language: "javascript" });
    expect(result).toMatchObject({ language: "javascript", compiled: false, success: false });
    expect((result.diagnostics as { message: string; code: string | null }[])[0]).toMatchObject({
      severity: "error",
      message: "legacy_javascript_read_only",
      code: "legacy_javascript_read_only",
    });
    expect(result.error).toMatchObject({ message: "legacy_javascript_read_only" });
    expect(state.scripts.get(result.scriptId as string)?.language).toBe("javascript");
    expect(state.oakCompile).not.toHaveBeenCalled();
    expect(state.compile).not.toHaveBeenCalled();
  });

  it("defaults write_script to Pine, including on a legacy id, unless javascript is passed", async () => {
    state.scripts.set("legacy2", { id: "legacy2", name: "Old", source: 'indicator("Old")', createdAt: 0, updatedAt: 0 });
    state.compile.mockResolvedValue({ success: true, meta, diagnostics: [] });
    const pine = await run("write_script", { scriptId: "legacy2", source: '//@version=6\nindicator("New")' });
    expect(pine).toMatchObject({ language: "pine", compiled: true });
    expect(state.scripts.get("legacy2")?.language).toBe("pine");

    const js = await run("write_script", { scriptId: "legacy2", source: 'indicator("Old")', language: "javascript" });
    expect(js).toMatchObject({ language: "javascript", compiled: false, success: false });
    expect(js.error).toMatchObject({ message: "legacy_javascript_read_only" });
    expect(state.scripts.get("legacy2")?.language).toBe("javascript");
    expect(state.oakCompile).not.toHaveBeenCalled();
  });

  it("marks scripts stored before Pine support as legacy and reports them read-only, without an engine", async () => {
    state.scripts.set("old", { id: "old", name: "Old", source: 'indicator("Old")', createdAt: 0, updatedAt: 0 });
    const listed = (await run("list_scripts")) as unknown as { id: string; language: string; legacy?: true }[];
    expect(listed.find((s) => s.id === "old")).toMatchObject({ language: "javascript", legacy: true });
    const read = await run("read_script", { scriptId: "old" });
    expect(read).toMatchObject({ language: "javascript", legacy: true });
    const compiled = await run("compile_script", { scriptId: "old" });
    expect(compiled).toMatchObject({ language: "javascript", compiled: false, success: false });
    expect(compiled.error).toMatchObject({ message: "legacy_javascript_read_only" });
    expect(state.oakCompile).not.toHaveBeenCalled();
    expect(state.compile).not.toHaveBeenCalled();
  });

  it("refuses an unknown language", async () => {
    await expect(run("write_script", { source: 'indicator("x")', language: "oak" })).rejects.toThrow(/pine/);
    expect(state.scripts.size).toBe(0);
  });

  it("offers the language parameter on write_script, Pine by default", () => {
    const write = tools.find((t) => t.name === "write_script")!;
    const properties = write.inputSchema.properties as Record<string, { enum?: string[]; default?: string }>;
    expect(properties.language.enum).toEqual(["pine", "javascript"]);
    expect(properties.language.default).toBe("pine");
  });
});
