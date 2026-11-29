/*
 * What Settings > Coding agents teaches an agent: the server instructions (the workflow), the reference material
 * (the Pine v6 guide; the installed libraries' own guides, kept for their APIs and legacy OakScript; the indicator
 * catalogue; the drawing tools) and the prompts.
 */
import { OVERLAY_SPECS } from "lightweight-charts-drawing/core/specs";
import type { AgentPrompt, AgentResource } from "./mcp";

export const AGENT_INSTRUCTIONS = `CandleCraft is a desktop charting app. These tools act on the chart tab the user focused last, through the app's own
commands: every change shows at once, is saved, and the user can undo it.

Start with get_chart (symbol, interval, studies of each pane).

Writing an indicator or a strategy (Pine Script v6, compiled and run by PineWASM in Rust):
1. Read candlecraft://guides/pine/SKILL.md first: Pine v6 syntax, the PineWASM semantics of this build (drawings come
   back as data, bgcolor/barcolor color lanes are mapped to the chart, request.security host lanes, the strategy
   broker) and complete examples. The user's own scripts: list_scripts / read_script.
2. write_script saves and compiles. A new script is Pine ("language": "pine") by default; pass "javascript" only for a
   legacy OakScript file. Fix the diagnostics it returns (1-based line and column) and write again until it compiles.
3. compile_script compiles a saved script again; with source instead of scriptId it checks unsaved Pine text and does
   not save it.
4. add_script_to_chart, then check: get_chart (run error of the study), get_chart_data (the values by bar), screenshot (the look).
   A strategy runs in the Strategy Tester: get_strategy_report.
5. When the user's script is already on the chart, write_script on its id redraws it: don't add it twice.

Legacy OakScript JavaScript: a script stored before Pine support has no language field, runs in the JavaScript worker
and is marked legacy by list_scripts / read_script. To keep editing one, pass "language": "javascript" to write_script;
it stores Pine otherwise. Its API guide is candlecraft://guides/oakscriptjs/SKILL.md, kept for those files only. Use
Pine for every new script.

Rules:
- Don't remove the user's studies, drawings or scripts unless asked; prefer a new script to overwriting one.
- Times are UNIX seconds (bar open). Symbols are EXCHANGE:TICKER ("NASDAQ:AAPL"). Live data may be delayed.
- Library indicators: list_indicators, describe_indicator, then add_indicator with inputs. To explain an indicator, use
  the about of describe_indicator.
- Drawings: the kinds and their point counts are in candlecraft://drawings/tools.
- Screening the US market: list_screener_fields, then run_screen (filters, sort, scope: market, a watchlist or an
  index); the user's screens: list_screens, run_screen with screen, open_screen to show one in the screener panel,
  save_screen to keep one (run_screen first to check what it finds).
- Watchlists: list_watchlists, get_watchlist, create_watchlist (symbols, sections), add_to_watchlist,
  remove_from_watchlist, rename_watchlist, open_watchlist, flag_symbols.
- Alerts: list_alerts (with the log), create_alert (the price or a study plot against a value, a band, a move in N
  bars, another study or a drawing of the focused chart; a study's own conditions, a script's alert() calls, a
  strategy's order fills; a saved screen's results; up to 5 conditions with and: take the study ids from get_chart),
  update_alert (also to switch one on or off).
- Layouts and tabs: list_layouts, open_layout, save_layout, switch_tab.
- Community (read only, written by its members): list_community_posts (a symbol, a search, the home feed),
  read_community_post, open_community_post. Quote what members wrote as theirs; never post for the user.
- Deleting (delete_watchlist, delete_screen, delete_alert, delete_layout, delete_note) cannot be undone: ask the user
  first.
- Trade journal: import_trades (symbol, entry, exit per trade), list_journal_trades (P&L, run-up, drawdown read on the
  bars; wait: true until computed), journal_summary (win rate, net P&L, averages, best and worst, per symbol, side or
  period: quote it rather than adding up trades), show_journal_trade to show one on the chart or replay it from its entry.
  A file of trades (attached to the chat: its file id, or its text as csv): read_trade_file, then import_trades with the
  file and the mapping of the columns the app did not guess.
- Symbol notes (the Details panel): list_notes, read_note, add_note (the charts shown, picture: true for a picture),
  delete_note.
- Your own bars: import_series (CSV text) makes the symbol LOCAL:<name> (set_symbol to chart it; no live data),
  list_series, delete_series.
- Companies: get_fundamentals (statements, latest and next earnings), get_revenue_breakdown (revenue by segment,
  product line, country, customer), list_filings, then read_filing (contents, then a section). Take figures from
  get_fundamentals and get_revenue_breakdown, not from a filing's text; nextEarnings is an estimate: say so. Filing ids
  come from list_filings, never invented. Report what a filing says as written; never turn it into advice.

Writing a GitHub issue for the user (a bug or a feature request for CandleCraft):
- One problem per issue. Two bugs, or a bug and a request, are two issues.
- A bug: first put the chart in the state that shows it, then call get_diagnostics and paste its block whole, and
  attach a screenshot. Steps name the exact symbol, interval, chart type, study and setting values, from opening the
  chart. Say how often it happens and what the reference app does, if the user knows.
- Write only what the user saw or a tool returned. A guess at the cause is labelled as a guess, in one line; no lists
  of things for the developers to investigate.
- A feature request: what the user is trying to do, how it should work step by step and where in the app, and how
  another charting app does it if the user knows one.`;

// The libraries' agent guides (skills/ in each package), bundled as text; empty until a library ships one.
const oakGuides = import.meta.glob("../../node_modules/oakscriptjs/skills/**/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const indicatorGuides = import.meta.glob("../../node_modules/lightweight-charts-indicators/skills/**/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const drawingGuides = import.meta.glob("../../../lightweight-charts-drawing/skills/**/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const LIBRARY_GUIDES: { lib: string; about: string; files: Record<string, string> }[] = [
  { lib: "oakscriptjs", about: "Legacy OakScript (JavaScript) indicators and strategies", files: oakGuides },
  { lib: "lightweight-charts-indicators", about: "The built-in indicators: finding, calling and adding them", files: indicatorGuides },
  { lib: "lightweight-charts-drawing", about: "Drawings: the model, the tools, their points and styles", files: drawingGuides },
];

/** `.../skills/<skill>/<rest>` → `<rest>` (one skill per library). */
const skillPath = (file: string) => file.slice(file.indexOf("/skills/") + "/skills/".length).replace(/^[^/]+\//, "");

/** Pine Script v6 as this build runs it. Pine source is data, not interface text. */
const PINE_GUIDE = [
  "# Pine Script v6 in CandleCraft",
  "",
  "CandleCraft compiles and runs Pine Script v6 with PineWASM, a Rust/WASM compiler and VM behind the app's commands.",
  "The editor, charts, screener, alerts and Strategy Tester all read the same compile and run lanes. New scripts are",
  "Pine by default; `write_script` stores `language: \"pine\"` unless `language: \"javascript\"` is passed.",
  "",
  "## The first lines",
  "",
  "Every script starts with the version annotation and exactly one declaration:",
  "",
  "```pine",
  "//@version=6",
  "indicator(\"My Script\", overlay = true)",
  "```",
  "",
  "or `strategy(\"My Strategy\", ...)`. Pine is whitespace-sensitive: indent a block by four spaces, never with tabs.",
  "Comments start with `//`; Pine has no block comments. A line beginning with `//@` is an annotation, not a comment.",
  "",
  "## Inputs and outputs",
  "",
  "`input.int`, `input.float`, `input.bool`, `input.string`, `input.color`, `input.source`, `input.time` and `input.enum`",
  "declare Settings inputs. The compiled surface gives each input an id, kind, title and default.",
  "",
  "`plot`, `plotshape`, `plotchar`, `plotarrow`, `plotcandle`, `plotbar`, `hline` and `fill` are drawn by the chart.",
  "`ta.*`, `math.*`, `str.*`, `array.*`, `matrix.*` and `map.*` are Pine's own namespaces. `alert()` and",
  "`alertcondition()` feed the app's alerts.",
  "",
  "## How PineWASM behaves in this build",
  "",
  "- Compile diagnostics are data with 1-based `line` and `column` (and an optional end position). A successful compile",
  "  returns the declarative surface: title, overlay, inputs, plots, visuals, fills and whether it is a strategy.",
  "- Drawings made with `label.new`, `line.new`, `box.new`, `table.new`, `polyline.new` and line fills are computed by the",
  "  VM and returned to the app as data; the chart renders them. A script cannot query or change the app's drawing tools,",
  "  and drawing ids are local to the script run.",
  "- `bgcolor()` and `barcolor()` compile, and their per-bar color lanes are mapped to the chart background and candles.",
  "  The VM itself does not paint; the app does. When a lane is missing, use `plot`/`plotshape`/`fill` or a drawing.",
  "- `request.security(...)` and `request.security_lower_tf(...)` are host lanes: the app must supply the other symbol",
  "  or timeframe bars to the VM. Cross-symbol data is partial in this build; only lanes the app serves are available.",
  "- `strategy()` runs on PineWASM's broker. The broker fills orders, tracks equity and trades, and the app maps the",
  "  outcome to the Strategy Tester report. Market orders fill on the next bar's open unless",
  "  `process_orders_on_close = true`; commission, slippage, pyramiding, margin and the other `strategy()` arguments",
  "  are the broker's settings.",
  "- Some features force a full recalculation on a live update rather than a delta: drawings, `request.security`,",
  "  strategies, `varip` and `timenow`. The run reports why.",
  "- Pine reads bar times in milliseconds. The app's bars and chart times are UNIX seconds; the host converts them at",
  "  the boundary, so `time`, `time_close` and timestamps follow Pine's units inside the script.",
  "",
  "## Not available in this build",
  "",
  "- Pine libraries and `import` from other scripts: not served by this build.",
  "- TradingView-only data requests (`request.seed`, `request.financial`, `request.currency_rate`, `request.dividends`,",
  "  `request.splits`, `request.earnings`) and anything else that is not bars the app already serves.",
  "- TradingView's UI indicators, drawing objects and alert dialogs; the app's own tools and panels take their place.",
  "- `bgcolor`/`barcolor` as painted chart colors (see above).",
  "",
  "## Example: an indicator",
  "",
  "```pine",
  "//@version=6",
  "indicator(\"EMA cross\", overlay = true)",
  "",
  "fastLength = input.int(12, \"Fast length\", minval = 1)",
  "slowLength = input.int(26, \"Slow length\", minval = 1)",
  "",
  "fast = ta.ema(close, fastLength)",
  "slow = ta.ema(close, slowLength)",
  "",
  "plot(fast, \"Fast EMA\", color = color.new(color.blue, 0))",
  "plot(slow, \"Slow EMA\", color = color.new(color.orange, 0))",
  "",
  "plotshape(ta.crossover(fast, slow), \"Cross up\", shape.triangleup, location.belowbar, color.green, size = size.small)",
  "plotshape(ta.crossunder(fast, slow), \"Cross down\", shape.triangledown, location.abovebar, color.red, size = size.small)",
  "```",
  "",
  "## Example: a strategy",
  "",
  "```pine",
  "//@version=6",
  "strategy(\"SMA cross\", overlay = true, initial_capital = 100000,",
  "     default_qty_type = strategy.percent_of_equity, default_qty_value = 10)",
  "",
  "fast = ta.sma(close, 10)",
  "slow = ta.sma(close, 30)",
  "",
  "if ta.crossover(fast, slow)",
  "    strategy.entry(\"Long\", strategy.long)",
  "",
  "if ta.crossunder(fast, slow)",
  "    strategy.close(\"Long\")",
  "```",
  "",
  "## Example: another symbol or timeframe",
  "",
  "```pine",
  "//@version=6",
  "indicator(\"Daily close\", overlay = false)",
  "",
  "daily = request.security(syminfo.tickerid, \"D\", close, barmerge.gaps_off, barmerge.lookahead_off)",
  "plot(daily, \"Daily close\")",
  "```",
  "",
  "## Legacy OakScript JavaScript",
  "",
  "Scripts stored before Pine support have no `language` field. `list_scripts` and `read_script` return",
  "`language: \"javascript\"` and `legacy: true` for them. They keep running as OakScript JavaScript in the JavaScript",
  "worker, and the same script tools work on them; pass `language: \"javascript\"` to `write_script` to keep editing one,",
  "and it stores Pine otherwise. Their API guide is `candlecraft://guides/oakscriptjs/SKILL.md`. Write new scripts in Pine.",
].join("\n");

/** The Pine guide, served before the installed libraries' guides: Pine is the language of new scripts. */
export function pineGuideResources(): AgentResource[] {
  return [
    {
      uri: "candlecraft://guides/pine/SKILL.md",
      name: "pine/SKILL.md",
      description: "Pine Script v6 as PineWASM runs it here: syntax, semantics, limits and examples (start here)",
      mimeType: "text/markdown",
      read: () => PINE_GUIDE,
    },
  ];
}

export function libraryGuideResources(): AgentResource[] {
  const libraries = LIBRARY_GUIDES.flatMap(({ lib, about, files }) =>
    Object.entries(files)
      // SKILL.md first: the entry point.
      .sort(([a], [b]) => Number(skillPath(b) === "SKILL.md") - Number(skillPath(a) === "SKILL.md") || a.localeCompare(b))
      .map(([file, text]) => ({
        uri: `candlecraft://guides/${lib}/${skillPath(file)}`,
        name: `${lib}/${skillPath(file)}`,
        description: skillPath(file) === "SKILL.md" ? `${about} (start here)` : `${about}: ${skillPath(file)}`,
        mimeType: "text/markdown",
        read: () => text,
      })),
  );
  return [...pineGuideResources(), ...libraries];
}

export function drawingToolsResource(): AgentResource {
  return {
    uri: "candlecraft://drawings/tools",
    name: "drawings/tools",
    description: "Every drawing kind for add_drawing and the number of points it takes",
    mimeType: "application/json",
    read: () =>
      JSON.stringify(
        Object.values(OVERLAY_SPECS).map((s) => ({ kind: s.kind, points: s.pointCount })),
        null,
        0,
      ),
  };
}

export const AGENT_PROMPTS: AgentPrompt[] = [
  {
    name: "new_indicator",
    description: "Write a new Pine Script v6 indicator and put it on the chart",
    arguments: [{ name: "idea", description: "What the indicator shows", required: true }],
    text: (a) =>
      `Write a new Pine Script v6 indicator for CandleCraft: ${a.idea}\n\nFollow the server instructions: read candlecraft://guides/pine/SKILL.md, write_script until it compiles, add_script_to_chart, then check get_chart_data and a screenshot. Report what it plots and its inputs.`,
  },
  {
    name: "new_strategy",
    description: "Write a new Pine Script v6 strategy and read its Strategy Tester report",
    arguments: [{ name: "idea", description: "The entry and exit rules", required: true }],
    text: (a) =>
      `Write a new Pine Script v6 strategy for CandleCraft: ${a.idea}\n\nFollow the server instructions: read candlecraft://guides/pine/SKILL.md, write_script until it compiles, add_script_to_chart, then get_strategy_report. Summarise net profit, drawdown, profit factor and the number of trades, and say what you would test next.`,
  },
  {
    name: "fix_script",
    description: "Find and fix the error of a script on the chart",
    arguments: [{ name: "scriptId", description: "The script (default: the one on the chart with an error)" }],
    text: (a) =>
      `Fix ${a.scriptId ? `the script ${a.scriptId}` : "the script on the focused chart that has an error"} in CandleCraft.\n\nCall get_chart to see the error, read_script, fix it with write_script (it compiles), then check get_chart again and take a screenshot.`,
  },
];
