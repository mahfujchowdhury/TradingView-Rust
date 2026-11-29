---
last_mapped_commit: c632299d19a5849bb2b13cef86e725b8157b8c9d
last_mapped_at: 2026-11-29
---
# Codebase Concerns

**Analysis Date:** 2026-11-29

**Scope:** full repository, with the OakScript (`oakscriptjs`) user-script engine → PineWASM (Rust/WASM Pine v6 compiler, `@aiedge/pinewasm` v26.1.0) migration as the primary concern.

**How to read severity:** `Critical` = blocks the migration or breaks a shipped feature; `High` = large rework or user-visible regression; `Medium` = contained rework or degraded UX; `Low` = cleanup.

**Two decisions that must stay separate.** The migration removes the **user-script engine** (user scripts, their worker, editor runtime, profiler, strategy execution of user scripts). It does **not** remove the `oakscriptjs` npm package: `lightweight-charts-indicators` imports it at runtime for 1,699 of its built-in study chunks, and CandleCraft itself imports it on the built-in indicator path (`src/window/chart/indicators/study-calc.ts:9-10`). Treat "drop `oakscriptjs` from `package.json`" and "stop running user scripts on OakScript" as unrelated changes with unrelated risk.

---

## Migration Risk Register

| ID | Risk | Impact | Mitigation | Phase | Severity |
|----|------|--------|------------|-------|----------|
| R1 | Removing `oakscriptjs` as a dependency to "finish" the migration | Built-in indicators and studies stop loading: 1,699 of 1,834 library loader chunks import `oakscriptjs`; `study-calc.ts` imports `setSourceResolver` and `MissingSymbolDataError` from it | Keep `oakscriptjs` (and the `package.json` `overrides` entry) until `lightweight-charts-indicators` stops needing it. Scope the removal to `src/window/oakscript/*` and user-script execution paths only | 1 | Critical |
| R2 | AGPL-3.0-only `@aiedge/pinewasm` linked into an MIT app | Distribution must carry AGPL notices and a source offer; the combined work's licensing posture changes; app stores/third-party redistribution review | Add `THIRD_PARTY_LICENSES`, an in-app "Open source licenses" page entry, a written source-offer for the PineWASM version, and a repository `LICENSE`/README note. Get the exact obligations reviewed before first release | 1 | Critical |
| R3 | Every stored artifact is JavaScript, not Pine | All user scripts (`ot:oakscript:script:*` in kv), plugin scripts (`data.scripts`), 28 built-in strategy scripts (`src/backtester/scripts/`) and 19 built-in strategy scripts (`src/backtester/builtins/`) fail to compile on a Pine-only engine | Decide storage policy: dual-engine read (keep OakScript for legacy), one-time conversion tool (unrealistic for arbitrary JS), or explicit "legacy scripts open read-only and cannot run". Add a stored `language` field to `OakScript` and migrate lazily | 2 | Critical |
| R4 | PineWASM's `strategy` report shape differs from `BacktestReport` and `Broker` | Strategy Tester (22 files, 569-line `metrics.ts`, equity/margin/returns charts, CSV/XLSX export) consumes `trades`, `filledOrders`, `performance`, `equity`, `buyHold`, `range`, `marginUsage`, `elapsedMs` | Build an adapter from PineWASM's broker output to `BacktestReport` in one module; port the broker semantics tests (`src/backtester/__tests__/broker.test.ts`, `decimal.test.ts`, `margin-used.test.ts`) onto the adapter | 3 | Critical |
| R5 | PineWASM runs synchronously and is not interruptible | Current cancellation/timeout model (`terminate()` the worker) disappears; a runaway script blocks a Rust thread, and repeated runs starve the async runtime | Run compile/run on a bounded blocking pool with per-run budgets (`RunOptions`), a hard wall-clock guard, a queue depth limit, and process-level isolation for untrusted scripts; never call it on the Tauri async runtime thread | 3 | Critical |
| R6 | `pinewasm_compiler` is `publish = false` | Cargo cannot fetch it from crates.io; builds depend on a git ref or vendored source, and ~18 crates compile natively | Pin and vendor the crate (or a git rev) with a checksum; add it to the workspace lock and CI cache; document the pin in `README.md`/`AGENTS.md` | 1 | High |
| R7 | PineWASM output is data-only for visuals; the app must render it | `bgcolor`/`barcolor`/`plotcandle`/`plotbar`, markers, arrows, shapes, labels/lines/boxes/tables currently arrive in shapes the chart layer already draws (`src/window/chart/indicators/style-outputs.ts`, `draw-window.ts`) | Write a PineWASM→`IndicatorResult` mapper for every output family and snapshot it; add parity tests against the current rendered outputs | 3 | High |
| R8 | `request.security` coverage is partial and host-lane based | Multi-symbol studies silently lose data; the current missing-symbol retry protocol (`symbol-requests.ts`, `error.missing`) has no PineWASM equivalent | Keep a host-lane request protocol: the VM returns requested symbols, the host loads them, and the run re-executes. Budget for explicit "unsupported security call" errors rather than silent `na` | 3 | High |
| R9 | Pine `bigint` (or i64) fields in Rust DTOs cannot cross `JSON.stringify`/Tauri IPC | Runtime crash or silent truncation when reporting, saving, or logging; `src/backtester/decimal.ts` already uses `bigint` internally but keeps DTOs numeric | Serialize i64 as string or number at the boundary; add a DTO test that runs `JSON.stringify` on a full report/visual payload | 3 | High |
| R10 | Async Rust IPC replaces structured-clone worker messages | Latency and payload regressions for every live tick; large Pine results (plots + drawings + logs) serialize through serde | Keep incremental sessions server-side, send deltas and packed columns (the existing `packed-points.ts`/`study-worker-types.ts` scheme), measure p50/p95 per tick | 4 | High |
| R11 | Web build loses client-side script execution | `crates/server` does not serve any script command (`SERVED` in `src-tauri/crates/core/src/commands.rs:26`), and the web build currently runs OakScript entirely in the browser | Either keep a browser path (WASM in a worker) or add server routes with strict quotas; do not expose unrestricted Pine execution on the public demo server | 5 | High |
| R12 | Editor/MCP/i18n are built around JavaScript | Monaco is configured for JS/TS with `oakscriptjs` typings, the profiler instruments JS with `acorn`, MCP guide resources are globbed from `node_modules/oakscriptjs/skills`, and 118 catalog strings live under `src/window/oakscript/` | Replace the JS language service with a Pine grammar + LSP/WASM diagnostics; retire `instrument.ts`; ship Pine guides as app resources; re-extract/re-translate the editor strings | 4 | High |
| R13 | Golden snapshots encode the current broker's exact fills | 315 snapshot files in `src/backtester/__tests__/__snapshots__/golden/` will change if the engine changes; the snapshots are the only regression net for strategy behaviour | Freeze the current snapshots as "OakScript baseline"; create a separate PineWASM baseline and require a reviewed diff per strategy | 3 | Medium |
| R14 | Cold start and per-run compile cost | First script use pays WASM/compiler init; user scripts compile often (save, generation bump after worker restart) | Warm the compiler at app start behind an idle task, cache compiled modules keyed by source hash, and expose a compile-cache metric | 4 | Medium |

---

## Tech Debt

### TD-1: `oakscriptjs` is a hard runtime dependency of the indicator library (dependency trap)

**Issue:** `package.json:37-40` pins the library's peer to the app's own copy:

```json
"overrides": {
  "lightweight-charts-indicators": {
    "oakscriptjs": "$oakscriptjs"
  }
}
```

`node_modules/lightweight-charts-indicators/package.json` declares `oakscriptjs` external in every esbuild target and lists `oakscript`, `pinescript` and `oakscript` keywords; its `dist/loader/chunks` are the per-study code-split modules. Measured in this checkout: **1,834 loader chunks, 1,699 importing `oakscriptjs`**, in forms such as `import { taStep, color } from "oakscriptjs"` and `import { ta, callsite, Series } from "oakscriptjs"`, across a **65.5 MB** `dist`. The built-in study path in CandleCraft also imports the package directly:

- `src/window/chart/indicators/study-calc.ts:9-10` — `setSourceResolver` from `oakscriptjs`, `MissingSymbolDataError` from `oakscriptjs/script`.
- `src/window/chart/indicators/user-scripts.ts:24` — `BUILTIN_SOURCES, externalSource`.
- `src/window/oakscript/oakscript-worker.ts:26-28` — `import * as oak from "oakscriptjs"`, `oakscriptjs/script`, and `lightweight-charts-indicators/helpers`.
- `src/backtester/oakscript.ts:34-52` — the whole `StrategyEngine` adapter.
- 96 files under `src/` import `oakscriptjs` or `oakscriptjs/script`.

**Files:** `package.json`, `node_modules/lightweight-charts-indicators/package.json`, `src/window/chart/indicators/study-calc.ts`, `src/window/chart/indicators/user-scripts.ts`, `src/backtester/oakscript.ts`.

**Impact:** A "remove the user-script engine" change that also removes the npm package silently breaks built-in indicators, the screener's study path, alerts on studies, the strategy ports and the Technical Ratings strategy. It also breaks `postinstall` assumptions in `scripts/patch-chart-library.mjs` if the resolved peer disappears.

**Fix approach:** Keep `oakscriptjs` and the override. Add an architectural note and a CI guard that fails if `oakscriptjs` is removed while `lightweight-charts-indicators` still imports it (scan `node_modules/.../dist/loader/chunks/*.js` for `from "oakscriptjs"`). Delete only the user-script modules and their imports.

### TD-2: Every shipped and stored script is JavaScript/OakScript, not Pine v6

**Issue:** PineWASM accepts Pine source only. Current artifacts:

- **User scripts** are stored as JS source in kv (`src/data/oakscript-store.ts`, `DEFAULT_TEMPLATE` uses `indicator(...)`, `ta.sma`, `plotshape`, `bgcolor`). The store has no language field.
- **Plugin scripts** arrive as JS source over `data.scripts` (`src/data/plugin-scripts.ts`; `STRATEGY_CALL = /^\s*strategy\s*\(/m` sniffs JS source). Protocol version 8 added them (`plugins/PROTOCOL.md:3`).
- **Built-in strategies** are JS bodies: 28 in `src/backtester/scripts/` and 19 in `src/backtester/builtins/` (both counted in this checkout).
- **Built-in indicator sources** opened in the editor come from `lightweight-charts-indicators/sources`, "plain JavaScript in the convention shape that the OakScript worker runs, importing `oakscriptjs`" (`src/window/oakscript/builtin-sources.ts:1-11`). `src/window/oakscript/__tests__/builtin-sources.test.ts` asserts a built-in's source runs as a user script and computes the same values.
- **14 TypeScript strategy ports** in `src/backtester/strategies/` are not Pine either (they are ports of Pine logic with `src/backtester/pine.ts`).

**Files:** `src/data/oakscript-store.ts`, `src/data/plugin-scripts.ts`, `plugins/PROTOCOL.md`, `src/backtester/scripts/`, `src/backtester/builtins/`, `src/backtester/strategies/`, `src/window/oakscript/builtin-sources.ts`.

**Impact:** A Pine-only engine has zero valid stored scripts at upgrade time. User trust breaks on first launch after update: every chart study, alert, screener row, strategy on a chart and plugin script fails to compile.

**Fix approach:** Pick one and document it:
1. **Dual-engine (recommended):** keep `oakscriptjs` as the legacy interpreter for stored JS scripts; PineWASM runs new Pine scripts. This preserves the internal dependency that must stay anyway (TD-1), so cost is mostly editor/routing, not a second compiler.
2. **Hard cut:** keep legacy scripts stored and visible but non-runnable, with a migration banner and export; add a `language: "javascript" | "pine"` field and do not attempt automatic conversion.

Either way, add the field now (`OakScript` type) and write a migration test that opens a pre-migration kv fixture.

### TD-3: MIT repository plus AGPL-3.0-only compiler

**Issue:** `package.json` declares `"license": "MIT"`, `LICENSE` is the MIT text (copyright 2026 CandleCraft contributors), and both `src-tauri/Cargo.toml` and the `crates/*` manifests declare `license = "MIT"`. The migration target, `@aiedge/pinewasm` v26.1.0, is **AGPL-3.0-only** (per the migration brief; the package is not yet present in `package-lock.json`, which contains only `oakscriptjs` 0.24.0, MIT).

**Files:** `LICENSE`, `package.json:5`, `src-tauri/Cargo.toml`, `src-tauri/crates/core/Cargo.toml`, `src-tauri/crates/server/Cargo.toml`, `README.md`.

**Impact:** AGPL is copyleft over the combined work and, for a network service (the web build in `crates/server`), over users interacting with it remotely. Shipping a desktop binary is distribution: it triggers source-availability obligations for the AGPL-covered portions. The public demo server (`deploy/`, `src-tauri/crates/server`) makes the network clause relevant if Pine execution is ever served.

**Fix approach:** Before first PineWASM release: add `THIRD_PARTY_LICENSES.md` (or `NOTICES`), an in-app licenses view, a source offer with the exact corresponding-source URL/tag, and a repository note that the combined distribution includes AGPL-3.0-only code. Keep the AGPL code in one clearly separated crate/module (`pine` engine crate) with its own SPDX headers. If the project intends to stay MIT-only, this migration cannot ship as-is.

### TD-4: Editor and built-in source paths duplicate the user-script runtime

**Issue:** The editor depends on the user-script worker for declarations, not just execution:

- `src/window/oakscript/engine.ts` — compile/run/backtest host, compile cache, profiler listeners, heavy-script measurements.
- `src/window/oakscript/oakscript-worker.ts` — blob-URL module loading, import rewriting, script-style wrapping, dry-run declaration, live runs.
- `src/window/oakscript/script-transform.ts` — `isConventionStyle`, `wrapScriptStyle`, `SCRIPT_LINE_OFFSET` (generated line N+1 holds user line N).
- `src/window/oakscript/builtin-sources.ts` — "a copy of a built-in is a stored script"; built-in source read-only view.
- `src/window/oakscript/OakScriptPanel.tsx` (39.7 KB) — save/compile, lint-like errors, profile mode, heavy-script banner, help links, diff view, detached editor.

**Impact:** Removing only the execution call leaves a large editor that cannot compile, cannot show metadata (title/inputs/plots), cannot test, and cannot open built-in sources. The built-in "Source code" feature currently *requires* the user-script module set.

**Fix approach:** Split "compile for metadata" from "run". Give PineWASM a compile-only command that returns declarations; reimplement `builtin-sources` as read-only Pine or hide it for JS-only studies. Keep the editor shell but swap the language service and diagnostics.

### TD-5: Synchronous `calculate()` is bridged with stale-while-revalidate

**Issue:** The chart layer calls `entry.calculate(bars, inputs, ctx)` synchronously (`src/window/chart/indicators/indicator-layer.ts:893`). Every user script and strategy goes through an async worker, so both adapters fake a sync result:

- `src/window/chart/indicators/user-scripts.ts:91-104` — staleness key from bar count/first/last time/close and `JSON.stringify(inputs)`.
- `src/window/chart/indicators/user-scripts.ts:230-260` — returns `PENDING_RESULT` or the last result, schedules the worker run, emits `OAKSCRIPT_UPDATED_EVENT`.
- `src/window/chart/indicators/strategy-entries.ts:112-150` — same pattern per chart + strategy, writes into `strategyTester.setRun`, emits `STRATEGY_UPDATED_EVENT`.

**Files:** `src/window/chart/indicators/indicator-layer.ts`, `src/window/chart/indicators/user-scripts.ts`, `src/window/chart/indicators/strategy-entries.ts`, `src/data/app-events.ts:116-120`.

**Impact:** Moving to async Rust IPC keeps this bridge but changes latency and ordering; a stale cache can be shown for longer, and a slow first run shows "pending" on every pane. The render path also snapshots bars (`bars.slice()` / mapped copies) on every key change, which is a per-tick allocation.

**Fix approach:** Keep the sync signature (do not rewrite the chart layer), but make the async backend return a monotonic result version and drop out-of-order replies explicitly. Measure "time to first result" separately from "live tick result" and set `RUN_TIMEOUT` budgets from that data.

### TD-6: Two worker protocols and a duplicated request shape

**Issue:** `src/backtester/worker-types.ts` and `src/window/oakscript/engine-types.ts` duplicate bars, live requests, missing-symbol errors and report payloads. `src/backtester/script-request.ts` exists only to run the same request in two different workers. `src/data/worker-start.ts` wraps both worker lifecycles with the same retry/load-failure logic.

**Impact:** A PineWASM bridge that adds a third protocol (Rust commands) triples the surface that must stay in sync; a change to bars/live/delta semantics must be made in all three.

**Fix approach:** Define one internal `ScriptJob` type (bars, inputs, symbol data, live cursor, output budget) and implement JS-worker and Rust-command transports behind it. Retire `engine-types.ts`/`worker-types.ts` duplication as part of the migration, not before.

### TD-7: The profiler is JavaScript-source instrumentation

**Issue:** `src/window/oakscript/profiler/instrument.ts` parses user JS with `acorn`, inserts per-statement timers into the source text, and guarantees "the code only gains text inside lines, never a line break" so error positions stay stable. `ProfileCollector` (`src/window/oakscript/profiler/collect.ts`) maps spans back to lines. The editor gutter (`ProfilerGutter.tsx`) and `OakScriptPanel.tsx` profile listeners consume this.

**Impact:** PineWASM cannot reuse any of it: Pine is compiled, not JS-parsed, and the VM's internal timing is not exposed as source spans. The feature silently disappears unless replaced.

**Fix approach:** Either expose PineWASM per-operation timings and map them to source positions if the compiler preserves spans, or replace "profiler mode" with coarse run/compile timings plus the heavy-script warning (`src/window/oakscript/heavy-script.ts` already works from wall-clock measurements and survives the migration).

---

## Known Bugs

No open, reproducible bug markers were found in the tree: a scan of `src/`, `src-tauri/` and `scripts/` for `TODO`, `FIXME`, `HACK`, `XXX` returned only an unrelated comment in `src/window/chart/crosshair-lock.ts:110`. The following are latent defects that the migration will expose or worsen:

### Latent: oversized payloads silently degrade the live path

- **Symptoms:** live script updates become slow or the study shows "pending" for seconds on long histories.
- **Files:** `src/window/chart/indicators/user-scripts.ts`, `src/backtester/live-runs.ts`, `src/window/chart/indicators/study-worker-types.ts`.
- **Trigger:** a script with many plots/drawings on a multi-thousand-bar history; every update currently goes through structured clone with delta encoding. PineWASM adds serde JSON plus a VM copy.
- **Workaround:** existing delta/packed-column path; keep it for the Rust bridge.

### Latent: result-shape heuristics are keyed on the string `time*`

- **Symptoms:** wrong bar times on daily/weekly/monthly charts if a PineWASM output uses a different time field name or nesting.
- **Files:** `src/backtester/oakscript.ts` (`restoreTimes`, `TIME_KEY = /^time\d*$/`, `withChartTimes`), `src/window/chart/indicators/indicator-layer.ts` (restores times for worker results).
- **Trigger:** any new output object containing a numeric `time`-like key that is not bar time, or a PineWASM shape with `time` in seconds rather than the app's units.
- **Workaround:** none today; the mapper must be explicit per output family, not heuristic.

### Latent: native `bigint` in a DTO breaks serialization

- **Symptoms:** `TypeError: Do not know how to serialize a BigInt` in the window, or a failed Tauri invoke.
- **Files:** `src/backtester/decimal.ts` (already uses `BigInt` internally), any future `serde` struct exposing `i64`/`u64` to the frontend, `src/bindings.ts` (generated).
- **Trigger:** a PineWASM trade/report/Fill DTO carrying an integer volume or timestamp as `i64`.
- **Workaround:** convert to `number` or `string` in the Rust command boundary; add a test that stringifies a representative response.

---

## Security Considerations

### SEC-1: Native execution of untrusted user and plugin code

**Risk:** Today user code runs in a Web Worker: it cannot touch the DOM, and a runaway loop is killed by `terminate()` (`src/window/oakscript/engine.ts:96-140`). PineWASM executes compiled Pine in-process in Rust; a compiler/runtime memory-safety bug becomes an app compromise, and a malicious script can exhaust memory or CPU on the main process.

**Files:** `src/window/oakscript/engine.ts`, `src/window/oakscript/oakscript-worker.ts`, `src/data/plugin-scripts.ts`, `src/data/community/` (shared scripts), `src/agent/tools.ts` (`write_script`).

**Current mitigation:** worker isolation, per-request deadlines, worker restart, bar-count/time budgets, and no filesystem/network handles exposed to the script API.

**Recommendations:** Run Pine in a dedicated process (or a worker-thread with wasm memory limits), cap instruction/step budgets, cap output size, cap concurrent runs, and never run plugin/community scripts without the same limits as user scripts. Add a "script execution failed safely" path that does not take down the chart window.

### SEC-2: AGPL source-offer and notice obligations

**Risk:** Shipping PineWASM without notices/source offer violates the license; an in-app "open source licenses" omission is the usual finding in store review.

**Files:** `LICENSE`, `README.md`, `src/window/header/app-settings/` (About/licenses UI), `docs/`.

**Current mitigation:** none for AGPL (only MIT text present).

**Recommendations:** see TD-3/R2. Include the exact upstream revision and corresponding-source instructions in the shipped About dialog and in `THIRD_PARTY_LICENSES.md`.

### SEC-3: Serving Pine execution from the web server

**Risk:** `crates/server` exposes `POST /api/invoke/<command>` (`src-tauri/crates/server/src/invoke.rs`) with rate limits for market data, but no script command exists (`SERVED` in `src-tauri/crates/core/src/commands.rs:26`). If Pine compile/run is added to make the web build work, the public demo becomes an arbitrary-code execution endpoint.

**Files:** `src-tauri/crates/server/src/invoke.rs`, `src-tauri/crates/core/src/commands.rs`, `vite.config.ts` (web shims), `deploy/`.

**Current mitigation:** the web build runs scripts client-side, so the server never executes user code.

**Recommendations:** Prefer browser-side WASM for the web build. If server execution is unavoidable, run it in a sandboxed worker with per-IP quotas, CPU/memory/time limits and no host filesystem/network, and keep the command out of `SERVED` until reviewed.

### SEC-4: Plugin and community scripts are trusted at load

**Risk:** Plugin scripts (`plugin:<plugin>:<id>`) are executed like user scripts and are only distinguished by a read-only flag; a compromised plugin ships executable code that runs on every chart where it is added.

**Files:** `src/data/plugin-scripts.ts`, `src/data/oakscript-store.ts` (`isPluginScriptId` bypasses save/delete), `plugins/PROTOCOL.md`.

**Current mitigation:** read-only in the editor; the same worker sandbox as user scripts.

**Recommendations:** Keep the sandbox or process isolation for plugin scripts, show the plugin as the author in the legend/settings, and require explicit user consent before a plugin script is added to a chart.

### SEC-5: Large or adversarial output from the VM

**Risk:** A script can produce huge arrays (drawings per bar, unlimited labels) and overflow memory or make IPC hang.

**Files:** `src/window/oakscript/engine-types.ts` (`drawingKinds`, results untyped), `src/window/chart/indicators/user-scripts.ts`, `src/backtester/oakscript.ts` (drawings restored/copied).

**Current mitigation:** `RUN_TIMEOUT_MS = 5_000` (`src/window/oakscript/engine.ts:33`) and `BACKTEST_TIMEOUT_MS = 20_000`, plus the worker terminate.

**Recommendations:** Enforce output caps (points per plot, total bytes) in the Rust bridge and fail the run with a clear error instead of serializing gigabytes. Add a regression test with a script that emits a large drawing set.

---

## Performance Bottlenecks

### PERF-1: Synchronous `calculate()` with async backing

**Problem:** The chart redraw path calls `calculate()` for every study on every render; user scripts and strategies return cached values and schedule work (`src/window/chart/indicators/user-scripts.ts:230-260`, `src/window/chart/indicators/strategy-entries.ts:112-150`). A Rust IPC backend adds a hop before the first result and before every live update.

**Cause:** The chart API is synchronous; the engine is asynchronous and, after migration, cross-process.

**Improvement path:** Keep the bridge, pre-warm compiled modules, return results keyed by a version, and coalesce ticks per study (the queued-run pattern already exists). Instrument "render → result" latency before and after the change.

### PERF-2: Structured clone/deltas replaced by JSON IPC

**Problem:** Today `postMessage` uses structured clone, typed arrays and a delta protocol (`src/window/chart/indicators/packed-points.ts`, `src/backtester/live-runs.ts`, `src/window/chart/indicators/study-worker-types.ts`). Tauri commands serialize through serde/JSON by default; `bigint` fails outright.

**Cause:** `src/bindings.ts` is generated from Rust/specta; command arguments and returns are JSON-shaped.

**Improvement path:** Measure payload sizes for a representative script (10 plots, 5,000 bars, drawings). Consider a binary/`Uint8Array` command or a long-lived channel for study updates, and always send deltas plus packed columns. Do not send bars on every tick.

### PERF-3: Per-run compile and cold start

**Problem:** Compilation happens on save and after every worker restart (`compiledGen` in `src/window/chart/indicators/user-scripts.ts:104-118`; `engine.ts` `generation`). PineWASM adds compiler initialization and a native build with ~18 crates; the first script in a session pays that cost.

**Cause:** No persistent compiled cache; the worker is disposable.

**Improvement path:** Cache compiled Pine modules by source hash in Rust across runs (with a memory cap), warm the compiler on app start, and show a one-time "preparing script engine" state rather than blocking the chart.

### PERF-4: Live updates send full symbol/intrabar data

**Problem:** Live requests carry `symbols` (other symbols' bars) and `intrabars` on each run (`src/backtester/worker-types.ts`, `src/window/oakscript/engine-types.ts`), with dedup only for bar magnifier via `sent` maps.

**Cause:** Request shape is stateless per run; the worker keeps bars but not arbitrary symbol series between reconnects.

**Improvement path:** Keep symbol series and intrabar series in a session cache on the Rust side keyed by `(runKey, series)`, and resend only when the chart reports a new revision. This is also the only way to keep `request.security` live updates cheap.

### PERF-5: Non-interruptible runs and timeout policy

**Problem:** The current watchdog terminates the worker at 5 s for a study run and 20 s for a backtest (`src/window/oakscript/engine.ts:30-35`, `src/backtester/client.ts:24`). PineWASM cannot be interrupted, so timeouts become budgets that the VM must honor, and a hung native call can hold a thread indefinitely.

**Cause:** Synchronous VM without cancellation points.

**Improvement path:** Wrap every call in a supervised blocking task with a hard outer guard; if the guard fires, terminate the whole engine process and rebuild the session. Keep the user-facing messages and heavy-script warning semantics (`src/window/oakscript/heavy-script.ts`).

### PERF-6: Web build delivery of a WASM compiler

**Problem:** The web build is a static `vite build --mode web` (`vite.config.ts`) whose scripts currently bundle `oakscriptjs` into a worker chunk. PineWASM adds a `.wasm` artifact and (if native) cannot run in the browser at all.

**Cause:** Rust commands are desktop-only; the web build uses `src/web` shims for Tauri APIs.

**Improvement path:** Decide per platform before building the bridge: desktop = Rust command; web = wasm-bindgen build in a worker, or no scripting in the web demo. Do not let the web path silently fall back to a degraded editor.

---

## Fragile Areas

### F-1: Worker lifecycle and the generation counter

**Files:** `src/window/oakscript/engine.ts:96-160`, `src/data/worker-start.ts`, `src/backtester/client.ts:60-95`.

**Why fragile:** Compiled scripts live only in the worker; `restart()` clears `sent`/`live` and increments `generation`, and every consumer (`compiledGen` maps in `user-scripts.ts` and `strategy-entries.ts`) must recompile. A missed invalidation shows a script that "does nothing" until the next render. A Rust backend needs an equivalent session/generation concept; getting it wrong causes stale results drawn on new bars.

**Safe modification:** Keep the invalidation in one place. Add a test that kills the backend mid-run and asserts every subscribed study recompiles and reruns exactly once.

**Test coverage:** `src/data/__tests__/worker-start.test.ts` covers retry/load failures; there is no test for the engine's generation/restart semantics.

### F-2: Blob-URL module rewriting and line-offset bookkeeping

**Files:** `src/window/oakscript/oakscript-worker.ts:52-105`, `src/window/oakscript/script-transform.ts`.

**Why fragile:** User source is rewritten to shim imports through `blob:` URLs, wrapped in `__run`, and error positions are recovered from blob stack frames minus `SCRIPT_LINE_OFFSET`. A change in either the import regex or the wrapper shifts every reported line/column. The profiler and `log.*` line resolver depend on the same invariant.

**Safe modification:** Pine has no JS imports, so the rewrite can go; the Pine compiler must supply (line, column) directly. Until then, do not touch `wrapScriptStyle`/`SCRIPT_LINE_OFFSET` without updating `src/window/oakscript/__tests__/diff-and-hints.test.ts` and the live-script tests.

**Test coverage:** `diff-and-hints.test.ts`, `live-script.test.ts`, `open-script-list.test.ts` — none of these exercise a real worker; they test pure transforms.

### F-3: Strategy broker mapping is deliberately partial

**Files:** `src/backtester/oakscript.ts:56-330`, `src/backtester/broker.ts`, `src/backtester/run.ts`.

**Why fragile:** `BrokerEngine` maps Pine order options to `Broker`, and explicitly throws for `strategy.exit(oca_name)`, `strategy.close(immediately = true)`, `max_intraday_loss`-style unsupported rules, and returns `undefined` for `max_drawdown`/`max_runup`/`margin_liquidation_price` during the run. Tests and golden snapshots encode this exact behavior. Switching to PineWASM's broker changes fills, sizing, margin and statistics at once.

**Safe modification:** Treat `Broker` as the contract. Write an adapter with an explicit "unsupported" list and tests copied from `broker.test.ts`, `margin-used.test.ts`, `risk-ratios.test.ts` and `decimal.test.ts`. Regenerate the 315 golden snapshots only after a reviewed diff.

**Test coverage:** Strong for the current broker (13 test files under `src/backtester/__tests__/`), none for PineWASM.

### F-4: Declaration dry run on zero bars

**Files:** `src/window/oakscript/oakscript-worker.ts:180-210`, `src/backtester/oakscript.ts` (`DECLARATION_CHART`, `declaredProperties`), `src/window/chart/indicators/strategy-entries.ts` (`scriptDeclaration`).

**Why fragile:** Metadata (title, inputs, plots, strategy properties) is discovered by executing the script on an empty bar set with a synthetic chart context. Scripts that read data at top level or call `request.security` need the sentinel symbol and `bars: () => [DECLARATION_BAR]`. PineWASM has no such dry-run convention; a Pine script's `indicator()`/`strategy()` declarations may require a different compile pass.

**Safe modification:** Make declaration a first-class compile output in the new bridge (compile returns metadata), and keep `DECLARATION_CHART` only for the legacy engine. Add a fixture set of scripts whose declarations depend on `syminfo.*`, sessions and `request.security`.

### F-5: `restoreTimes` / `withChartTimes` mutate arbitrary result graphs

**Files:** `src/backtester/oakscript.ts` (`restoreTimes`, `withChartTimes`, `TIME_KEY`), `src/window/chart/indicators/indicator-layer.ts:~900`.

**Why fragile:** The functions walk any object graph and rewrite every numeric key matching `/^time\d*$/`, with special handling for packed series and live-run sharing. Adding an output family (or a PineWASM field named `time`) changes behavior in a way no type checker catches. `withChartTimes` also shares point objects with the next update, so accidental mutation corrupts later results.

**Safe modification:** For PineWASM, emit times in the app's unit and convert at the mapper boundary, not by graph walking. If the walker stays, add a test fixture per output family (plot, candle, drawing, marker) that asserts only bar-time fields change.

### F-6: Monaco and agent guides glob `node_modules`

**Files:** `src/window/oakscript/monaco-setup.ts:22-42` (`import.meta.glob("../../../node_modules/oakscriptjs/dist/esm/**/*.d.ts")`, `checkJs: true`), `src/agent/guide.ts:76-79` (`import.meta.glob("../../node_modules/oakscriptjs/skills/**/*.md")`), `src/window/oakscript/help-links.ts:9` (`import oakscriptjs/package.json`).

**Why fragile:** These paths assume the package layout. Removing `oakscriptjs` (which TD-1 says not to do) breaks the build at import-analysis time; changing its version/layout breaks editor IntelliSense and the MCP guide resources with no runtime error. Pine editor support needs its own typings/grammar and shipped guide markdown.

**Safe modification:** Move editor language assets and agent guides into app-owned directories (`src/window/oakscript/pine/`, `docs/agent/`) so they survive the dependency. Add a build-time check that the globs are non-empty.

### F-7: Strategy/runtime caches are keyed by strings assembled ad hoc

**Files:** `src/window/chart/indicators/user-scripts.ts` (`stalenessKey`, `runKey`), `src/window/chart/indicators/strategy-entries.ts` (`rtKey`, `key`), `src/backtester/live-runs.ts` (`Recent` LRU of 64).

**Why fragile:** Keys include `JSON.stringify(chart)` and `JSON.stringify(inputs)`; property order changes produce a new key and a needless full rerun. `KEPT_RUNS = 64` and `STATES_KEPT = 48` silently evict long-idle studies, and eviction surfaces as a "resend" that is easy to mishandle. A Rust session cache will inherit these semantics.

**Safe modification:** Use canonical keys (sorted keys) and a single session table with explicit invalidation. Add tests for "same inputs, different key order → no rerun" and "evicted run → resend once".

### F-8: The editor and built-in source views assume JS

**Files:** `src/window/oakscript/OakScriptEditor.tsx` (Monaco `javascript` model, Ctrl+S/Ctrl+O), `src/window/oakscript/editor-state.ts`, `src/window/oakscript/open-script-list.ts`, `src/window/oakscript/__tests__/builtin-sources.test.ts`.

**Why fragile:** Save/compile is coupled to the JS language service; unsaved-model state is per script id; built-in sources are asserted to run as user scripts. Pine changes all three. Test fixtures are JS source strings.

**Safe modification:** Introduce a language descriptor (`id`, `monacoLanguage`, `compile`, `template`, `readOnlySource`) and make the editor, diff and built-in view language-agnostic. Migrate tests to fixtures per language.

---

## Scaling Limits

| Resource | Current capacity | Limit / where it breaks | Scaling path |
|----------|------------------|-------------------------|--------------|
| Indicator library loader | 1,834 chunks, 65.5 MB `dist`; 1,699 import `oakscriptjs` | Any attempt to prune `oakscriptjs` breaks most chunks; build/memory cost is already high | Keep the library as-is; do not bundle the whole `dist` into the Rust binary |
| Study states kept in the worker | `STATES_KEPT = 48` (`src/window/chart/indicators/study-calc.ts:50`) | More than 48 active studies silently evict state, forcing full recalculation | Session cache with explicit eviction and metrics; do not drop the newest |
| Live runs kept | `KEPT_RUNS = 64` (`src/backtester/live-runs.ts:35`) | Closed/forgotten charts push out active runs; a resend costs a full bar resend | Key by session id and release on chart close |
| Script run time | 5 s study / 20 s backtest / 10 s compile (`src/window/oakscript/engine.ts:30-35`, `src/backtester/client.ts:24`) | A long Pine history or heavy drawing set exceeds the budget; timeout kills the worker | `RunOptions` step/memory budgets; partial results or a clear "too heavy" error |
| Strategy golden net | 315 snapshot files | Every engine change requires a reviewed regeneration; unreviewed `-u` hides regressions | Split "OakScript baseline" and "PineWASM baseline"; require per-file approval in review |
| i18n catalog | 4,486 keys; 118 in `src/window/oakscript/`, 173 in `src/window/strategy-tester/`, 125 including agent files | New Pine editor strings multiply translation work; stale keys remain until `i18n:prune` | Re-extract after the editor swap, prune, and translate only the new/changed keys |
| Native build | PineWASM compiler plus ~18 crates (per migration target) | CI time and binary size; no crates.io availability (`publish = false`) | Vendor/pin, cache in CI, feature-gate the engine so the web build does not compile it |

---

## Dependencies at Risk

### DEP-1: `oakscriptjs` 0.24.0 (MIT) — cannot be removed yet

- **Risk:** The migration brief frames this as removable, but the indicator library and the built-in study path require it (TD-1). Its `skills/` directory also feeds MCP guide resources (`src/agent/guide.ts:77`) and `help-links.ts` imports its `package.json`.
- **Impact:** Removing it breaks built-in indicators, studies, MCP guides, the editor's type definitions and the release-notes link.
- **Migration plan:** Keep it as an internal dependency of `lightweight-charts-indicators` and the built-in study path. Remove only CandleCraft's *user-script* usage. Revisit when the indicator library drops the peer.

### DEP-2: `lightweight-charts-indicators` ^0.27.6 (MIT)

- **Risk:** Thousands of loader chunks, a large `dist`, and a hard `oakscriptjs` peer. Version bumps can change chunk hashes, source conventions and the `sources` entry used by the editor.
- **Impact:** Built-in studies, the screener, alerts, the Technical Ratings strategy and the built-in source view.
- **Migration plan:** Pin the version during the migration; run `npm test` and `npm run i18n:extract` after any bump; keep the `overrides` entry.

### DEP-3: `@aiedge/pinewasm` 26.1.0 (AGPL-3.0-only) / `pinewasm_compiler` (`publish = false`)

- **Risk:** Copyleft licensing, no crates.io distribution, native build cost, synchronous non-interruptible API, partial semantics (visuals, `request.security`, drawings, broker).
- **Impact:** Legal exposure, supply-chain reproducibility, runtime hangs, output regressions.
- **Migration plan:** Vendor a pinned revision, add SPDX headers and notices, isolate behind a trait (`PineEngine`) with a mock for tests, and treat every semantic gap as an explicit feature flag.

### DEP-4: `lightweight-charts-drawing` sibling checkout

- **Risk:** `vite.config.ts` reads `../lightweight-charts-drawing/src/core` and `src/runtime` from a sibling directory; `src/agent/guide.ts` globs its `skills/`. CI and new contributors need the sibling checkout.
- **Impact:** Build failure or missing agent guide resources if the sibling is absent.
- **Migration plan:** Not affected by PineWASM directly, but keep the checkout requirement documented and the guide glob optional.

### DEP-5: Tauri 2 / `tauri-specta` 2.0.0-rc.25 / `specta` 2.0.0-rc.25

- **Risk:** Release-candidate bindings generator; `src/bindings.ts` is generated and gitignored. Adding Pine commands means regenerating bindings and keeping the `SERVED` list in sync (`src-tauri/crates/core/src/commands.rs:26`).
- **Impact:** Type drift between Rust and TypeScript; web server route tests fail if `SERVED` and desktop registrations diverge.
- **Migration plan:** Add commands through `specta_builder()` (`src-tauri/src/lib.rs:27`), regenerate with `cargo test --lib export_bindings`, and add the names to `SERVED` only if the web build serves them (it should not, per SEC-3).

---

## Missing Critical Features (relative to the PineWASM target)

1. **Pine source storage and versioning.** No `language` field on `OakScript` (`src/data/oakscript-store.ts`), no migration path for kv-stored JS, no export.
2. **Pine editor language support.** No Pine grammar, no Pine diagnostics, no Pine typings; Monaco is hard-wired to JavaScript with `checkJs` (`src/window/oakscript/monaco-setup.ts`).
3. **Pine profiler.** The JS instrumentation (`src/window/oakscript/profiler/instrument.ts`) has no Pine equivalent.
4. **Pine script templates and built-in sources.** `DEFAULT_TEMPLATE` is JS; built-in sources are JS from the library (`src/window/oakscript/builtin-sources.ts`).
5. **Visual output mapping.** `bgcolor`/`barcolor`/`plotcandle`/`plotbar`, markers, arrows, shapes and drawings must be mapped to the app's rendered keys (`src/window/chart/indicators/style-outputs.ts`, `draw-window.ts`, `src/data/alert-outputs.ts`).
6. **`request.security` host lane.** The current retry protocol (`src/window/chart/indicators/symbol-requests.ts`, `error.missing` in `engine-types.ts`) must be reimplemented for the VM's request model.
7. **Broker/report adapter.** No mapping from PineWASM's broker to `BacktestReport` (`src/backtester/types.ts`) or to `strategyTester` states (`src/data/strategy-tester-store.ts`).
8. **Cancellation/supervision.** No process-level guard for a synchronous VM; the current guarantee is worker `terminate()`.
9. **Web execution story.** No server route and no browser wasm build (SEC-3/PERF-6).
10. **MCP parity.** `write_script`, `get_strategy_report`, script errors and guide resources (`src/agent/tools.ts:155-171`, `src/agent/guide.ts`) must speak Pine.
11. **Licensing artifacts.** No `THIRD_PARTY_LICENSES`/source offer (TD-3).

---

## Strategy Tester Coupling (what must be reworked)

The report contract is defined in `src/backtester/types.ts` (`BacktestReport`: `trades`, `filledOrders`, `performance`, `equity`, `buyHold`, `range`, `marginUsage`, `elapsedMs`) and produced by `backtestReport()` in `src/backtester/run.ts:215`. The Strategy Tester consumes it in 22 files under `src/window/strategy-tester/` (including `metrics.ts` at 569 lines, `EquityChart.tsx` 26 KB, `MarginChart.tsx` 25 KB, `xlsx-report.ts` 20 KB, `trades-csv.ts`).

Must be reworked or verified:

| Area | Files | What breaks with PineWASM's broker |
|------|-------|-------------------------------------|
| Registry/run orchestration | `src/window/chart/indicators/strategy-entries.ts` | `makeCalculate`, `userExecute`, `scriptStrategyEntry`, `strategyDefaults`, `hasHistoryTickOption`, `userStrategyLogs` all assume OakScript compile/backtest answers and `visuals` |
| Client/timeout | `src/backtester/client.ts` | `RUN_TIMEOUT_MS = 20_000`; `restart()` kills the worker; live resend protocol |
| Worker | `src/backtester/worker.ts` | `STRATEGIES`/`SCRIPT_STRATEGIES`/`BUILTIN_STRATEGIES` dispatch; `TECHNICAL_RATINGS_KEY` loads the library; `runScriptRequest` |
| Script request | `src/backtester/script-request.ts` | One request shape for two workers; `runOakScriptStrategy` |
| Live strategy | `src/backtester/live-runs.ts`, `src/backtester/oakscript.ts` (`createStrategyRun`, `BrokerEngine.save/restore`) | Incremental strategy state is OakScript-specific; PineWASM needs `IncrementalSession` semantics |
| Report state | `src/data/strategy-tester-store.ts` | `StrategyRunState`, per chart+key map, `STRATEGY_UPDATED_EVENT` |
| UI | `src/window/strategy-tester/*` (Metrics/Trades/Equity/Margin/Returns/Streaks/Periodical/ResultsByTime) | Field-by-field report assumptions; missing `max_drawdown`/`max_runup` during a run in the current broker |
| Export | `src/window/strategy-tester/trades-csv.ts`, `xlsx-report.ts` | Column shapes from `Trade`/`FilledOrder` |
| Golden net | `src/backtester/__tests__/golden.test.ts`, `__snapshots__/golden/` (315 files) | Exact fills/statistics pinned to the current broker |

Minimum rework: a `PineBacktestReport` adapter, an `IncrementalSession` wrapper that accepts the existing `LiveRequest`/`LiveReply` shape, a port of `Broker` semantics or an explicit "Pine broker is authoritative" decision, and a second golden baseline.

---

## Editor / MCP / i18n Coupling (what must be reworked)

| Surface | Files | Coupling |
|---------|-------|----------|
| Monaco | `src/window/oakscript/monaco-setup.ts` | `import.meta.glob("node_modules/oakscriptjs/**/*.d.ts")`, `checkJs: true`, `javascriptDefaults`, `oakscriptjs` path mapping |
| Editor host | `src/window/oakscript/OakScriptEditor.tsx`, `editor-state.ts`, `editor-settings.ts`, `EditorSettingsDialog.tsx` | JS model per script id, Ctrl+S compile, inlay hints from `import-hints.ts` |
| Panel | `src/window/oakscript/OakScriptPanel.tsx` (39.7 KB) | compile/save, errors, profiler, heavy-script banner, diff (`diff-decorations.ts`, `line-diff.ts`), detached window, help |
| Worker transform | `src/window/oakscript/script-transform.ts`, `import-hints.ts` | JS import rewriting, globals injection, line offsets |
| Profiler | `src/window/oakscript/profiler/*` (instrument 9.6 KB, gutter, rows, collect) | `acorn` parsing of JS; per-statement spans |
| Help/release notes | `src/window/oakscript/help-links.ts` | Imports `node_modules/oakscriptjs/package.json`; links to the oakscriptjs manual |
| Agent syntax | `src/agent/syntax.ts` | Uses Monaco's JS worker to locate a syntax error |
| Agent tools | `src/agent/tools.ts:155-171`, `src/agent/guide.ts:21-40,76-79` | `write_script` compiles via `getOakEngine()`; guide resources glob `oakscriptjs/skills/**/*.md`; instructions say "OakScript: JavaScript with a Pine Script v6 style API" |
| MCP resources | `src/agent/mcp.ts`, `guide.ts` (`libraryGuideResources`) | `candlecraft://guides/oakscriptjs/SKILL.md` and linked files |
| i18n | `src/i18n/catalog.json`, `src/i18n/tools/run-time-texts.ts`, `src/i18n/tools/sources.ts` | 118 catalog keys under `src/window/oakscript/` (125 including agent files; 173 under `src/window/strategy-tester/`); backtester is excluded from scanning (`sources.ts` `LEFT_OUT`) |
| Detached editor | `src/window/oakscript/detached-editor.ts`, `OakScriptWindow.tsx`, `src/index.tsx:47-50` | Cross-window event bus and a second page entry; language-agnostic but compile-linked |
| Tabs | `src/window/shell/tabs.ts:249-262`, `src/window/shell/app-tabs.ts:72-73` | Editor tab model and persistence |

---

## Test Coverage Gaps

| Untested area | What is not tested | Files | Risk | Priority |
|---------------|--------------------|-------|------|----------|
| Worker protocol end-to-end | Compile → run → live update → resend against a real worker; only pure transforms and adapters are tested | `src/window/oakscript/oakscript-worker.ts`, `src/window/oakscript/engine.ts` | A protocol regression ships silently | High |
| Engine restart/generation | Compile cache invalidation after a crash/timeout | `src/window/oakscript/engine.ts`, `user-scripts.ts`, `strategy-entries.ts` | Stale results or dead scripts after a watchdog kill | High |
| `strategy-entries.ts` | Registry entries, declaration caching, stale-while-revalidate, `STRATEGY_UPDATED_EVENT` | `src/window/chart/indicators/strategy-entries.ts` | Strategy Tester regressions during the broker swap | High |
| `user-scripts.ts` calculate bridge | Pending/error/queued behavior on live ticks | `src/window/chart/indicators/user-scripts.ts` | Studies stuck on "pending" | High |
| PineWASM bridge (new) | Compile/run/budget/`bigint`/output caps | not present | Runtime crashes and hangs | Critical (to add) |
| MCP script flow | `write_script` → compile → add → report | `src/agent/tools.ts`, `src/agent/__tests__/` (no `tools` test) | Agents get confusing errors during the transition | Medium |
| Editor i18n | The 118 editor strings in every language; pseudo-language walk | `src/i18n/*.json`, `scripts/i18n-walk.mjs` | Untranslated editor after the swap | Medium |
| Web build scripting | Web build has no script execution test | `src/web/__tests__/`, `vite.config.ts` | Silent loss of the feature in the browser | Medium |
| Golden snapshots for the new engine | No PineWASM baseline | `src/backtester/__tests__/__snapshots__/golden/` | Engine differences are invisible | High |
| Security limits | Memory/output caps, concurrent runs, plugin script trust | not present | DoS or app crash from one script | High |

Existing coverage that helps: 227 test files overall; strong backtester tests (`broker.test.ts`, `decimal.test.ts`, `margin-used.test.ts`, `risk-ratios.test.ts`, `oakscript.test.ts`, `pine.test.ts`, `live-strategy.test.ts`); strategy-tester math/formatting/export tests (`src/window/strategy-tester/__tests__/`); symbol-request and delta tests (`src/window/chart/indicators/__tests__/symbol-requests.test.ts`, `study-worker-delta.test.ts`).

---

## Recommended Migration Sequence

1. **Decide and document** (no code): keep `oakscriptjs`; dual-engine vs hard cut; AGPL acceptance and notice text; desktop-only vs web scripting. Write the decision in `docs/` and link it from `AGENTS.md`.
2. **Vendor and isolate** PineWASM behind a `PineEngine` trait in a new crate; pin the revision; add license headers and `THIRD_PARTY_LICENSES`.
3. **Storage migration**: add `language` to `OakScript`, read legacy JS, never convert silently; add fixtures and a first-run banner.
4. **Indicator path**: implement a compile-only metadata pass, the visual mapper, and the `request.security` host lane; keep the existing `IndicatorResult` contract.
5. **Strategy path**: adapter to `BacktestReport`, `IncrementalSession`, budgeted runs, and a second golden baseline; port broker semantics tests.
6. **Editor/MCP/i18n**: language descriptor, Pine grammar/diagnostics, guide resources moved in-tree, profiler decision, catalog re-extract and translation.
7. **Web and performance**: browser wasm or an explicit desktop-only decision; measure IPC latency/payloads; session cache and caps; load test with long histories and many studies.

---

*Concerns audit: 2026-11-29*
