---
last_mapped_commit: c632299d19a5849bb2b13cef86e725b8157b8c9d
last_mapped_at: 2026-11-29
---
# Codebase Structure

**Analysis Date:** 2026-11-29

## Directory Layout

```text
CandleCraft/
├── src/                        # SolidJS frontend (TypeScript)
│   ├── index.tsx               # boot: hydrate kv → render App / editor / screener / embed
│   ├── App.tsx                 # the window: tabs, panes, panels, store wiring
│   ├── bindings.ts             # GENERATED from Rust commands (gitignored; stub for tests)
│   ├── agent/                  # MCP server: tools, guide, syntax, bridge (23 files)
│   ├── backtester/             # strategy engine: broker, workers, scripts, builtins, ports, goldens
│   ├── chart-engine/           # FerroChart adapter behind the lightweight-charts alias
│   ├── community-shared/       # types shared with the community site
│   ├── community-site/         # the Community-only web build
│   ├── components/             # dialogs, tooltips, generic UI
│   ├── data/                   # stores, kv persistence, datafeed, alerts, screener, plugin scripts
│   ├── embed/                  # embedded chart/widget builds
│   ├── i18n/                   # translator, dictionaries, catalog, format
│   ├── styles/                 # CSS (incl. rtl.css)
│   ├── web/                    # browser stand-ins for the Tauri bridge
│   ├── window/                 # UI by area (550 files)
│   │   ├── chart/              # chart view, studies, profiles, scales, compare
│   │   ├── oakscript/          # editor panel/window, engine host, worker, profiler, logs
│   │   ├── strategy-tester/    # report panel, metrics, equity/margin charts, XLSX
│   │   ├── drawings/           # drawing store, toolbar, clipboard
│   │   ├── header/             # toolbar, menus, symbol search, settings dialogs
│   │   ├── shell/              # tabs, layouts, undo, window bridge, menus
│   │   ├── right-rail/         # watchlist, details, community
│   │   ├── screener/           # screener panel/window
│   │   ├── alerts/             # alert dialog, toasts
│   │   ├── replay/             # bar replay
│   │   ├── trading/            # order ticket, broker UI
│   │   └── …
│   └── __tests__/              # cross-cutting test stubs (bindings-stub.ts)
├── src-tauri/                  # Rust
│   ├── src/
│   │   ├── lib.rs              # specta_builder(): command/event list; run()
│   │   ├── main.rs             # binary entry → candlecraft_lib::run()
│   │   ├── agent.rs            # local MCP endpoint (JSON-RPC relay to a window)
│   │   ├── alerts.rs           # backend alert engine (pure core + Tauri events)
│   │   ├── app_menu.rs · app_update.rs · assistant.rs · community.rs · deep_link.rs
│   │   ├── host.rs · local_model.rs · network.rs · window_session.rs
│   │   ├── commands/           # one module per command family (thin Tauri wrappers)
│   │   │   ├── history.rs · realtime.rs · ticker.rs · events.rs · meta.rs
│   │   │   ├── images.rs · local_series.rs · files.rs · alerts.rs · screener.rs
│   │   │   └── mod.rs
│   │   └── plugins/            # data/broker plugin RPC (mod.rs, data.rs, broker.rs, …)
│   └── crates/
│       ├── core/               # candlecraft-core: data, history, screener, alerts, commands
│       │   └── src/{commands.rs, history.rs, screener/*, alerts/*, data/*, …}
│       └── server/             # candlecraft-server: axum HTTP + WS
│           └── src/{main.rs, invoke.rs, events/poll, clients.rs, limits.rs}
├── plugins/                    # plugin protocol docs + catalogue (PROTOCOL.md, catalog.json)
├── scripts/                    # build helpers (i18n.mjs, indicator manifest, chart patch)
├── deploy/                     # community site deployment
├── docs/                       # static marketing/support site (GitHub Pages)
├── public/                     # static assets
├── .planning/                  # GSD planning (this directory)
├── index.html                  # Vite entry
├── vite.config.ts              # aliases: lightweight-charts → FerroChart, drawing core, web shims
├── vitest.config.ts            # include: src/**/__tests__/**/*.test.ts, node env
├── tsconfig.json · tsconfig.node.json
└── package.json · package-lock.json
```

Sibling checkouts read from source (not in this repo):
- `../lightweight-charts-drawing` — drawing core/runtime, aliased in `vite.config.ts`/`vitest.config.ts`.
- `lightweight-charts-indicators`, `oakscriptjs` — npm packages under `node_modules`, with their own `skills/`.

## Directory Purposes

**`src/window/chart/`** (211 files)
- Purpose: everything a chart does — bars, series, studies, panes, profiles, scales, compare symbols, strategy marks.
- Contains: `ChartView.tsx`, `view/*` (38 view modules), `indicators/*` (30 modules), `profiles/*` (TPO/VBP),
  `scales/*`, `compare/*`, `__tests__/*`.
- Key files: `indicators/indicator-controller.ts`, `indicators/indicator-layer.ts`,
  `indicators/registry.ts`, `view/window-events.ts`, `view/series.ts`, `view/strategy-marks.ts`.

**`src/window/oakscript/`** (42 files)
- Purpose: the script editor and its engine host/worker.
- Contains: `OakScriptPanel.tsx` (drawer), `OakScriptWindow.tsx` (detached), `OakScriptEditor.tsx` (Monaco),
  `OakScriptMenu.tsx`, `OakScriptMoreMenu.tsx`, `engine.ts`, `oakscript-worker.ts`, `engine-types.ts`,
  `live-script.ts`, `script-transform.ts`, `monaco-setup.ts`, `detached-editor.ts`, `editor-placements.tsx`,
  `builtin-sources.ts`, `profiler/*`, `logs/*`, `__tests__/*`.
- Key files: `engine.ts` (request protocol + watchdog), `oakscript-worker.ts` (compile/run/backtest).

**`src/backtester/`** (418 files; ~315 are golden snapshots)
- Purpose: strategy execution, broker accounting, reports.
- Contains: `broker.ts` + `broker/*` (orders, ledger, margin, path, state…), `run.ts` (TypeScript ports),
  `oakscript.ts` (`BrokerEngine`, `runOakScriptStrategy`, `createStrategyRun`), `worker.ts`, `client.ts`,
  `live-runs.ts`, `script-request.ts`, `intrabars.ts`, `magnifier.ts`, `report.ts`, `types.ts`,
  `scripts/*` (27 OakScript strategies), `builtins/*` (23 entries in 18 files), `strategies/*` (13 TS ports),
  `__tests__/*` (+ `__snapshots__/golden/`).
- Key files: `types.ts` (`BacktestReport`), `oakscript.ts`, `run.ts`, `broker.ts`, `__tests__/golden.ts`.

**`src/data/`** (235 files)
- Purpose: stores, persistence and data access.
- Contains: `kv.ts`, `oakscript-store.ts`, `strategy-tester-store.ts`, `app-events.ts`, `datafeed*`, `session/*`,
  `alert-*.ts` (15 modules), `script-screener.ts`, `script-screen.ts`, `script-screen-store.ts`,
  `plugin-scripts.ts`, `watchlist*`, `layout*`, `drawings*` bridges, `__tests__/*` (73 tests).
- Key files: `kv.ts` (must be used instead of `localStorage`), `oakscript-store.ts`, `app-events.ts`.

**`src/agent/`** (23 files)
- Purpose: the MCP server answered inside the window.
- Contains: `mcp.ts` (JSON-RPC), `tools.ts` (chart/script/strategy tools), `guide.ts` (instructions/resources),
  `syntax.ts`, `bridge.ts`, `alert-tools.ts`, `screener-tools.ts`, `journal-tools.ts`, `layout-tools.ts`,
  `notes-tools.ts`, `watchlist-tools.ts`, `filings-tools.ts`, `community-tools.ts`, `series-tools.ts`,
  `catalogue.ts`, `mcp.ts`.
- Key files: `tools.ts` (script compile tools at `:156`), `guide.ts`.

**`src/window/strategy-tester/`** (29 files)
- Purpose: the report UI.
- Contains: `StrategyTesterPanel.tsx`, `MetricsView.tsx`, `TradesView.tsx`, `EquityChart.tsx`, `MarginChart.tsx`,
  `ReturnsHistogram.tsx`, `GrowthCharts.tsx`, `PeriodicalCharts.tsx`, `ResultsByTime.tsx`, `StreaksChart.tsx`,
  `metrics.ts`, `equity-data.ts`, `report-series.ts`, `TradesView`, `xlsx-report.ts`, `trades-csv.ts`,
  `__tests__/*`.
- Key files: `StrategyTesterPanel.tsx` (reads `strategyTester.run(chartId, key)`), `metrics.ts`.

**`src/window/shell/`** (41 files)
- Purpose: window/tab/layout plumbing.
- Contains: `tabs.ts`, `app-tabs.ts`, `saved-layouts.ts`, `undo-history.ts`, `chart-edits.ts`, `window-bridge.ts`,
  `MainMenu.tsx`, `TabPanel.tsx`, `keyboard-shortcuts.ts`, `closed-stack.ts`.
- Key files: `undo-history.ts` and `chart-edits.ts` (all chart edits must go through them), `window-bridge.ts`.

**`src/agent`, `src/i18n`, `src/styles`, `src/web`, `src/embed`, `src/community-site`**
- `i18n/`: `translator.ts`, `languages.ts`, `format.ts`, `<lang>.json`, `catalog.json`, `tools/run-time-texts.ts`.
- `web/`: `tauri-core.ts` (aliased `@tauri-apps/api/core`), `server.ts` (HTTP/WS), `tauri-event.ts`,
  `tauri-opener.ts`, `images.ts`, `local-series.ts`.
- `embed/`: `boot.ts`, `config.ts`, `host.ts`, `widgets/*`.

**`src-tauri/src/commands/`**
- Purpose: thin desktop wrappers; bodies live in `candlecraft-core` when the web build serves them.
- Pattern: `#[tauri::command] #[specta::specta] pub async fn name(app, state..., args) -> Result<T, String>`.
- Key files: `history.rs` (shape for served commands), `alerts.rs` (one-liner over core),
  `mod.rs` (module list — add new families here).

**`src-tauri/crates/core/src/`**
- Purpose: the program-independent data side; no window system.
- Key files: `commands.rs` (`SERVED` list + `args::*` camelCase structs + command bodies), `history.rs`,
  `screener/*`, `alerts/engine.rs`, `plugins/*`, `data/provider/*`, `host.rs` (`HostRef`), `files.rs`, `sync.rs`
  (`LockExt`).

**`src-tauri/crates/server/src/`**
- Purpose: the browser build's backend.
- Key files: `main.rs` (routes `/api/invoke/{command}`, `/api/events`, `/api/poll`, `/api/ticker-icon`,
  `/api/health`), `invoke.rs` (`routes!` macro + one handler per `SERVED` name), `clients.rs`, `limits.rs`.

**`src/backtester/__tests__/__snapshots__/golden/`**
- Purpose: regression net. 5 datasets (`daily`, `daily-costs`, `intraday-5m`, `penny`, `penny-costs`) ×
  63 strategies (23 builtins + 27 scripts + 13 ports) = **315 files**.
- Generated by: `npx vitest run -u` after review; see `golden.test.ts`.

## Key File Locations

**Entry Points:**
- `src/index.tsx`: browser boot; hydrates kv, dispatches `?view=oakscript|screener`, renders `App`.
- `src/App.tsx`: shell composition, mounts `OakScriptPanel` (`:1131`) and `StrategyTesterPanel` (`:1163`).
- `src/window/oakscript/OakScriptWindow.tsx`: detached editor window (`?view=oakscript`).
- `src-tauri/src/main.rs`: desktop binary → `candlecraft_lib::run()`.
- `src-tauri/crates/server/src/main.rs`: web server binary.
- `src-tauri/src/agent.rs`: MCP HTTP endpoint.

**Configuration:**
- `vite.config.ts`: `lightweight-charts` → `src/chart-engine/ferro/lightweight-charts.ts`; drawing core aliases;
  web/community shims; `worker.format = "es"`; `optimizeDeps` for indicator helper/source chunks.
- `vitest.config.ts`: tests only in `src/**/__tests__/**/*.test.ts`, node environment, 60 s timeout, bindings stub.
- `tsconfig.json` / `tsconfig.node.json`: TS paths/strictness.
- `src-tauri/Cargo.toml`: workspace members `crates/core`, `crates/server`; desktop dependencies.
- `src-tauri/tauri.conf.json`: window config, version (also injected as `VITE_APP_VERSION`).
- `package.json`: scripts (`test`, `tauri`, `i18n:*`), versions of `oakscriptjs` (^0.24.0) and
  `lightweight-charts-indicators` (^0.27.6).

**Core Logic (OakScript engine):**
- `src/window/oakscript/engine.ts`: shared engine, request/watchdog, live-run bookkeeping.
- `src/window/oakscript/engine-types.ts`: full request/response/meta protocol.
- `src/window/oakscript/oakscript-worker.ts`: compile (import shims, dry run), run, backtest.
- `src/window/oakscript/live-script.ts`: `createScriptRun` per study, restamping, chart-time copies.
- `src/window/oakscript/script-transform.ts`: convention vs script style, import rewriting helper, line offset.
- `src/window/chart/indicators/user-scripts.ts`: `user:` adapter (cache + scheduler).
- `src/window/chart/indicators/strategy-entries.ts`: `strategy:` adapter, report publishing, run keys.
- `src/window/chart/indicators/indicator-layer.ts`: calculate + draw; `study-calc.ts`: library studies.
- `src/backtester/oakscript.ts`: `BrokerEngine`, `runOakScriptStrategy`, `createStrategyRun`, `scriptBars`,
  `restoreTimes`, `withChartTimes`.
- `src/backtester/broker.ts` + `broker/*`: fills/orders/margin/equity.
- `src/backtester/run.ts` + `report.ts`: ports loop and report metrics.

**Testing:**
- Unit tests: `src/**/__tests__/*.test.ts` next to the code (227 test files total).
- Golden backtests: `src/backtester/__tests__/golden.test.ts`, `golden.ts`, `synthetic.ts` + snapshots.
- Broker/margin tests: `src/backtester/__tests__/{broker,margin-used,risk-ratios,live-strategy,magnifier}.test.ts`.
- Strategy Tester tests: `src/window/strategy-tester/__tests__/*` (metrics, equity, charts, CSV, XLSX).
- Editor tests: `src/window/oakscript/__tests__/*` and `profiler/__tests__/*`, `logs/__tests__/*`.
- Rust: `cargo test --lib` in `src-tauri` (`export_bindings`, `served_commands_are_desktop_commands`,
  `served_names_are_unique`, broker/screener/history units).

## Naming Conventions

**Files:**
- TypeScript logic: kebab-case (`user-scripts.ts`, `strategy-entries.ts`, `study-worker-types.ts`).
- Suffixes: `*-store.ts` (persisted Solid store), `*-types.ts` (protocol/shape), `*-host.ts` (worker/command host),
  `*-client.ts`, `*-worker.ts`, `*-state.ts`, `*.test.ts`.
- Components: PascalCase `.tsx` (`OakScriptPanel.tsx`, `StrategyTesterPanel.tsx`); area folders keep PascalCase entry
  files (`ChartView.tsx`) and kebab-case helpers (`window-events.ts`).
- Rust: snake_case modules, one per command family (`commands/history.rs`); pure logic in `crates/core/src/<area>/`.

**Identifiers (critical for the registry):**
- Study type id: a registry id; **instance** id is `<type>#<n>` (`rsi#2`). `typeIdOf()` strips the suffix
  (`src/window/chart/indicators/study-id.ts`).
- User script indicator: `user:<scriptId>` (`USER_INDICATOR_PREFIX`).
- User script strategy: `strategy:user:<scriptId>` (`strategyId(USER_KEY_PREFIX + scriptId)`).
- Built-in / community strategy: `strategy:<key>` (`ma-cross`, `technical-ratings`, `aurora-kama`…).
- Built-in source in the editor: `builtin:<registryId>`.
- Plugin script: `plugin:<plugin>:<id>`.
- Fundamentals metric: `fund:<metric>[:<period>]`.
- Strategy run key: `chartId|studyId` (or `chartId|key`), also the worker `channel`.
- Study worker state key: `chartId|studyId`; live run key: `run:<runKey>` / `backtest:<runKey>`.
- Script ids are UUIDs (`crypto.randomUUID()`), not names.

**Runtime input keys (strategies):**
- `__properties`: strategy() property overrides; `__style`: trade-mark style options
  (`src/window/chart/indicators/strategy-entries.ts:46-48`). Do not reuse these names for Pine inputs.

**kv keys (`src/data/kv.ts`):**
- Prefix `ot:`; area-scoped: `ot:oakscript:scripts`, `ot:oakscript:script:<id>`, `ot:oakscript:recents`,
  `ot:oakscript:currentScript`, `ot:oakscript:panelHeight`, `ot:oakscript:detachedWindow`,
  `ot:strategy-tester:{height,collapsed,view,equity}`, `ot:drawings:<symbol>`, `ot:tabs:*`.
- Window-coordination keys stay on raw `localStorage` (`ot:tabs:*`, `ot:active-tab:*`, `ot:detach:*`,
  `ot:closed-stack`).

**Events:**
- Tauri: camelCase payloads derived with `specta::Type` (`PluginScriptsChanged`, `AgentRequest`, `AlertFired`).
- App events: kebab-case names typed in `AppEvents` (`src/data/app-events.ts`).

## Where to Add New Code

**New shipped indicator (library):**
- Add it in the `lightweight-charts-indicators` library, not here; it appears through
  `virtual:indicator-manifest` (`src/window/chart/indicators/registry.ts`).
- If it needs app data (sessions, other symbols, fundamentals), use the accessors documented in
  `StudyCalcContext` (`src/window/chart/indicators/indicator-layer.ts:108`).

**New app-local indicator (no library):**
- Implementation: a `IndicatorRegistryEntry` module next to `volume.ts` (e.g.
  `src/window/chart/indicators/my-study.ts`), registered in `LOCAL` in `registry.ts:36`.
- Tests: `src/window/chart/indicators/__tests__/my-study.test.ts`.

**New user-facing Pine indicator/strategy:**
- Nothing to add here — users write Pine in the editor; the engine path is
  `src/window/oakscript/engine.ts` → worker/command. Store defaults:
  `DEFAULT_TEMPLATE` in `src/data/oakscript-store.ts`.

**New built-in OakScript strategy:**
- Add `src/backtester/scripts/<key>.ts` exporting `ScriptStrategy {key, source, body}`, then register it in
  `SCRIPT_STRATEGIES` (`src/backtester/scripts/index.ts`). Add a golden snapshot (automatic on next `vitest -u`).
- Built-in (reference-app) strategies: `src/backtester/builtins/<name>.ts` + `BUILTIN_STRATEGIES` in
  `builtins/index.ts`.
- TypeScript ports: `src/backtester/strategies/<key>.ts` + `STRATEGIES` in `strategies/index.ts`.

**New Tauri command (and web serving):**
1. Body in `src-tauri/crates/core/src/commands/<area>.rs` (or `commands.rs`) + argument struct in `args`.
2. Desktop wrapper in `src-tauri/src/commands/<area>.rs`; add the module to `commands/mod.rs`.
3. Register in `specta_builder()` `collect_commands!` (`src-tauri/src/lib.rs:29`).
4. If the web build needs it: add the name to `SERVED` (`crates/core/src/commands.rs:26`) and a handler to
   `routes!` + `dispatch` (`crates/server/src/invoke.rs:149`).
5. `cd src-tauri && cargo test --lib export_bindings` → regenerates `src/bindings.ts`; call via
   `commands.<name>()`.
6. Tests: `served_commands_are_desktop_commands` and `served_names_are_unique` enforce the lists match.

**New worker request (pre-migration):**
- Extend `OakRequest`/`OakResponse` (`engine-types.ts`), handle it in `oakscript-worker.ts` `ctx.onmessage`,
  add a method on `OakEngine`. Keep every field structured-cloneable.

**New app event:**
- Add the name + payload to `AppEvents` (`src/data/app-events.ts:46`); emit with `emitAppEvent`, listen with
  `onAppEvent` inside `onMount`/`onCleanup`.

**New persisted store:**
- Use `src/data/kv.ts` (`getItem/setItem/removeItem`) or `src/data/persisted.ts` for Solid signals; never
  `localStorage` (except the documented window-coordination keys). Namespace keys `ot:<area>:<name>`.

**New MCP tool:**
- Add `AgentTool` to the relevant `src/agent/*-tools.ts` array (or `tools.ts`), with a `title`, description,
  JSON schema and `run(args)` using the app stores; tools are exposed by `src/agent/bridge.ts`.

**New test:**
- Co-locate in `__tests__/<name>.test.ts` next to the code. Node environment by default; add
  `// @vitest-environment jsdom` when the DOM is needed. Update goldens with `npx vitest run -u` only after review.

**New Rust engine (PineWASM migration):**
- Pure engine crate: `src-tauri/crates/pine/` (`src/lib.rs`, `src/parser/`, `src/vm/`, `src/strategy/`,
  `src/result.rs`), added to the workspace in `src-tauri/Cargo.toml`.
- Shared command bodies: `src-tauri/crates/core/src/commands/pine.rs` + `SERVED` names.
- Desktop wrappers: `src-tauri/src/commands/pine.rs` + `commands/mod.rs` + `specta_builder()`.
- Web routes: `src-tauri/crates/server/src/invoke.rs` `routes!(pine_compile, pine_run, pine_update, pine_backtest,
  pine_cancel, pine_diagnostics)`.
- Engine state: `app.manage(PineEngine::default())` in `run()` (mirror `AlertEngine` in `src-tauri/src/alerts.rs`).
- Events: add `PineProgress`/`PineDiagnosticsChanged` to `collect_events!`.
- TS host + adapter: `src/window/chart/indicators/pine-engine.ts` and `pine-result.ts`; swap imports in
  `user-scripts.ts`, `strategy-entries.ts`, `script-screener.ts`, `agent/tools.ts`.
- Do **not** change `indicator-layer.ts`, `style-outputs.ts`, `packed-points.ts` or the Strategy Tester; they are the
  compatibility contract.

**Files to remove when PineWASM lands:** `src/window/oakscript/{oakscript-worker,script-transform,live-script,engine-types}.ts`,
`src/backtester/{script-request}.ts`, the `BrokerEngine`/`runOakScriptStrategy`/`createStrategyRun` half of
`src/backtester/oakscript.ts`, and (if the library is ported) `study-calc.ts`/`study-worker-host.ts`.

## Special Directories

**`src/bindings.ts`**
- Purpose: typed command/event bridge generated by tauri-specta.
- Generated: Yes (debug build and `cargo test --lib export_bindings`).
- Committed: No (gitignored). The checked-in `src/__tests__/bindings-stub.ts` keeps vitest runnable on a fresh
  clone; `vitest.config.ts` aliases `../bindings` to it when the real file is absent.

**`src/backtester/__tests__/__snapshots__/golden/`**
- Purpose: 315 text snapshots pinning fills, sizes and statistics.
- Generated: Yes (`npx vitest run -u`), but reviewed before committing.
- Committed: Yes.

**`node_modules/oakscriptjs/skills/`, `node_modules/lightweight-charts-indicators/skills/`**
- Purpose: library-owned agent guides, bundled into MCP resources by `src/agent/guide.ts`.
- Generated: No (shipped by the packages).
- Committed: No.

**`plugins/`**
- Purpose: `PROTOCOL.md` (plugin API v12: JSON-RPC over stdio, `data.scripts` carries OakScript source) and
  `catalog.json`.
- Generated: No.
- Committed: Yes.

**`docs/` and `deploy/`**
- Purpose: the marketing/support site and the community deployment.
- Generated: `docs/` is hand-written static HTML; `deploy/community/site` is a build output.
- Committed: `docs/` yes; `deploy/community/site` is build output.

**`src-tauri/target/`, `dist/`, `dist-web/`, `.tmp/`**
- Purpose: build outputs, local research, screenshots and walk reports.
- Generated: Yes.
- Committed: No (`.tmp/` and build outputs are ignored).

**`.planning/`**
- Purpose: GSD plans, phase docs and this codebase map.
- Generated: No.
- Committed: Yes.

---

*Structure analysis: 2026-11-29*
