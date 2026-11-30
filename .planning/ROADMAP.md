# Roadmap: CandleCraft PineWASM Migration

## Overview

Replace the OakScript JavaScript user-script engine with PineWASM, a real Pine Script v6 compiler/runtime executed
in Rust. The work moves from the engine inward: prove the Rust crate and command seam, define the data-shape mapping,
switch user indicators and the editor, replace the Strategy Tester and convert all 50 script strategies to Pine,
move the remaining surfaces (screener, alerts, plugins, MCP), remove OakScript and archive legacy JavaScript, then
harden performance, security, the web build and licensing. The built-in indicator library stays on its JavaScript
worker throughout; `oakscriptjs` is retained for it and never removed.

## Phases

- [x] **Phase 1: Rust Pine foundation** — Pin PineWASM, build the engine crate and command seam, add AGPL artifacts.
- [x] **Phase 2: Data-shape mapping** — Compile metadata, run lanes and inputs map to the existing contracts.
- [x] **Phase 3: Pine indicators and editor** — Stored Pine scripts, chart rendering, live updates, Pine editor.
- [ ] **Phase 4: Strategy Tester on Pine** — Report adapter, live strategies, full Strategy Tester verification.
- [ ] **Phase 5: Convert the 50 strategies** — Move built-in and community strategy bodies from JS to Pine.
- [ ] **Phase 6: Remaining surfaces** — Screener, alerts, plugin scripts and MCP tools switch to Pine.
- [ ] **Phase 7: Remove OakScript, archive JS** — Delete the old engine, archive legacy sources, rename and translate.
- [ ] **Phase 8: Harden and release** — Web execution policy, performance, security quotas, docs and licensing.

## Phase Details

### Phase 1: Rust Pine foundation

**Goal**: A pinned PineWASM revision runs inside a new `candlecraft-pine` crate and is callable from the frontend
through desktop and web commands, with AGPL artifacts in place.
**Depends on**: Nothing (first phase).
**Requirements**: ENG-01, ENG-02, ENG-03, ENG-04.
**Success Criteria** (what must be TRUE):
  1. `cargo test --workspace --lib` builds the pinned PineWASM dependency and a test compiles/runs a Pine SMA.
  2. `pine_compile`, `pine_run`, `pine_update`, `pine_backtest`, `pine_cancel` and `pine_diagnostics` exist in the
     desktop command list, the `SERVED` list and the web routes, with generated bindings.
  3. A Pine compile error returns code, message and line/column; a run returns data without `bigint` JSON errors.
  4. A bounded run stops on its instruction/memory/output budget with a structured error.
  5. `THIRD_PARTY_LICENSES` (or equivalent) names the exact PineWASM revision and source offer; the app has a licenses
     entry and the repo documents the AGPL posture.
**Plans**: 3 plans

Plans:
- [ ] 01-01: Pin/vendor PineWASM, add `crates/pine`, license headers and notices.
- [ ] 01-02: Implement the pure Rust API with budgets, DTOs, diagnostics and parity tests.
- [ ] 01-03: Wire commands, bindings, `SERVED`, server routes and a frontend smoke call.

### Phase 2: Data-shape mapping

**Goal**: Pine compile/run results become the exact `OakCompiledMeta` and `IndicatorResult` shapes the chart already
consumes, so later phases only swap the engine behind the adapters.
**Depends on**: Phase 1.
**Requirements**: MAPPING-01, MAPPING-02, MAPPING-03.
**Success Criteria** (what must be TRUE):
  1. A sample Pine indicator compiles to persisted metadata with title, overlay, inputs and plots.
  2. Its run maps to `IndicatorResult` lanes: plots (time/value/color), fills, markers, arrows, bg/bar colors, candles,
     drawings, logs, alerts and output values, with chart times in seconds.
  3. Input overrides and source inputs reach the VM, including study-on-study sources and strategy property/style
     inputs.
  4. Snapshot tests cover every output family and a full `JSON.stringify` of a representative result.
**Plans**: 3 plans

Plans:
- [ ] 02-01: Compiled-metadata mapper and persisted shape.
- [ ] 02-02: Run-lane mapper to `IndicatorResult` with per-family snapshots.
- [ ] 02-03: Input/source/property mapping and diagnostic mapping.

### Phase 3: Pine indicators and editor

**Goal**: A user creates a Pine script, the editor compiles it, the chart renders it, and live updates and errors
behave as they do today.
**Depends on**: Phase 2.
**Requirements**: IND-01, IND-02, IND-03, IND-04.
**Success Criteria** (what must be TRUE):
  1. The script store has a `language` field, new scripts default to a Pine template, and legacy JS scripts are
     visible/exportable but not executed.
  2. Saving a Pine indicator renders it on the chart and it updates on live bars without blocking the UI.
  3. Monaco highlights Pine and shows compiler diagnostics at the right line/column; save/compile and diff work.
  4. Built-in source rows that are JavaScript-only are hidden or archived; no broken source view remains.
**Plans**: 4 plans

Plans:
- [ ] 03-01: Script store language field, Pine template and legacy policy.
- [ ] 03-02: Pine engine host and the user-indicator adapter.
- [ ] 03-03: Monaco Pine language, diagnostics and editor flow.
- [ ] 03-04: Built-in source policy and removal of JS-only editor paths (transform, import hints, profiler decision).

### Phase 4: Strategy Tester on Pine

**Goal**: A Pine `strategy()` script produces a complete `BacktestReport` and the Strategy Tester works exactly as it
does for the TypeScript ports, including live updates.
**Depends on**: Phase 3.
**Requirements**: STR-01, STR-02, STR-03, STR-05.
**Success Criteria** (what must be TRUE):
  1. A Pine strategy fills the report (trades, filled orders, performance, equity, buy-and-hold, range, margin usage).
  2. The Strategy Tester shows metrics, equity/margin charts, trades and exports CSV/XLSX from a Pine strategy.
  3. Live chart updates refresh the report or fall back to a full run with a visible reason.
  4. The `port.*` golden snapshots are unchanged; the Pine baseline scaffolding runs.
**Plans**: 4 plans

Plans:
- [ ] 04-01: Strategy-result adapter to `BacktestReport`.
- [ ] 04-02: User-strategy execute path and incremental/full-run sessions.
- [ ] 04-03: Strategy Tester end-to-end verification and exports.
- [ ] 04-04: Pine golden baseline and parity gates.

### Phase 5: Convert the 50 strategies

**Goal**: Every built-in and community strategy that was OakScript JavaScript is real Pine source running on the
Rust engine, with a reviewed numeric baseline.
**Depends on**: Phase 4.
**Requirements**: STR-04, STR-05.
**Success Criteria** (what must be TRUE):
  1. All 27 `src/backtester/scripts/*` bodies and 23 OakScript built-ins are Pine source and run through `pine_backtest`.
  2. The strategy catalog still lists the same names and inputs.
  3. Each dataset's Pine snapshot is reviewed; no unreviewed `-u` regeneration is accepted.
**Plans**: 3 plans

Plans:
- [ ] 05-01: Convert the 27 community scripts and register them as Pine resources.
- [ ] 05-02: Convert the 23 built-in strategies and remove their JS bodies.
- [ ] 05-03: Re-baseline, review per dataset, and retire the OakScript strategy runners.

### Phase 6: Remaining surfaces

**Goal**: The screener, alerts, plugin scripts and MCP agent all use the Pine engine, so no feature is left on
OakScript.
**Depends on**: Phase 3 (engine host) and Phase 4 (strategy path).
**Requirements**: SURF-01, SURF-02, SURF-03, SURF-04.
**Success Criteria** (what must be TRUE):
  1. A screener run evaluates a Pine script and returns cells/markers/errors.
  2. Indicator and strategy alerts fire from Pine conditions and calls.
  3. Plugin scripts declare `lang: "pine"` and run; JS plugin scripts are rejected with an export path.
  4. MCP can write/compile a Pine script and serve Pine guides and diagnostics.
**Plans**: 4 plans

Plans:
- [ ] 06-01: Screener Pine evaluation.
- [ ] 06-02: Alert studies and strategies on Pine.
- [ ] 06-03: Plugin protocol v13 (`lang`) and legacy rejection.
- [ ] 06-04: MCP Pine tools, guides and diagnostic lookup.

### Phase 7: Remove OakScript, archive JS

**Goal**: The old user-script engine is gone, legacy JavaScript is preserved off the runtime path, and the UI/i18n
speak Pine.
**Depends on**: Phase 5 and Phase 6.
**Requirements**: CLEAN-01, CLEAN-02, CLEAN-03, CLEAN-04.
**Success Criteria** (what must be TRUE):
  1. No user code path executes JavaScript; `oakscript-worker`, transforms, profiler and the strategy adapter are
     deleted, with no dead imports.
  2. Legacy JS scripts and JS-only sources are archived under a side folder and can be exported; a migration banner
     explains the change.
  3. The interface says Pine where it said OakScript; `catalog.json` is re-extracted, pruned and translated.
  4. `oakscriptjs` remains for the indicator library and a CI guard fails if it is removed while still imported.
**Plans**: 4 plans

Plans:
- [ ] 07-01: Delete the OakScript engine, worker, transforms, profiler and script-request plumbing.
- [ ] 07-02: Archive legacy JS and add the export/migration path.
- [ ] 07-03: Rename UI/i18n to Pine, re-extract and update dictionaries.
- [ ] 07-04: Dependency guard, architectural note and dead-code sweep.

### Phase 8: Harden and release

**Goal**: The Pine engine is safe, fast and shippable on desktop and web, with complete licensing and docs.
**Depends on**: Phase 7.
**Requirements**: OPS-01, OPS-02, OPS-03, OPS-04.
**Success Criteria** (what must be TRUE):
  1. The web build has a tested Pine execution policy (browser WASM or quota-limited server) and no silent degradation.
  2. Session/compile caches and delta payloads are measured; p95 live-update latency stays within the documented
     budget and the UI thread never runs Pine.
  3. Instruction/memory/output caps and safe-failure tests cover user and plugin scripts.
  4. README, AGENTS.md, licenses and release notes are updated; `npm test`, `npx tsc --noEmit`, and
     `cargo test --workspace --lib` pass.
**Plans**: 4 plans

Plans:
- [ ] 08-01: Web execution policy and tests.
- [ ] 08-02: Session/compile caches, IPC payloads and latency budgets.
- [ ] 08-03: Security caps, isolation and safe-failure tests.
- [ ] 08-04: Docs, licensing/release notes and final test matrix.

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Rust Pine foundation | 3/3 | Complete (CI 46248740225) | 2026-11-29 |
| 2. Data-shape mapping | 3/3 | Complete (CI 46252275965) | 2026-11-29 |
| 3. Pine indicators and editor | 4/4 | Complete (CI 46402598441) | 2026-11-30 |
| 4. Strategy Tester on Pine | 3/4 | In progress (sessions done) | - |
| 5. Convert the 50 strategies | 2/3 | In progress (50/50 converted; parity baseline pending) | - |
| 6. Remaining surfaces | 4/4 | Complete (CI 46273991527) | 2026-11-29 |
| 7. Remove OakScript, archive JS | 3/4 | In progress (engine/worker/profiler/request plumbing gone, static declarations, UI renamed; helper split and guard pending) | - |
| 8. Harden and release | 3/4 | In progress (web, datasets, sessions, docs) | - |

## Risk References

The migration risk register is in `.planning/codebase/CONCERNS.md` (R1–R14, TD-1–TD-7, SEC-1–SEC-5). Phase gates must
re-check: R1 (do not remove `oakscriptjs`), R2/ENG-04 (AGPL), R3/CLEAN-02 (legacy data), R4/STR-01 (broker report),
R5/OPS-03 (non-interruptible runs), R7/MAPPING-02 (visual lanes), R8 (request.security), R9 (bigint), R11/OPS-01
(web execution), R12/CLEAN-03 (editor/MCP/i18n).

---

*Roadmap created: 2026-11-29 after codebase mapping and migration decisions*
