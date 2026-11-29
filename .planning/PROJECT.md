# CandleCraft — PineWASM Engine Migration

## What This Is

CandleCraft is a free, open-source desktop charting and trading app: a SolidJS frontend on a Tauri 2 / Rust
backend, with a browser build served by `crates/server`. This milestone replaces its user-script engine — OakScript,
JavaScript with a Pine-like API (`oakscriptjs`) — with PineWASM, a real Pine Script v6 compiler and runtime that
executes in Rust. The chart, the editor, the strategy tester, the screener, alerts and the coding-agent tools keep
their existing contracts; only the language and the engine behind them change.

## Core Value

A user can write Pine Script v6, run it as an indicator or a strategy, and get the same chart/report experience the
app already provides — while every shipped built-in indicator keeps working.

## Requirements

### Validated

These exist and are relied upon; the migration must not regress them.

- ✓ Built-in indicators render from `lightweight-charts-indicators` (about 1,900 studies).
- ✓ Charts, drawings, layouts, watchlists, alerts, screener and the strategy tester work.
- ✓ Desktop (Tauri) and web (`crates/server`) builds share the Rust command seam.
- ✓ Persistence goes through `src/data/kv.ts`; scripts and layouts survive restarts.
- ✓ Interface text is translated through `src/i18n`; RTL is supported.
- ✓ The MCP coding-agent endpoint exposes chart and script tools.

### Active

- [ ] **ENG-01** — A `candlecraft-pine` Rust crate compiles and runs Pine v6 through a pinned PineWASM revision.
- [ ] **ENG-02** — The engine API is compile/run/update/backtest with explicit work/memory/output budgets and
      diagnostics; no `bigint` crosses the JSON boundary.
- [ ] **ENG-03** — Pine commands are available through the desktop and web command seam with generated bindings and
      parity tests.
- [ ] **ENG-04** — AGPL-3.0-only obligations are met: third-party notices, source offer, and an in-app licenses entry.
- [ ] **MAPPING-01** — Compile returns the declarative surface (title, overlay, inputs, plots, shapes, strategy
      properties, alerts, drawings) persisted like today's compiled metadata.
- [ ] **MAPPING-02** — Pine run output maps to the existing `IndicatorResult` lanes (plots, fills, markers, arrows,
      colors, candles, drawings, logs, alerts, output values) with chart times in seconds.
- [ ] **MAPPING-03** — Pine input declarations and overrides map to the app's input configuration, including source
      inputs and strategy property overrides.
- [ ] **IND-01** — Stored scripts carry a `language` field, default to a Pine template, and never convert legacy
      JavaScript silently.
- [ ] **IND-02** — Pine user indicators compile, render, update live, and report errors in the legend and console.
- [ ] **IND-03** — The editor speaks Pine: highlighting, compile diagnostics with line/column, save/compile, diff.
- [ ] **IND-04** — Built-in "Source code" rows that are JavaScript-only are hidden or archived explicitly; no dead
      view remains.
- [ ] **STR-01** — Pine strategy results map to `BacktestReport` (trades, filled orders, performance, equity,
      buy-and-hold, range, margin usage).
- [ ] **STR-02** — The Strategy Tester works end to end for Pine user strategies: report, metrics, equity/margin
      charts, trades and CSV/XLSX export.
- [ ] **STR-03** — Pine strategies update live on chart bars; an explicit full-run fallback replaces unsupported
      incremental state.
- [ ] **STR-04** — All 50 OakScript strategy bodies (23 built-in + 27 community) are converted to Pine and run
      through the engine.
- [ ] **STR-05** — `port.*` golden snapshots stay unchanged; a separate Pine baseline covers the converted strategies.
- [ ] **SURF-01** — The screener evaluates Pine scripts.
- [ ] **SURF-02** — Alerts on studies and strategies evaluate Pine scripts.
- [ ] **SURF-03** — The plugin script protocol carries Pine source (`lang: "pine"`); JavaScript scripts are rejected
      or archived.
- [ ] **SURF-04** — MCP tools and guides speak Pine: write/compile scripts, return diagnostics, serve Pine resources.
- [ ] **CLEAN-01** — The OakScript user-script engine, worker, transforms, profiler and strategy adapter are removed;
      no user code executes as JavaScript.
- [ ] **CLEAN-02** — Legacy JavaScript scripts are archived under a side folder and remain exportable; no silent data
      loss.
- [ ] **CLEAN-03** — UI text and i18n are renamed to Pine; catalog is re-extracted and dictionaries updated.
- [ ] **CLEAN-04** — `oakscriptjs` remains only for `lightweight-charts-indicators`, with a CI guard against removal.
- [ ] **OPS-01** — The web build has a deliberate Pine execution policy (browser WASM or quota-limited server) and a
      test.
- [ ] **OPS-02** — Performance is bounded: session cache, payload deltas, measured IPC latency, no UI-thread runs.
- [ ] **OPS-03** — Untrusted Pine and plugin code runs under instruction/memory/output caps with safe failure.
- [ ] **OPS-04** — README, AGENTS.md, licensing and release notes reflect the new engine; the full test matrix passes.

### Out of Scope

- Converting the ~1,900 built-in `lightweight-charts-indicators` studies to Pine — the library is JavaScript, is
  required at runtime, and stays on its own study worker (except where a user edits a script).
- Removing `oakscriptjs` from the repository — it is a peer dependency of the indicator library and 1,699 of 1,834
  loader chunks import it.
- Automatic JavaScript-to-Pine source conversion.
- Mobile targets and broker/order execution changes.

## Context

- The codebase map is in `.planning/codebase/` (STACK, ARCHITECTURE, STRUCTURE, CONVENTIONS, TESTING, INTEGRATIONS,
  CONCERNS). It records every OakScript seam and the target Rust command design.
- The current engine is a JS worker (`src/window/oakscript/engine.ts`, `oakscript-worker.ts`) with a 5 s study /
  20 s backtest watchdog; user scripts are JavaScript (`oakscriptjs/script`), not Pine source.
- PineWASM's npm package is `@aiedge/pinewasm` v26.1.0 (AGPL-3.0-only); its Rust crates are `publish = false`, so the
  engine is pinned as a git/vendored dependency and compiled natively.
- PineWASM returns data lanes, not rendered visuals; the app's `IndicatorRenderer` stays and the data is mapped to
  `IndicatorResult`.
- PineWASM has its own broker emulator; the app's `BacktestReport` is the compatibility contract.
- `request.security` for external symbols is host-lane based and partial; the current missing-symbol retry protocol
  must be reimplemented or surfaced as an explicit limitation.
- Tauri CSP is `null`, so a browser-WASM option is available if the web build needs it.

## Constraints

- **License**: PineWASM is AGPL-3.0-only. The user accepted it; notices, source offer and an in-app licenses entry
  are mandatory before release.
- **Engine location**: Pine compilation/execution runs in Rust ("full system communicate by Rust"), not in a browser
  worker, for the desktop app.
- **Rendering**: `lightweight-charts`/FerroChart and `IndicatorRenderer` are JavaScript and stay in the frontend.
- **Compatibility**: `IndicatorRegistryEntry`, `IndicatorResult`, `BacktestReport`, kv keys and app events are the
  contract; changing them cascades through dozens of files.
- **Provider rule**: never name market-data providers in code, docs or issues.
- **Dates**: user-facing dates are dd/mm/yyyy; use `src/i18n/format.ts`.
- **Persistence**: use `src/data/kv.ts`, never `localStorage`, for scripts and settings.
- **Tests**: `npm test`, `npx tsc --noEmit -p tsconfig.json`, and `cd src-tauri && cargo test --workspace --lib` must
  pass; golden snapshots are reviewed, never blindly regenerated.
- **Builds**: do not compile or run the test suite on the developer's PC. Verify Rust/TypeScript changes through
  GitHub Actions (`.github/workflows/ci.yml` already runs `cargo test --workspace --lib` on `windows-latest`).
  A local build may only be used with explicit permission.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Accept AGPL-3.0-only for PineWASM | The user chose PineWASM for real Pine v6 and WASM speed | — Pending |
| Execute Pine in Rust commands, not a JS worker | User requirement; native speed; instruction budgets; shared desktop/web seam | — Pending |
| Keep `oakscriptjs` for the indicator library | 1,699/1,834 study chunks import it; removing it breaks built-ins | — Pending |
| Keep the JS study worker for library studies | Their sources are JavaScript; converting ~1,900 studies is out of scope | — Pending |
| Archive legacy JS scripts, do not auto-convert | JS and Pine APIs differ; silent conversion would be wrong | — Pending |
| Convert all 50 OakScript strategy bodies to Pine | User wants one engine and the same strategy catalog | — Pending |
| Use PineWASM's broker and map to `BacktestReport` | PineWASM owns Pine strategy semantics; the app keeps its report/UI contract | — Pending |
| Keep `port.*` snapshots as the parity oracle | They prove the app broker and datasets did not move | — Pending |

---

*Last updated: 2026-11-29 after codebase mapping and migration decisions*
