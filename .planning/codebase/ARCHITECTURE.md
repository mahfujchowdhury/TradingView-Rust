---
last_mapped_commit: c632299d19a5849bb2b13cef86e725b8157b8c9d
last_mapped_at: 2026-11-29
---
<!-- refreshed: 2026-11-29 -->
# Architecture

**Analysis Date:** 2026-11-29

## System Overview

CandleCraft is a Tauri 2 desktop app (plus a browser build served by a Rust/Axum server) with a SolidJS
frontend. Everything that runs user code runs it **off the UI thread**: browsers get Web Workers, the app gets
Rust commands. Chart drawing stays in JavaScript (`lightweight-charts` over FerroChart), computation is meant to
move behind the Rust command seam.

```text
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ SolidJS shell — `src/App.tsx`, `src/window/shell/*`                                  │
│  tabs · panes · layouts · undo · kv persistence · app events (`src/data/app-events.ts`)│
├───────────────────────────────┬───────────────────────────┬──────────────────────────┤
│ Chart pipeline                │ Editor / tester panels    │ Data & agent             │
│ `src/window/chart/*`          │ `src/window/oakscript/*`  │ `src/data/*`             │
│  ChartView → IndicatorController → IndicatorLayer        │ `src/window/strategy-tester/*` │
│                              → IndicatorRenderer (JS)    │ `src/agent/*`            │
├───────────────────────────────┴───────────────────────────┴──────────────────────────┤
│ Registry + adapters (`src/window/chart/indicators/*`)                                │
│  registry.ts · user-scripts.ts · strategy-entries.ts · study-calc.ts                 │
│  stale-while-revalidate caches over async engines                                    │
├───────────────────────────────┬───────────────────────────┬──────────────────────────┤
│ OakScript engine host         │ Backtest client           │ Study worker pool         │
│ `oakscript/engine.ts`         │ `backtester/client.ts`    │ `indicators/study-worker-host.ts` │
│  one shared worker, watchdog  │  one worker, 20 s budget  │  2–4 workers, 120 s budget │
├───────────────────────────────┴───────────────────────────┴──────────────────────────┤
│ Web Workers (Vite `?worker&url`, started via `src/data/worker-start.ts`)             │
│  `oakscript/oakscript-worker.ts`  ·  `backtester/worker.ts` (strategies + studies)   │
│  JS engines: oakscriptjs, lightweight-charts-indicators, TypeScript strategy ports     │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ Rust: Tauri commands (`src-tauri/src/commands/*`, `specta_builder()` in `lib.rs`)     │
│  candlecraft-core (`src-tauri/crates/core`) — data, screener, alerts engine, history  │
│  candlecraft-server (`src-tauri/crates/server`) — POST /api/invoke/<cmd>, WS events   │
│  (no Pine execution today — this is where PineWASM plugs in)                          │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| App shell | tabs, panes, layouts, undo, dialogs, mounts panels, wires stores | `src/App.tsx` |
| Boot | hydrate kv before any module seeds state, dispatch `view=` windows, load indicator library | `src/index.tsx` |
| Chart view | owns the chart, bars, crosshair, draws studies and strategy marks | `src/window/chart/view/*`, `src/window/chart/ChartView.tsx` |
| Study instances | add/remove/order/merge panes, options, inputs, styles, legend | `src/window/chart/indicators/indicator-controller.ts` |
| Study renderer | turns one registry entry + bars + inputs into series/panes | `src/window/chart/indicators/indicator-layer.ts` |
| Indicator catalogue | id → `IndicatorRegistryEntry`; library manifest, user scripts, strategies, fundamentals | `src/window/chart/indicators/registry.ts` |
| User-script adapter | `user:<scriptId>` entries; compile cache per worker generation; one run per chart+study | `src/window/chart/indicators/user-scripts.ts` |
| Strategy adapter | `strategy:<key>` entries; backtests, report publishing, trade marks | `src/window/chart/indicators/strategy-entries.ts` |
| OakScript engine host | worker lifecycle, request ids, watchdogs, live-run bookkeeping, profiler/computation listeners | `src/window/oakscript/engine.ts` |
| OakScript worker | compiles JS modules (blob + import shims), runs scripts, keeps live runs | `src/window/oakscript/oakscript-worker.ts` |
| Study worker | library studies + strategy backtests in one worker so the library is bundled once | `src/backtester/worker.ts` |
| Study off-thread calc | per-study state, incremental `createRun`, delta replies, bar pooling | `src/window/chart/indicators/study-calc.ts` |
| Backtest host | channel supersede, magnifier series, live-run deltas | `src/backtester/client.ts` |
| OakScript strategy engine | `StrategyEngine` over `Broker`, reports, incremental strategy runs | `src/backtester/oakscript.ts` |
| Broker | fills, orders, OCA, margin, equity, trade statistics | `src/backtester/broker.ts`, `src/backtester/broker/*` |
| Report | `BacktestReport` metrics, drawdown/run-up, Sharpe/Sortino | `src/backtester/report.ts`, `src/backtester/types.ts` |
| Strategy Tester UI | report panel, metrics/trades, equity/margin charts, XLSX | `src/window/strategy-tester/*` |
| Strategy Tester store | per-chart reports + panel layout | `src/data/strategy-tester-store.ts` |
| Screener scan | indicator per symbol over the newest bars | `src/data/script-screener.ts`, `src/data/script-screen.ts` |
| Alert studies | compute studies/strategies off-chart for alert rules | `src/data/alert-studies.ts`, `src/data/alert-strategies.ts` |
| Agent/MCP | tools, guides, JSON-RPC handling in the window | `src/agent/*` |
| Rust MCP relay | HTTP endpoint, token, hands JSON-RPC to the focused window | `src-tauri/src/agent.rs` |
| Rust command seam | command list, bindings export, web server routing | `src-tauri/src/lib.rs`, `src-tauri/crates/core/src/commands.rs`, `src-tauri/crates/server/src/invoke.rs` |

## Pattern Overview

**Overall:** *registry-driven study pipeline* + *stale-while-revalidate adapters over async engines* + *Rust command
seam shared by desktop and web*.

**Key Characteristics:**
- One registry contract (`IndicatorRegistryEntry`) makes a shipped indicator, a user script, a strategy port and a
  Fundamentals metric indistinguishable to the chart. `getIndicatorEntry()` in
  `src/window/chart/indicators/registry.ts` routes by id prefix.
- Engines are async, consumers are synchronous: `calculate(bars, inputs, ctx)` must return now. Adapters keep the
  previous result, schedule a run, and emit an app event that redraws (`OAKSCRIPT_UPDATED_EVENT`,
  `STRATEGY_UPDATED_EVENT`).
- Every engine is replaceable behind a small host class: `OakEngine`, `BacktestClient`, `calculateInWorker`. This is
  the seam a Rust Pine engine replaces.
- Rust owns data and commands; the web build reaches the same code through `POST /api/invoke/<command>`
  (`src/web/tauri-core.ts` → `src/web/server.ts` → `src-tauri/crates/server/src/invoke.rs`).
- Rendering stays JavaScript. `IndicatorRenderer` from `lightweight-charts-indicators/render` and
  `lightweight-charts` itself are browser libraries; a Rust engine can only feed them data.

## Layers

**Shell / UI:**
- Purpose: window chrome, tabs, panes, dialogs, keyboard, menus, undo.
- Location: `src/App.tsx`, `src/window/shell/*`, `src/window/header/*`, `src/window/bottom-bar/*`,
  `src/window/right-rail/*`.
- Contains: Solid components, layout persistence, `chart-edits.ts`, `undo-history.ts`, `app-tabs.ts`.
- Depends on: `src/data/*` stores, `src/window/chart/*`.
- Used by: `src/index.tsx` (render root), `OakScriptWindow.tsx`, `ScreenerWindow.tsx`, embed widgets.

**Chart pipeline:**
- Purpose: bars → studies → series/primitives → legend/object tree.
- Location: `src/window/chart/**` (211 files), entry `src/window/chart/ChartView.tsx` and
  `src/window/chart/view/window-events.ts`.
- Contains: `IndicatorController` (instances, panes, settings), `IndicatorLayer` (one study), view modules
  (`series.ts`, `strategy-marks.ts`, `study-sync.ts`), profiles (TPO/VBP), drawings.
- Depends on: registry, engine hosts, `src/data/session`, `src/data/datafeed`.
- Used by: shell, screener preview, alerts (charts showing the alert series).

**Registry and adapters:**
- Purpose: turn every study source into an `IndicatorRegistryEntry` and bridge async engines to sync `calculate`.
- Location: `src/window/chart/indicators/{registry,user-scripts,strategy-entries,study-calc,study-worker-host}.ts`.
- Contains: id routing, compile caches, staleness keys, run queues, delta application.
- Depends on: `src/window/oakscript/*`, `src/backtester/*`, `src/data/oakscript-store.ts`.
- Used by: `IndicatorController`, `src/data/script-screener.ts`, `src/data/alert-studies.ts`, `src/agent/tools.ts`.

**Engines (browser workers):**
- Purpose: execute user/library code away from the UI thread.
- Location: `src/window/oakscript/{engine,oakscript-worker,engine-types,live-script,script-transform}.ts`,
  `src/backtester/{client,worker,run,oakscript,broker,live-runs,script-request}.ts`.
- Contains: request protocols, watchdogs, incremental runs, delta encoding.
- Depends on: `oakscriptjs`, `lightweight-charts-indicators`, `src/backtester/*`.
- Used by: adapters above.

**Data and persistence:**
- Purpose: market data, sessions, symbols, alerts, watchlists, layouts, scripts, plugin scripts.
- Location: `src/data/*` (235 files), `src/data/kv.ts` (durable store facade).
- Contains: kv stores (`ot:` keys), datafeed commands, screener API, alert engine, app events.
- Depends on: `src/bindings.ts` (generated), Rust commands/events.
- Used by: every layer.

**Rust core / server / desktop:**
- Purpose: market data, screener table, alert engine, windows, updates, plugins, MCP relay, web serving.
- Location: `src-tauri/src/*`, `src-tauri/crates/core/src/*`, `src-tauri/crates/server/src/*`.
- Contains: Tauri commands, shared command bodies, HTTP/WS server, plugin RPC.
- Depends on: the data provider, tokio, axum.
- Used by: frontend via `commands`/`events`; browsers via `/api/*`.

## Data Flow

### 1. Compile and render an OakScript indicator

1. Editor autosaves source to kv: `OakScriptEditor.flushSave()` → `scripts.saveSource(id, source)`
   (`src/window/oakscript/OakScriptEditor.tsx`, `src/data/oakscript-store.ts`).
2. Panel compiles: `compileScript()` → `getOakEngine().compile(scriptId, source)`
   (`src/window/oakscript/OakScriptPanel.tsx:358`).
3. `OakEngine.request()` posts `{type:"compile"}` to the shared worker with a 10 s watchdog
   (`src/window/oakscript/engine.ts:161`, `COMPILE_TIMEOUT_MS` line 25).
4. Worker rewrites imports to blob-URL shims, wraps script-style sources in `__run()`, imports the module; for a
   script it does a **zero-bar dry run** (`executeScript(run, [], {}, DECLARATION_CHART, {strategyEngine})`) to
   collect declarations (`src/window/oakscript/oakscript-worker.ts:192`).
5. Meta returns as `OakCompiledMeta` (title, overlay, inputConfig, plotConfig, shape/arrow/candle/barColor config,
   outputs, drawingKinds, strategy, alertConditions, hasAlertFunction, usesVisibleRange, defaultInputs).
6. Panel persists meta and notifies charts: `notifyScriptCompiled()` → `saveCompiledMeta` + cached runtime invalidation
   + `OAKSCRIPT_UPDATED_EVENT {scriptId, structural}` (`user-scripts.ts:346`).
7. Chart re-renders: `IndicatorController.renderStudies([ids])` → `IndicatorLayer.render(entry, bars, inputs, ...)`
   (`indicator-controller.ts:541`, `indicator-layer.ts:581`).
8. Layer calculates: for `user:` entries, `entry.calculate()` returns the cached result (or `PENDING_RESULT`) and
   schedules `engine.update(runKey, ...)`. When the run lands, the layer stores it and emits the same event again.
9. Layer draws: `applyStyleOverrides()` (`style-outputs.ts:372`) then
   `renderer.render({overlay, plotConfig, hlineConfig, fillConfig, arrowConfig}, IndicatorResult, bars, options)`
   (`indicator-layer.ts:1020`). `IndicatorRenderer` comes from `lightweight-charts-indicators/render`.

**Editor placements.** The panel lives in three places, all rendering the same `OakScriptPanel`:
- in-place drawer under the chart (`placement="in-place"`, height persisted in `ot:oakscript:panelHeight`);
- a tab of the window (`createEditorPlacements()` in `src/window/oakscript/editor-placements.tsx`, an editor tab of
  `src/window/shell/tabs.ts`);
- a window of its own (`OakScriptWindow.tsx`, `?view=oakscript`), linked to the chart window over Tauri events
  (`LINK_REQUEST`/`LINK_STATE`/`LINK_SHOW` in `detached-editor.ts`). Scripts are shared through kv; compile results
  travel back as a `compiled` link request because the window has its own engine instance.

`OakScriptMenu.tsx`/`OakScriptMoreMenu.tsx` drive New/Open/Copy/rename/delete, built-in sources
(`BuiltinScriptDialog.tsx`, `builtin-sources.ts` → `lightweight-charts-indicators/sources`) and the Open script dialog
(`OpenScriptDialog.tsx`, `open-script-list.ts`). Monaco models are per script id and keep their undo stack
(`OakScriptEditor.tsx`, `monaco-setup.ts`); the worker shims are irrelevant to the editor, which only shows source.

### 2. Library study off the UI thread

1. `IndicatorLayer.calculatesOffThread()` is true for library entries when a `calculated` callback exists and
   workers are available (`indicator-layer.ts:648`).
2. `offThreadResult()` reads the accessors the study called last time (`bars`, `symbolInfo`, `lowerBars`,
   `chartEvents`, `fundamentals`), computes a key from bar checksum + inputs + context + accessor values, and builds a
   `StudyJob` (`indicator-layer.ts:658`, `study-worker-types.ts:77`).
3. `calculateInWorker(job, slot)` sends it to one of 2–4 workers, 120 s timeout (`study-worker-host.ts:61`).
4. `calculateStudy(job)` in `src/window/chart/indicators/study-calc.ts` keeps `StudyState` per `chartId|studyId`,
   applies changed bars (`barsFrom`) and accessor deltas, calls `entry.createRun(inputs, ctx)` or
   `entry.calculate()`, restamps daily bars back to chart times, and replies with a **delta** from the previous result
   (`encodeDelta`, `deltaSnapshot`) or the whole result.
5. The layer applies the delta (`applyDelta`), packs long plot arrays (`packPlots`), and tells the controller
   (`setOnCalculated` → `studyCalculated`) which redraws with a live pause (`LIVE_PAUSE_FACTOR`).

### 3. Strategy backtest (three flavours, one report shape)

- **TypeScript ports** (`src/backtester/strategies/*`, 13): `runBacktest(bars, def, opts)` creates a `Broker`, calls
  `def.setup(bars, inputs, symbol)` per bar, then `backtestReport()` (`src/backtester/run.ts:132`).
- **OakScript script strategies** (`src/backtester/scripts/*`, 27; `src/backtester/builtins/*`, 23 entries in 18
  files): `runOakScriptStrategy(body, bars, opts)` runs `executeScript` with a `BrokerEngine` that implements
  oakscriptjs `StrategyEngine` over `Broker` (`src/backtester/oakscript.ts:117,624`).
- **User scripts declaring `strategy()`**: same `runOakScriptStrategy` path, but executed in the OakScript worker via
  `engine.backtest()` → `runScriptRequest()` (`src/backtester/script-request.ts:20`).

All three produce `BacktestReport` (`src/backtester/types.ts:221`) and reach the UI the same way:
`strategyTester.setRun(chartId, key, {status, report, error, bars})` then `STRATEGY_UPDATED_EVENT`
(`src/window/chart/indicators/strategy-entries.ts:126,153`). The panel reads
`strategyTester.run(activeChartId, strategyKeyOf(id))` (`src/window/strategy-tester/StrategyTesterPanel.tsx:184`).

### 4. Live strategy on a chart

1. `strategy-entries.calculate()` returns the last visuals and queues a run when the staleness key moves.
2. `run()` sets the store to `running`, calls `execute(channel, bars, inputs, properties, chart, heikinAshi, symbols)`.
3. For built-ins the execute function is `getBacktestClient().run(channel, {strategy, bars, ...}, {live:true})`; for
   user scripts it is `engine.backtest(..., live: channel)`.
4. Both hosts use `SentRuns` to send only bars from the first changed one and ask for a delta
   (`src/backtester/live-runs.ts:81`). Workers keep `KeptRuns` per key (`live-runs.ts:129`).
5. `createStrategyRun()` restores the broker at the last confirmed bar (`BrokerEngine.save/restore`) and recalculates
   from the forming bar; `fullRunReason` explains why it cannot (`src/backtester/oakscript.ts:669`).

### 5. Screener

`runScriptScan()` (`src/data/script-screener.ts:145`) loads bars per symbol (daily history + live session, or
intraday), builds a chart context with `scriptChartContext()`, then:
- user scripts: `getOakEngine().run(scriptId, given, inputs, ctx, symbols)` (`:277`),
- library/built-in entries: `entry.calculate(given, inputs, chart)` on the main thread (`:253`).

`readRun()` (`src/data/script-screen.ts:85`) turns the result into cells: plot values at the newest/previous bar,
alert conditions (`alerts[].times`), markers by id/text/shape.

### 6. Alerts

`runStudy(entry, bars, inputs, symbol, resolution, session, state, slot)` (`src/data/alert-studies.ts:94`) builds the
same chart context, restamps daily bars, resolves source inputs (study on study) and calls `entry.calculate()`
synchronously. For a user script that hits the adapter cache, so alerts read the latest worker result (or pending).
Strategy alerts call the same entry with a per-rule `chartId|studyId` slot and read the report from
`strategyTester.run(ALERTS_CHART, strategyKeyOf(slot))` (`src/data/alert-strategies.ts:90`).

### 7. Agent / MCP

1. `src-tauri/src/agent.rs` listens on `127.0.0.1:<port>/mcp`, checks the token and Origin, and emits
   `AgentRequest {window, id, body}`.
2. The focused window answers: `src/agent/mcp.ts` dispatches JSON-RPC; `src/agent/tools.ts` runs tools against the
   real stores (`add_indicator`, `write_script` → compile, `get_strategy_report`, …).
3. `agent_reply` returns the JSON string; Rust resolves the pending oneshot.

Script tools call the **same** engine: `compile()` in `src/agent/tools.ts:156` → `getOakEngine().compile()` →
`notifyScriptCompiled`/`notifyUserStrategyCompiled`. Syntax errors without a position are located by Monaco's JS
service (`src/agent/syntax.ts`).

### 8. Plugin scripts

Rust `plugins::data::plugin_scripts` returns `PluginScripts` sets; `src/data/plugin-scripts.ts` keeps them by
`plugin:<plugin>:<id>`, and `src/data/oakscript-store.ts` serves them read-only to every reader. A changed set
invalidates runtimes and recompiles (`user-scripts.ts:316`, `strategy-entries.ts:323`).

### 9. Persistence and boot

`src/index.tsx` awaits `hydrateKv()` **before** importing `App` because stores seed Solid signals at module import
(`src/data/kv.ts:94`). Writes go to an in-memory map synchronously and flush to `tauri-plugin-store`
(`candlecraft.json`), broadcasting `kv://change` to other windows. Scripts live under
`ot:oakscript:script:<id>`, the index under `ot:oakscript:scripts`.

**State Management:** Solid signals/stores per area; module-level singletons for engines and caches; app events for
cross-component messages (`src/data/app-events.ts`); kv for durability; Rust for anything shared across windows that
must outlive a window (alert engine leader, plugin RPC, MCP).

## Key Abstractions

**`IndicatorRegistryEntry` (the contract):**
- Purpose: everything the chart needs from a study.
- Examples: `VOLUME_ENTRY` in `src/window/chart/indicators/volume.ts:42`; dynamic entries in
  `src/window/chart/indicators/user-scripts.ts:270` and `strategy-entries.ts:361`.
- Pattern: `{ id, group, name, shortName?, overlay, metadata, inputConfig, plotConfig, hlineConfig?, fillConfig?,
  shapeConfig?, arrowConfig?, barColorConfig?, plotCandleConfig?, defaultInputs, calculate(bars, inputs, ctx),
  alertConditions?, hasAlertFunction?, usesVisibleRange?, drawingKinds?, outputs? }`.
- `calculate` **must be synchronous** from the caller's point of view. That single constraint is why every engine
  adapter is a cache plus a scheduler.

**`OakCompiledMeta`:**
- Purpose: the declarative surface of a compiled script, persisted so charts can build entries before any run.
- File: `src/window/oakscript/engine-types.ts:44`.
- Fields: `title, shortTitle, overlay, inputConfig, plotConfig, hlineConfig, fillConfig, shapeConfig, barColorConfig,
  arrowConfig, candleConfig, markerDrawing, drawingKinds, outputs, defaultInputs, strategy, alertConditions,
  hasAlertFunction, usesVisibleRange`.

**`IndicatorResult` (renderer input):**
- Purpose: exactly what `IndicatorRenderer.render()` consumes.
- Source of truth: `node_modules/oakscriptjs/dist/esm/types/metadata.d.ts:541`.
- Fields: `metadata`, `plots: Record<id, {time, value, color?}[]>`, `hlines`, `fills`, `markers`, `arrows`,
  `bgColors`, `barColors`, `plotCandles`, `plotBars`, `labels`, `lines`, `boxes`, `linefills`, `polylines`, `tables`.
- Runtime additions: `alerts` (`AlertState[]`), `alertCalls`, `outputValues`, `logs`, `drawingKinds`, `pending`.
- Times are **UNIX seconds** (chart times), not Pine ms; `scriptBars`/`restoreTimes` convert round trips.

**`ScriptRunResult` (compile + run envelope):**
- File: `node_modules/oakscriptjs/dist/esm/script/index.d.ts:64`.
- Carries declarations plus `result: IndicatorResult & extras`, `strategyConfig`, `alertConfig`, `outputs`,
  `drawingKinds`, `hasAlertFunction`, `usesVisibleRange`.

**`OakRequest` / `OakResponse`:**
- File: `src/window/oakscript/engine-types.ts:94`.
- `compile | run | backtest`; run carries `bars`, `inputs`, `chart`, `symbols`, optional `sources`, `live`, `restamp`;
  backtest adds `properties`, `heikinAshi`, `intrabars`; replies add `profile` and `live` (delta + `fullRunReason`).

**`StudyJob` / `StudyReply`:**
- File: `src/window/chart/indicators/study-worker-types.ts:77,108`.
- Job: `entryId`, `study` (`chartId|studyId`), `base` (result id the host holds), `prev` (state id the worker holds),
  `bars` from `barsFrom`, `inputs`, `ctx` (functions stripped), `accessors`, `data` (changed accessor values),
  `sources`. Reply: `result` or delta from `base`, `missing` calls, `pending`, `error`/`errorTitle`, `retry`.

**`BacktestRequest` / `BacktestResponse` / `LiveRequest` / `LiveReply`:**
- Files: `src/backtester/worker-types.ts:15`, `src/backtester/live-runs.ts:14,22`.
- `BacktestRequest`: `strategy`, `bars`, `inputs`, `properties`, `symbol`, `chart`, `intrabars`, `heikinAshi`,
  `symbols`, `live`. `LiveRequest`: `{key, from, base}`; `LiveReply`: `{id, delta, fullRunReason}`.

**`BacktestReport`:**
- File: `src/backtester/types.ts:221`.
- `currency`, `properties`, `trades`, `filledOrders`, `performance` (all/long/short + drawdown, run-up, buy & hold,
  margin, Sharpe/Sortino), `equity[]`, `buyHold[]`, `range`, `marginUsage[]`, `elapsedMs`.
- Times in the report are UNIX **ms**; bars are UNIX **seconds**.

**`Broker` / `BrokerEngine`:**
- Files: `src/backtester/broker.ts:165`, `src/backtester/oakscript.ts:117`.
- `Broker extends OrderBook` and owns fills, OCA, pyramiding, margin, equity. `BrokerEngine` adapts it to
  oakscriptjs's `StrategyEngine` (entry/order/exit/close/close_all/cancel/risk/get/openTrade/closedTrade) and
  `save()/restore()` for incremental runs.

**`SymbolRequests`:**
- File: `src/window/chart/indicators/symbol-requests.ts:12`.
- A script asking `request.security` fails with `MissingSymbolDataError`; the error's `missing` list is merged into
  the request list, the chart loads them, the run is retried with `OtherSymbolData {bars, info, events}`.

**Packed points:**
- File: `src/window/chart/indicators/packed-points.ts:24`.
- Long plots are columnar (`time`, `value`, extra fields) to cut memory ~half; messages carry columns via `forPost` /
  `fromPost`. Any new engine must either emit plain points or reuse this packing.

**App events:**
- File: `src/data/app-events.ts:46`.
- `oakscript-script-updated`, `strategy-report-updated`, `oakscript-open-script`, `oakscript-source-changed`,
  `chart-reload-data`, `chart-open-study-settings`, `chart-show-range`, sync events.

## Entry Points

**Browser / window entry:**
- Location: `src/index.tsx`
- Triggers: page load of `index.html`; `?view=oakscript` renders `OakScriptWindow`; `?view=screener` renders
  `ScreenerWindow`; embed config renders a widget.
- Responsibilities: error reporting, hydrate kv, adopt saved window tabs, start i18n, render `App`, load the
  indicator library after first paint.

**Desktop entry:**
- Location: `src-tauri/src/main.rs` → `candlecraft_lib::run()` (`src-tauri/src/lib.rs:202`)
- Triggers: the OS launches the app.
- Responsibilities: load `.env`, build the provider, start the data side, register commands/events, start the MCP
  server (`agent::init`), open windows.

**Web server entry:**
- Location: `src-tauri/crates/server/src/main.rs`
- Triggers: `candlecraft-server` binary.
- Responsibilities: serve `dist-web`, `POST /api/invoke/{command}`, `GET /api/events` (WS), `/api/poll`,
  `/api/ticker-icon`, `/api/health`.

**Editor window entry:**
- Location: `src/window/oakscript/OakScriptWindow.tsx`
- Triggers: `index.html?view=oakscript&parent=<label>&tab=<tabId>` from `openEditorWindow()`
  (`src/window/oakscript/detached-editor.ts:52`).
- Responsibilities: link to the chart window over Tauri events (`LINK_REQUEST`, `LINK_STATE`, `LINK_SHOW`), render
  `OakScriptPanel placement="window"`.

**Workers:**
- `src/window/oakscript/oakscript-worker.ts` — started by `OakEngine.ensureWorker()`.
- `src/backtester/worker.ts` — started by `BacktestClient.ensureWorker()` and the study pool.
- Readiness is tracked in `src/data/worker-start.ts` (retry once on load failure, then crash).

## Architectural Constraints

- **Threading:** UI thread never runs user code longer than a cache read. Workers are killable only by
  `terminate()` (JS cannot interrupt a busy loop), hence the watchdog pattern in `OakEngine.request()` and
  `BacktestClient.post()`.
- **Worker boundary is structured clone only:** functions cannot cross. `user-scripts.ts` strips `chartId`,
  `studyId`, `heikinAshi`, `bars`, `symbolInfo`, `events` and every function from the chart context before sending
  (`:215`). `study-calc.ts` re-creates accessor functions from data the window sends. Any Rust engine replaces this
  with serde-serializable input/output.
- **One shared OakScript engine per app:** `getOakEngine()` (`engine.ts:272`) is never disposed; the editor and every
  chart share it so a compiled script is hot for chart runs. Compile state dies with the worker (`generation`).
- **One backtest worker per app:** `getBacktestClient()` (`client.ts:131`); per-channel supersede (`tickets`).
- **Global mutable state:** module-level maps/sets in `user-scripts.ts` (`runtimes`), `strategy-entries.ts`
  (`runtimes`, `entries`, `compiledGen`, `declarations`), `registry.ts` (`byId`, `NAMES`),
  `study-calc.ts` (`states`, `barPools`), `script-screener.ts` (caches), alert caches. These are per-window; the
  detached editor is a **separate process/window**, so it must send compile results back over Tauri events
  (`detached-editor.ts`).
- **Import cycle risk:** `strategy-entries.ts` imports `indicator-layer.ts` (type only) while
  `indicator-layer.ts` imports `strategy-entries.ts` (`isStrategyId`). Keep new crossings type-only or move helpers.
- **Daily/weekly/monthly restamping:** scripts see daily bars at the session open; the broker/report keep chart
  times. `scriptBars()`/`restoreTimes()` (`oakscript.ts:418,440`) must be applied by any replacement engine,
  including on delta replies.
- **Heikin Ashi and fills:** strategies run on HA bars but may fill on standard OHLC
  (`fillOrdersOnStandardOhlc`); `setPass()`/`strategyResult()` (`oakscript.ts:595,608`) own this split.
- **Bar magnifier:** lower-timeframe bars are fetched by the host and sent once per worker+version
  (`src/backtester/intrabars.ts`, `intrabar-cache.ts`), referenced later by `IntrabarsRef`.
- **Rendering is JS:** `lightweight-charts` is aliased to `src/chart-engine/ferro/lightweight-charts.ts`
  (`vite.config.ts`). A Rust engine cannot draw; it must return the same `IndicatorResult`.
- **Generated bindings:** `src/bindings.ts` is written by `cargo test --lib export_bindings`
  (`src-tauri/src/lib.rs:351`) and gitignored. Never edit it; the checked-in stub is a test fallback
  (`src/__tests__/bindings-stub.ts`).
- **Naming market-data providers is forbidden** in code, docs and issues (AGENTS.md).

## Anti-Patterns

### Awaiting the engine inside `calculate()`

**What happens:** a new adapter `async calculate()` or an `await invoke(...)` inside the registry entry.
**Why it's wrong:** `IndicatorController` and `IndicatorLayer.render()` call `calculate()` synchronously and draw the
return value immediately (`indicator-layer.ts:893`). An async value is `undefined`, so the study draws nothing until
some other event redraws it.
**Do this instead:** copy the stale-while-revalidate shape: return `run.result ?? PENDING_RESULT`, schedule the async
work, emit `OAKSCRIPT_UPDATED_EVENT`/`STRATEGY_UPDATED_EVENT` when it lands
(`user-scripts.ts:207`, `strategy-entries.ts:157`).

### Sending functions or chart objects across the worker boundary

**What happens:** passing the live `StudyCalcContext` (with `bars()`, `lowerBars()`, `events()`, `fundamentals()`)
straight to a worker.
**Why it's wrong:** structured clone throws; older code silently lost the accessors and studies failed.
**Do this instead:** split the context into plain fields plus an explicit accessor list, read the values on the window
side, and send `data` keyed by `callKey(kind, args)` (`study-worker-types.ts:73`,
`indicator-layer.ts:658`).

### A second copy of the indicator library in another worker

**What happens:** spawning a dedicated worker for library studies.
**Why it's wrong:** `lightweight-charts-indicators` is ~20 MB of script per worker; the app deliberately runs studies
inside the backtest worker that already carries it (`study-calc.ts:3`, `worker.ts:20`).
**Do this instead:** add study jobs to `src/backtester/worker.ts` (`isStudyJob`) or give a Rust engine its own
process/crate, not another JS bundle.

### Assuming bar times are milliseconds

**What happens:** comparing `result.plots[].time` with `BacktestReport` times.
**Why it's wrong:** chart bars and `IndicatorResult` use UNIX seconds; report `range`, `Trade.entry.time`,
`FilledOrder.time`, `marginUsage[].time` use UNIX ms (`src/backtester/types.ts:94,114,205`).
**Do this instead:** convert at the boundary with `scriptBars`/`restoreTimes`/`withChartTimes`
(`src/backtester/oakscript.ts:418-512`) or explicit `* 1000`.

### Rebuilding series on every live tick

**What happens:** calling `renderer.clear()` and re-adding series per tick.
**Why it's wrong:** it rebuilds the time scale over the whole history (10–200 ms per live update) and breaks pane
preservation. The layer explicitly avoids it (`indicator-layer.ts:592,927`).
**Do this instead:** call `draw(reuseSeries = true)` on live updates and only replace series when the main series or
settings change (`render()` sets `sameSettings`).

## Error Handling

**Strategy:** errors are data, never thrown across the UI.

**Patterns:**
- Engine errors carry coordinates: `OakScriptError {message, line?, col?, missing?}`; `OakBacktestError` adds
  `code?` and `bar?` (`engine-types.ts:27,84`). Worker stack frames are mapped back to user lines
  (`blobFrame`, `SCRIPT_LINE_OFFSET`).
- Missing data is a retry, not a failure: `MissingSymbolDataError` → `error.missing` → `symbol-requests.addRequests`
  → reload → rerun (`user-scripts.ts:170`, `strategy-entries.ts:139`).
- A study failure is shown in the legend: `studyErrorOf()` maps to `{kind, title, message}`
  (`indicator-layer.ts:135`); a study can also declare `studyTitle` on its error.
- A dead worker fails every pending request and bumps `generation`; callers recompile (`engine.ts:94`,
  `client.ts:76`).
- A run that times out is killed: 5 s indicator run, 10 s compile, 20 s backtest (`engine.ts:25-28`, `client.ts:24`).
- Screener rows carry `error`; the table lists them last (`script-screen.ts:241`).
- Rust errors map to HTTP statuses in the web build (`invoke.rs:37`); the desktop rejects the promise with the error
  string.

## Cross-Cutting Concerns

**Logging:** `log.*()` from scripts becomes `LogEntry[]` on the result; the editor's console and Script Logs panel read
them (`src/window/oakscript/logs/*`). App-side diagnostics go through `console.warn` with area prefixes
(`[oakscript]`, `[indicators]`, `[alerts]`) and `src/data/error-reports.ts`.

**Validation:** `inputConfig` drives the settings dialog; plot/shape/arrow/fill declarations are passed through
untyped and validated by the renderer and `style-outputs.ts`. Rust commands validate arguments by deserializing into
`candlecraft_core::commands::args::*` structs (camelCase).

**Authentication:** the MCP endpoint uses a generated token (`src-tauri/src/agent.rs`); the web server isolates tabs
with `x-candlecraft-client` and per-IP limits (`crates/server/src/limits.rs`). Market data tokens stay in Rust.

**Internationalization:** UI text is translated by `src/i18n/translator.ts` from English keys; study text from the
library is passed through `translatedPlotConfig`/`translatedStudyResult` (`src/window/chart/indicators/indicator-layer.ts:1023`).
A user's script/strategy text is never translated. New text must go through `translateWith`/`translatePlural` and
`npm run i18n:extract`.

## Migration: OakScript (JS engine) → PineWASM (Rust engine)

**Status in this tree:** there is **no** PineWASM dependency, crate or command today (`grep` for `pinewasm` finds
nothing). `src/backtester/pine.ts` is only a set of Pine-compatible array helpers used by the TypeScript ports. The
migration therefore replaces three JS execution surfaces with Rust and keeps the registry/renderer contract intact.

### What must be replaced

| Surface | Files | Why it must move |
|---|---|---|
| OakScript compile/run/backtest | `src/window/oakscript/{engine,oakscript-worker,live-script,script-transform,engine-types}.ts` | user code executes as JS modules; a Rust engine owns Pine parsing/execution |
| User-script adapter caches | `src/window/chart/indicators/user-scripts.ts` | calls `engine.update/compile` |
| Strategy adapter execute paths | `src/window/chart/indicators/strategy-entries.ts` | calls `engine.backtest` / `BacktestClient.run` |
| OakScript strategy engine | `src/backtester/oakscript.ts` (`BrokerEngine`, `runOakScriptStrategy`, `createStrategyRun`) | strategy semantics must be Pine's, in Rust |
| Strategy request plumbing | `src/backtester/{worker,client,script-request,live-runs}.ts` | worker protocol replaced by commands/events |
| Library study execution | `src/window/chart/indicators/study-calc.ts`, `study-worker-host.ts` | see "hard boundary" below |
| Profiler | `src/window/oakscript/profiler/*` | instruments JS AST (`acorn`); Rust must supply timings or the feature is dropped |
| Screener/alerts/agent calls | `src/data/script-screener.ts`, `src/data/alert-studies.ts`, `src/agent/tools.ts` | call the engine host directly |

**Hard boundary — the indicator library is JavaScript.** ~1000 shipped indicators come from
`lightweight-charts-indicators` and their built-in *sources* are JS modules
(`src/window/oakscript/builtin-sources.ts` → `lightweight-charts-indicators/sources`), not Pine. A Rust-only engine
cannot run them as-is. Choose explicitly:
1. **Pine-only island:** PineWASM replaces OakScript for user scripts, strategies, alerts and screener; library
   indicators keep the JS study worker. Least risk, two engines.
2. **Ported library:** ship Pine sources for the studies and run them in PineWASM; delete the JS study worker. Largest
   effort, needs a source-conversion project and golden parity for each study.
3. **Hybrid:** keep JS for studies the library owns, run Pine for everything a user edits. Document the split in the UI.

The architecture below works for all three; option 1 is the minimal seam change.

### Target architecture

```text
TS (SolidJS)                                 Rust
┌──────────────────────────────┐   invoke    ┌────────────────────────────────────────────┐
│ IndicatorLayer / adapters    │ ──────────► │ commands::pine::*  (thin Tauri wrappers)    │
│  (unchanged renderer)        │ ◄────────── │   pine_compile / pine_run / pine_update     │
│  result adapter:             │   serde     │   pine_backtest / pine_cancel / pine_diag   │
│  PineRunResult → IndicatorResult           ├────────────────────────────────────────────┤
└──────────────────────────────┘   events    │ candlecraft-pine crate (pure, no tauri)     │
                                   progress  │  parse → bytecode → VM (PineWASM)           │
                                             │  session registry (IncrementalSession)      │
                                             │  strategy engine over Broker semantics      │
                                             └────────────────────────────────────────────┘
```

- New workspace member `src-tauri/crates/pine/` (pure Rust, unit-tested, no Tauri), added to
  `src-tauri/Cargo.toml` `[workspace] members`.
- Command bodies in `src-tauri/crates/core/src/commands/pine.rs` (or `commands.rs`) so the web server can serve
  them; desktop wrappers in `src-tauri/src/commands/pine.rs`; register in `specta_builder()` and `SERVED`; route in
  `crates/server/src/invoke.rs`.
- Engine state in `app.manage(PineEngine)` behind `Mutex`/`RwLock`, like `AlertEngine`
  (`src-tauri/src/alerts.rs:54`). Long runs go to `tokio::task::spawn_blocking` with a `CancellationToken` and a
  deadline; results return by command reply, progress/logs by Tauri events (add to `collect_events!`).
- Timeouts replace the worker watchdog: 10 s compile, 5 s indicator run, 20 s backtest are policy values to keep
  (`engine.ts:25`).
- No JS worker for Pine. `worker-start.ts`, `Terminate`-on-timeout and generation tracking disappear for Pine; the
  Rust session id + engine generation replace `OakEngine.generation`.

### Data-shape translation (the precise contract)

**Input — bars.** Today `OakBar = {time, open, high, low, close, volume?}` with **seconds**
(`src/window/oakscript/engine-types.ts:9`). Pine wants ms. Define one serde struct used everywhere:

```rust
#[derive(Serialize, Deserialize, Clone)]
pub struct PineBar { pub time: i64, pub open: f64, pub high: f64, pub low: f64, pub close: f64, pub volume: Option<f64> }
// time in UNIX seconds at the JS boundary; the engine multiplies by 1000 (Pine `time` is ms)
```

**Input — chart context.** Today `ChartContext` (`node_modules/oakscriptjs/dist/esm/script/index.d.ts:934`) with ~60
optional fields, built by `scriptChartContext()` (`src/window/chart/indicators/script-chart.ts:172`): `timeframe`,
`timezone`, `sessionType`, `session`, `regularSession`, `tickerid`, `mintick`, `minmove`, `pricescale`, `pointvalue`,
`mincontract`, `symbolType`, `currency`, `basecurrency`, `root`, `description`, `prefix`, `ticker`, `mainTickerid`,
`country`, `currentContract`, `expirationDate`, `sector`, `industry`, `isin`, `volumetype`, `employees`,
`shareholders`, `sharesOutstanding*`, `recommendations`, `targetPrice`, `events()`, `foregroundColor`,
`backgroundColor`, `leftVisibleBarTime`, `rightVisibleBarTime`, `chartType`, `now`, `lastBarConfirmed`, `realtime`,
`lastBarNew`, `bars()`, `symbolInfo()`, `seedSymbol`, `lowerBars()`, `chartEvents()`, `fundamentals()`. Serialize the
plain fields as one `PineChartContext` struct and pass data requests separately (below). Do not send functions.

**Input — inputs.** Today a plain `Record<string, unknown>` keyed by `inputConfig[].id`, with two reserved keys in
strategies: `__properties` (strategy() overrides) and `__style` (trade-mark options)
(`strategy-entries.ts:46-48`). PineWASM's `inputs: Map<String, PineValue>` maps 1:1; keep JSON for the boundary and
convert inside the crate. Values may be `string | number | boolean | null`; source inputs are strings like
`"close"` or `"<studyId>$<plotIndex>"` (`study-sources.ts:21`).

**Output — runs (PineWASM "lanes").** The renderer needs `IndicatorResult`. Define a Rust result with one lane per
output kind and a TS adapter that converts it:

```rust
#[derive(Serialize)]
pub struct PineRunResult {
    pub metadata: PineMeta,                        // title, short_title, overlay, precision?, format?, scale?
    pub plots: BTreeMap<String, Vec<PinePoint>>,   // {time, value, color?, palette_index?}
    pub hlines: Vec<PineHline>, pub fills: Vec<PineFill>,
    pub markers: Vec<PineMarker>, pub arrows: Vec<PineArrow>,
    pub bg_colors: Vec<PineColorSpan>, pub bar_colors: Vec<PineColorSpan>,
    pub plot_candles: BTreeMap<String, Vec<PineCandle>>, pub plot_bars: BTreeMap<String, Vec<PineCandle>>,
    pub labels: Vec<PineLabel>, pub lines: Vec<PineLine>, pub boxes: Vec<PineBox>,
    pub linefills: Vec<PineLinefill>, pub polylines: Vec<PinePolyline>, pub tables: Vec<PineTable>,
    pub alerts: Vec<PineAlertState>,               // condition id → triggered + bar times
    pub alert_calls: Vec<PineAlertCall>,           // {time, message, freq}
    pub output_values: BTreeMap<String, Vec<PineTimeValue>>,
    pub logs: Vec<PineLog>,                        // {time, level, message, line?, column?}
    pub drawing_kinds: Vec<String>,
    pub diagnostics: Vec<PineDiagnostic>,          // non-fatal warnings
}
```

Map to the existing TS names in one place (`src/window/chart/indicators/pine-result.ts`, new):
`bg_colors → bgColors`, `bar_colors → barColors`, `plot_candles → plotCandles`, `plot_bars → plotBars`,
`alert_calls → alertCalls`, `output_values → outputValues`, `drawing_kinds → drawingKinds`, `short_title → shortTitle`
(inside `metadata`), snake_case → camelCase. Keep times in **seconds** in that adapter, since
`IndicatorRenderer`, `alert-outputs.ts`, `script-screen.ts` and the legend all read seconds.

**Output — declarations (compile).** Today `OakCompiledMeta`. Produce the same JSON from Rust after a zero-bar
declaration pass (Pine's compile step): `title, short_title, overlay, input_config, plot_config, hline_config,
fill_config, shape_config, bar_color_config, arrow_config, candle_config, outputs, default_inputs, strategy,
alert_conditions, has_alert_function, uses_visible_range, drawing_kinds`. Persist it in kv exactly as
`saveCompiledMeta()` does today (`src/data/oakscript-store.ts:206`).

**Output — strategy result.** Today `BacktestReport` (`src/backtester/types.ts:221`). PineWASM must return the same
fields, with ms times in `range`, trades and fills, and seconds in `equity` indexes aligned to the input bars. The
report is consumed by `src/window/strategy-tester/metrics.ts`, `equity-data.ts`, `trades-csv.ts`, `xlsx-report.ts`
and by `alert-strategies.ts`; changing the shape means changing all of them. Keep `StrategyProperties` as the
property struct and `brokerProperties()` mapping as the reference for Pine `strategy()` arguments
(`src/backtester/oakscript.ts:59`).

**Output — incremental runs.** Replace `createScriptRun`/`LiveScript` with an `IncrementalSession`:

```rust
pub struct PineSession { pub id: String, pub key: String, pub bars: Vec<PineBar>, pub last_result: PineRunResult, pub result_id: u64, pub full_run_reason: Option<String> }
```

`pine_update` takes `{sessionId, barsFrom | whole, bars, inputs, chart, baseResultId}` and returns either the whole
lane set or a delta. Keep the existing delta protocol on the JS side (`encodeDelta/applyDelta`,
`SentRuns/KeptRuns`) or move it into Rust — either way the reply must carry `{id, delta, fullRunReason}` so
`live-runs.received()` and the layer's `applyDelta` keep working (`src/backtester/live-runs.ts:96`).
`fullRunReason` semantics to preserve: drawings, `request.security`, strategies, `varip`, `timenow`,
`last_bar_index`, `barstate.islastconfirmedhistory` force full runs today
(`node_modules/oakscriptjs/dist/esm/script/index.d.ts:275`).

**Output — diagnostics.** Replace `OakScriptError {message,line,col,missing}` and
`StrategyRuntimeError {code,bar}` with:

```rust
pub struct PineDiagnostic { pub severity: String, pub code: Option<String>, pub message: String,
  pub line: Option<u32>, pub column: Option<u32>, pub end_line: Option<u32>, pub end_column: Option<u32>,
  pub bar: Option<usize>, pub missing: Vec<PineMissingSymbol> }
```

`compile_script`/`write_script` return diagnostics; the editor shows `line/col` (today `OakEngineError.detail`) and
`src/agent/syntax.ts` can stop calling Monaco's JS service. `missing` keeps the reload-and-rerun loop.

**Input — data requests.** Today `MissingSymbolDataError` lists `{symbol, timeframe, events?}` and the host resolves
them through `OtherSymbolBars` (`src/window/chart/indicators/other-symbols.ts:99`). In Rust either:
- return `diagnostics[].missing` and let the window load and retry (smallest change), or
- give the crate a `DataProvider` callback (`get_daily_history`/`get_minute_history`) and resolve inside the run.
The second is the "full system by Rust" path; it requires the crate to depend on `candlecraft-core` history.

### Seam table

| Component / file | Current engine call | Today's shape | PineWASM / Rust replacement |
|---|---|---|---|
| `src/window/oakscript/OakScriptPanel.tsx:364` | `getOakEngine().compile(id, source)` | worker post `{type:"compile"}` → `OakCompiledMeta` | `invoke("pine_compile", {scriptId, source})` → `PineCompiledMeta` (+ diagnostics) |
| `src/agent/tools.ts:160` | same compile | same | same command (tools stay in the window) |
| `src/data/plugin-scripts.ts` → `user-scripts.ts:328` | compile plugin source | JS source | add `lang: "pine"` to `data.scripts` (PROTOCOL.md v13), compile in Rust |
| `src/window/chart/indicators/user-scripts.ts:162` | `engine.update(runKey, ...)` | `OakRequest{type:"run", live}` → delta `IndicatorResult` | `invoke("pine_update", {sessionKey, scriptId, bars, barsFrom, inputs, chart, baseResultId})` → `PineRunResult` |
| `src/window/chart/indicators/user-scripts.ts:153` | `engine.compile` on first use | worker generation cache | `pine_compile`; engine generation id from Rust, not worker death |
| `src/data/script-screener.ts:277` | `getOakEngine().run(...)` | stateless run | `invoke("pine_run", {scriptId, bars, inputs, chart, symbols})` |
| `src/data/alert-studies.ts:104,139` | `entry.calculate(...)` → adapter cache | sync read of last worker result | unchanged: still read `user:` entry; adapter calls Rust |
| `src/data/alert-strategies.ts:120` | `runStudy` on a strategy entry | sync read of last report | unchanged; adapter calls `pine_backtest` |
| `src/window/oakscript/engine.ts:228` | `engine.backtest(...)` | `OakRequest{type:"backtest"}` → `BacktestReport` + visuals | `invoke("pine_backtest", {scriptId, bars, inputs, properties, chart, heikinAshi, intrabars, symbols, liveKey})` → `{report, visuals, live}` |
| `src/window/chart/indicators/strategy-entries.ts:260` | `engine.backtest` (user strategy) | as above | `pine_backtest` |
| `src/window/chart/indicators/strategy-entries.ts:377` | `getBacktestClient().run(channel, {strategy: key, ...})` | backtest worker message | `pine_backtest` with `strategyKey` resolving a Rust-registered Pine strategy (built-ins/scripts) |
| `src/backtester/oakscript.ts:624` | `runOakScriptStrategy(body, bars, opts)` | JS body + `BrokerEngine` | delete; Rust owns script→orders→Broker-equivalent |
| `src/backtester/oakscript.ts:669` | `createStrategyRun(body)` | `createScriptRun` | `pine_update` with a strategy `IncrementalSession` |
| `src/backtester/run.ts:132` | `runBacktest` (ports) | TS `setup()` per bar | keep until ports are removed, or port to Pine and delete `strategies/*` |
| `src/backtester/worker.ts:57` | worker `onmessage` | strategies + study jobs | strategies: Rust; studies: keep JS (option 1) or Rust (option 2) |
| `src/window/chart/indicators/study-calc.ts:216` | `st.run.update(...)` / `entry.calculate` | library entry (JS) | unchanged in option 1; in option 2 `pine_update` per study |
| `src/window/chart/indicators/study-worker-host.ts:61` | `calculateInWorker(job)` | pool of JS workers | Rust task queue + `pine_update` (option 2) |
| `src/window/chart/indicators/indicator-layer.ts:1020` | `renderer.render(...)` | `IndicatorResult` | **unchanged**; feed it from `pine-result.ts` |
| `src/window/chart/indicators/indicator-layer.ts:893` | `entry.calculate(seen, inputs, ctx)` | sync | **unchanged contract**; adapters call Rust |
| `src/window/oakscript/profiler/instrument.ts:83` | JS AST timers | `OakProfile` | Rust VM timings (`profile` request) or drop profiler mode |
| `src/window/oakscript/logs/*` | `result.logs` | `LogEntry[]` | `PineRunResult.logs` → `LogEntry[]` in adapter |
| `src/agent/syntax.ts:11` | Monaco JS diagnostics | `{message,line,column}` | `pine_compile` diagnostics |
| `src/backtester/live-runs.ts:81,129` | `SentRuns`/`KeptRuns` | delta bookkeeping in JS hosts | keep host bookkeeping; Rust session returns `{id, delta, fullRunReason}` |
| `src/data/worker-start.ts` | worker spawn/retry | `AppWorker` | unused for Pine; keep for library studies |
| `src-tauri/src/lib.rs:29` | command list | `collect_commands!` | add `commands::pine::{pine_compile,pine_run,pine_update,pine_backtest,pine_cancel,pine_diagnostics}` |
| `src-tauri/crates/core/src/commands.rs:26` | `SERVED` | web-served names | add the Pine names (the desktop test `served_commands_are_desktop_commands` enforces parity) |
| `src-tauri/crates/server/src/invoke.rs:149` | `routes!` | one fn per name | add `pine_*` handlers reading `args::Pine*` |
| `src/web/tauri-core.ts:35` | `invoke(cmd,args)` | POST `/api/invoke/<cmd>` | unchanged; Pine commands just work in the browser build |

### Async mapping (worker message → command)

| Today (worker) | Target (Rust) |
|---|---|
| `worker.postMessage({id, type, ...})` | `invoke("pine_*", args)` (Tauri IPC / HTTP POST) |
| `pending.set(id, {resolve, reject, timer})` | command `Result<T, PineError>`; the JS promise is the pending map |
| `setTimeout` watchdog + `worker.terminate()` | Rust deadline + `CancellationToken`; `pine_cancel {runId}`; `PineError::Timeout` |
| `worker.onerror` → `restart()` + `gen++` | engine `generation: u64` in `PineEngine`; sessions tagged with it and dropped on restart |
| `postMessage` progress (none today) | `emit("pine-progress", {runId, percent, bar})` (add to `collect_events!`) |
| `SentRuns` sends `bars.slice(from)` | same JSON in `pine_update.bars` + `barsFrom` (or move `changedFrom` into Rust) |
| `KeptRuns` keeps bars+run per key | `PineSession` map in `PineEngine` (LRU, 64 keys today, `live-runs.ts:32`) |
| `engine.generation` compile cache | `compiled: HashMap<ScriptId, Program>` in Rust; no recompile per window |
| `DIRECT` sync calls (`entry.calculate`) | still sync reads in JS of the last `PineRunResult` (adapter cache) |

### Where to plug in a Rust-native Pine engine (checklist)

1. `src-tauri/Cargo.toml`: add `"crates/pine"` to `[workspace] members`; add `candlecraft-pine = { path = "crates/pine" }`
   to the desktop crate and `crates/core` if commands live in core.
2. `src-tauri/crates/pine/src/lib.rs`: pure API — `compile(source) -> Program | Vec<Diagnostic>`,
   `run(program, bars, inputs, ctx) -> PineRunResult`, `Session::update(bars, ...) -> PineUpdate`,
   `backtest(program, bars, props) -> PineStrategyResult`. No Tauri, no window system: unit tests here.
3. `src-tauri/crates/core/src/commands/pine.rs`: argument structs in `args` (`PineCompile`, `PineRun`,
   `PineUpdate`, `PineBacktest`, `PineCancel`) + bodies taking `&PineEngine`.
4. `src-tauri/src/commands/pine.rs`: `#[tauri::command] #[specta::specta]` wrappers over core.
5. `src-tauri/src/lib.rs`: `mod commands::pine` (via `commands/mod.rs`), add the commands to `specta_builder()`;
   `app.manage(PineEngine::default())` in `run()`; add `PineProgress` to `collect_events!`.
6. `src-tauri/crates/core/src/commands.rs`: add names to `SERVED`.
7. `src-tauri/crates/server/src/invoke.rs`: add `routes!(...)` entries and handlers.
8. `cargo test --lib export_bindings` → regenerate `src/bindings.ts`.
9. TS: `src/window/chart/indicators/pine-engine.ts` (new host, mirrors `OakEngine`'s public surface:
   `compile/run/update/backtest/cancel`), `pine-result.ts` (lane → `IndicatorResult`), then swap the imports in
   `user-scripts.ts`, `strategy-entries.ts`, `script-screener.ts`, `agent/tools.ts`.
10. Delete `oakscript-worker.ts`, `script-transform.ts`, `live-script.ts`, `engine-types.ts` (or keep types until the
    last caller moves), `script-request.ts`, and `oakscript.ts`'s `BrokerEngine`/`createStrategyRun`.
11. Keep `indicator-layer.ts`, `style-outputs.ts`, `packed-points.ts`, `study-worker-types.ts` (study protocol),
    `src/window/strategy-tester/*`, `src/data/strategy-tester-store.ts`, `src/data/alert-*` untouched — they are the
    compatibility contract.

### Migration order (lowest-risk first)

1. **Rust crate + commands** with `pine_compile`/`pine_run` on one indicator; prove parity with a golden script.
2. **Compile path** for the editor and agent (`write_script`, `compile_script`), keep the JS engine as fallback behind
   a flag (`scriptLang: "oak" | "pine"` on the stored script).
3. **Indicator run/update** adapter for `user:` entries; compare `IndicatorResult` lane-by-lane on the same bars.
4. **Strategy backtest** for user scripts, then built-in Pine strategies; re-run the 315 golden snapshots as the
   acceptance gate (`npx vitest run -u` only after review).
5. **Screener + alerts** switch to the Rust host (they already go through the adapter).
6. **Remove** the OakScript worker and profiler, or keep the profiler as a JS-only dev tool.
7. **Decide the library boundary** (options 1/2/3 above) before deleting the study worker.

### What "full system communicate by Rust" does and does not cover

- **Moves to Rust:** Pine parsing/compilation, execution, incremental sessions, strategy fills/accounting, screener
  evaluation, alert study evaluation, diagnostics, persistence of compiled programs, data requests.
- **Stays in JS by necessity:** `lightweight-charts` rendering, `IndicatorRenderer`, drawing interaction, Monaco,
  Solid UI, the registry contract, the kv facade, app events.
- **Stays in JS by choice (option 1):** the `lightweight-charts-indicators` study calculations, because their sources
  are JS and converting ~1000 studies is a separate project.
- **Removed:** `oakscriptjs`, `acorn`, `monaco`'s JS type service for script diagnostics (if Rust diagnostics cover
  it), the OakScript worker chunk, `createScriptRun`, `executeIntrabar`, `StrategyRecorder`.

---

*Architecture analysis: 2026-11-29*
