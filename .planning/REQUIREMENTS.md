# Requirements: CandleCraft PineWASM Migration

**Defined:** 2026-11-29
**Core Value:** A user can write Pine Script v6, run it as an indicator or a strategy, and get the same
chart/report experience the app already provides — while every shipped built-in indicator keeps working.

## v1 Requirements

### Engine

- [ ] **ENG-01**: A `candlecraft-pine` Rust crate compiles and runs Pine v6 through a pinned PineWASM revision.
- [ ] **ENG-02**: Engine API (compile/run/update/backtest) enforces work, memory and output budgets, returns
      structured diagnostics, and never crosses the JSON boundary with `bigint`.
- [ ] **ENG-03**: Pine commands are registered in `specta_builder()`, `SERVED`, and `crates/server/src/invoke.rs`,
      with generated bindings and parity tests.
- [ ] **ENG-04**: AGPL-3.0-only obligations are met: `THIRD_PARTY_LICENSES`/notices, corresponding-source offer, and
      an in-app licenses entry naming the pinned revision.

### Mapping

- [ ] **MAPPING-01**: Compile returns title, short title, overlay, inputs, plots, fills, shapes, arrows, colors,
      candles, strategy properties, alert conditions, drawing kinds and default inputs; persisted like today's
      compiled metadata.
- [ ] **MAPPING-02**: Run output maps to `IndicatorResult`: plots, fills, markers, arrows, background/bar colors,
      plot candles/bars, labels, lines, boxes, linefills, polylines, tables, logs, alerts and output values; chart
      times are UNIX seconds.
- [ ] **MAPPING-03**: Pine input manifests map to the app's `inputConfig` and overrides, including source inputs,
      study-on-study sources and `__properties`/`__style` strategy inputs.

### Indicators and Editor

- [ ] **IND-01**: Stored scripts have a `language` field (`pine` for new scripts), a Pine default template, and an
      explicit legacy-JavaScript policy that never converts source silently.
- [ ] **IND-02**: A Pine user indicator compiles, renders on the chart, updates live, and shows compile/runtime
      errors in the legend and script logs.
- [ ] **IND-03**: The Monaco editor uses a Pine language definition, shows compiler diagnostics with line/column,
      saves/compiles, and keeps the diff view.
- [ ] **IND-04**: Built-in "Source code" rows that are JavaScript-only are hidden or archived explicitly; the
      remaining view is honest about what it shows.

### Strategy Tester

- [ ] **STR-01**: PineWASM strategy output maps to `BacktestReport` (trades, filled orders, performance sides,
      equity, buy-and-hold, range, margin usage, elapsed time).
- [ ] **STR-02**: The Strategy Tester displays a Pine user strategy end to end: report, metrics, equity/margin
      charts, trades, streaks/returns, and CSV/XLSX export.
- [ ] **STR-03**: Pine strategies update on live chart bars; unsupported incremental state falls back to a full run
      with an explicit reason.
- [ ] **STR-04**: All 50 OakScript strategy bodies (23 built-in, 27 community) are converted to Pine and run through
      the Rust engine.
- [ ] **STR-05**: The 65 `port.*` golden snapshots stay unchanged; a separate Pine baseline covers the converted
      `builtin.*` and `script.*` strategies, reviewed per dataset.

### Surfaces

- [ ] **SURF-01**: The screener evaluates Pine scripts over its symbols and reports cell values, markers and errors.
- [ ] **SURF-02**: Indicator and strategy alerts evaluate Pine scripts and read their alert conditions/calls.
- [ ] **SURF-03**: The plugin script protocol carries Pine source (`lang: "pine"`); JavaScript plugin scripts are
      rejected with a clear error and remain exportable.
- [ ] **SURF-04**: MCP `list_scripts`/`read_script`/`write_script`/`compile` and guides speak Pine; diagnostics replace
      the Monaco JavaScript syntax lookup.

### Cleanup and Compatibility

- [ ] **CLEAN-01**: The OakScript user-script engine, worker, transforms, profiler, strategy adapter and request
      plumbing are removed; no user code executes as JavaScript.
- [ ] **CLEAN-02**: Legacy JavaScript scripts and sources are archived under a side folder (for example
      `legacy/oakscript/`) and remain exportable; no silent data loss.
- [ ] **CLEAN-03**: UI text and i18n are renamed from OakScript to Pine; `catalog.json` is re-extracted, obsolete keys
      pruned, and dictionaries updated.
- [ ] **CLEAN-04**: `oakscriptjs` remains installed only for `lightweight-charts-indicators` and its app-side study
      path; a CI guard fails if it is removed while the library still imports it.

### Operations

- [ ] **OPS-01**: The web build has a deliberate Pine execution policy (browser WASM or quota-limited server) with a
      test that proves it.
- [ ] **OPS-02**: Performance is bounded: compiled/session caches, delta payloads, measured IPC latency, and no user
      code on the UI thread.
- [ ] **OPS-03**: Untrusted Pine and plugin code runs under instruction, memory and output caps with safe failure
      (no chart-window crash).
- [ ] **OPS-04**: README, AGENTS.md, licensing and release notes reflect the new engine; `npm test`,
      `npx tsc --noEmit`, and `cargo test --workspace --lib` pass.

## v2 Requirements

Deferred; not in the current roadmap.

### Future

- **FUT-01**: Pine profiler with source-level timing (if PineWASM exposes stable spans).
- **FUT-02**: Automatic OakScript-to-Pine migration assistance.
- **FUT-03**: Converting selected library studies to Pine and running them in the Rust engine.

## Out of Scope

| Feature | Reason |
|---------|--------|
| Converting all `lightweight-charts-indicators` studies to Pine | ~1,900 JavaScript studies; separate project |
| Removing `oakscriptjs` entirely | Peer dependency of the indicator library; 1,699/1,834 chunks import it |
| Automatic JS→Pine conversion | APIs differ; silent conversion would corrupt scripts |
| Broker/order-execution changes | PineWASM's broker replaces only the backtest path |
| Mobile targets | Not part of this milestone |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| ENG-01 | Phase 1 | Pending |
| ENG-02 | Phase 1 | Pending |
| ENG-03 | Phase 1 | Pending |
| ENG-04 | Phase 1 | Pending |
| MAPPING-01 | Phase 2 | Pending |
| MAPPING-02 | Phase 2 | Pending |
| MAPPING-03 | Phase 2 | Pending |
| IND-01 | Phase 3 | Pending |
| IND-02 | Phase 3 | Pending |
| IND-03 | Phase 3 | Pending |
| IND-04 | Phase 3 | Pending |
| STR-01 | Phase 4 | Pending |
| STR-02 | Phase 4 | Pending |
| STR-03 | Phase 4 | Pending |
| STR-05 | Phase 4 | Pending |
| STR-04 | Phase 5 | Pending |
| SURF-01 | Phase 6 | Pending |
| SURF-02 | Phase 6 | Pending |
| SURF-03 | Phase 6 | Pending |
| SURF-04 | Phase 6 | Pending |
| CLEAN-01 | Phase 7 | Pending |
| CLEAN-02 | Phase 7 | Pending |
| CLEAN-03 | Phase 7 | Pending |
| CLEAN-04 | Phase 7 | Pending |
| OPS-01 | Phase 8 | Pending |
| OPS-02 | Phase 8 | Pending |
| OPS-03 | Phase 8 | Pending |
| OPS-04 | Phase 8 | Pending |

**Coverage:**
- v1 requirements: 28 total
- Mapped to phases: 28
- Unmapped: 0

---

*Requirements defined: 2026-11-29*
*Last updated: 2026-11-29 after codebase mapping and migration decisions*
