# The Pine engine

CandleCraft runs user scripts as **Pine Script v6**. The source is compiled and executed in Rust by PineWASM; it is
not translated to JavaScript and does not run in a browser worker. Built-in indicators are a separate JavaScript
library and keep their own study worker, so the two paths do not share an execution engine.

This page describes the crate boundary, the commands, how a chart gets bars into a run and results back out, the web
quotas, the legacy policy, how the engine is tested, and the known gaps.

## Where the pieces live

| Layer | File | Responsibility |
|---|---|---|
| PineWASM boundary | `src-tauri/crates/pine/src/lib.rs` | Re-exports the compiler API, converts app bars to Pine market data, and offers `compile_source`, `run_source` and `has_compile_errors`. No Tauri or HTTP types. |
| App-facing engine | `src-tauri/crates/core/src/pine.rs` | Wire DTOs, the compiled-program cache, the bar dataset cache, and the run/update/backtest entry points that desktop and web call. |
| Desktop commands | `src-tauri/src/commands/pine.rs` | Thin Tauri wrappers that move engine work to a blocking thread. |
| Command lists | `src-tauri/src/lib.rs`, `src-tauri/crates/core/src/commands.rs` | `specta_builder()` for bindings, `SERVED` for the web seam. |
| Web routes | `src-tauri/crates/server/src/invoke.rs` | `POST /api/invoke/<command>`, plus the web Pine quotas. |
| Window host | `src/window/pine/engine.ts` | Calls the commands, keeps dataset uploads and the last compiled surface, and turns failures into diagnostics. |
| Compile mapping | `src/window/pine/meta.ts` | Pine declarations to `ScriptCompiledMeta`. |
| Run mapping | `src/window/pine/result.ts` | Pine run lanes to `IndicatorResult`. |
| Strategy mapping | `src/window/pine/strategy.ts`, `src/backtester/pine-report.ts` | Pine strategy output to the Strategy Tester's `BacktestOutput` and `BacktestReport`. |
| Wire shapes | `src/window/pine/pine-wire.ts` | The subset of PineWASM output the frontend reads. |

The `candlecraft-pine` crate exists so the AGPL-3.0-only dependency is isolated from the rest of the workspace. Its
`Cargo.toml` pins PineWASM to
`eb388bd10dd96015f2109b7127d8a2999a482c3c`. The crate has no Tauri dependency, so its unit tests and the
`strategy_sources` test run without a window.

`candlecraft_core::pine` is the only layer that knows both the app's units and Pine's units:

- `PineBar.time` crosses the command boundary as `f64` **UNIX seconds** (Specta refuses `i64`); the crate converts
  it to `i64` seconds and the PineWASM boundary multiplies by 1000 because Pine reads milliseconds.
- `PineDiagnostic` positions are 1-based line and column, counted in characters so Monaco can place markers.
- `PineRunOutcome` is the typed seam result. The `_json` commands return the complete PineWASM `RunResult` (minus
  the opaque program) for the TypeScript mapping layer.

## Commands

Every command is registered in `specta_builder()` in `src-tauri/src/lib.rs` and generates `src/bindings.ts`.
Commands that the web build also serves appear in `SERVED` in `src-tauri/crates/core/src/commands.rs` and are routed
in `src-tauri/crates/server/src/invoke.rs`.

| Command | Result | Purpose |
|---|---|---|
| `pine_compile` | typed `PineCompiled` | Compile and cache a script; metadata plus diagnostics. |
| `pine_compile_json` | JSON string | Compile and return the full declaration surface for `src/window/pine/meta.ts`. |
| `pine_diagnostics` | `Vec<PineDiagnostic>` | Parse only, for the editor and agent syntax checks. |
| `pine_run` | typed `PineRunOutcome` | Run a script over bars for the seam tests. |
| `pine_run_json` | JSON string | Run for the chart adapter. |
| `pine_update` | typed `PineRunOutcome` | Live update path; currently a full run with a `full_run_reason`. |
| `pine_update_json` | JSON string | Live update for the chart adapter. |
| `pine_backtest` | typed `PineRunOutcome` | Run a `strategy()` script; the summary is in `strategy`. |
| `pine_backtest_json` | JSON string | Strategy run for the Strategy Tester adapter. |
| `pine_cancel` | `bool` | Cancellation entry point. It returns `false` today; see "Known gaps". |
| `pine_dataset_put` | `bool` | Upload a bar series once. Desktop only. |
| `pine_run_dataset_json` | JSON string | Run over a previously uploaded dataset. Desktop only. |
| `pine_update_dataset_json` | JSON string | Update over a dataset. Desktop only. |
| `pine_backtest_dataset_json` | JSON string | Backtest over a dataset. Desktop only. |
| `pine_session_open` | JSON string | Open a persistent PineWASM session over a dataset. Desktop only. |
| `pine_session_advance` | JSON string | Advance a session by the appended bar tail. Desktop only. |
| `pine_session_close` | `bool` | Drop a session and its VM state. Desktop only. |

The dataset and session commands are deliberately not in `SERVED`: a web visitor must send source and bars with
every request, and the web routes enforce that. `PineEngineHost` falls back to the raw `_json` commands when a
dataset or session binding is unavailable, which is the web path.

All engine calls run on a blocking thread in the desktop wrappers
(`tauri::async_runtime::spawn_blocking`), so the async runtime and the window stay responsive while Pine runs.

## Dataset and session flow

1. The editor or agent saves Pine source and calls `pine_compile_json`. `PineEngine` compiles it and stores the
   program in its per-process cache, keyed by script id. A run whose `source` differs from the cached source
   recompiles before running.
2. The chart adapter builds a stable dataset key with `pineDatasetKey` in `src/window/pine/engine.ts`: bar count,
   first and last bar, last close and volume, and an FNV-1a hash of sampled OHLCV. The same series always has the
   same key; a changed series gets a new one.
3. `PineEngineHost` uploads the series with `pine_dataset_put` once per key. Concurrent uploads for the same key
   share one promise, and a failed upload is retried by the next run.
4. `pine_run_dataset_json`, `pine_update_dataset_json` or `pine_backtest_dataset_json` then names the dataset
   instead of resending bars. The dataset cache keeps the newest eight series; storing an existing id refreshes it
   as newest, and a ninth id evicts the oldest.
5. If a dataset command is missing or its upload failed, the host sends bars with the raw `pine_run_json`,
   `pine_update_json` or `pine_backtest_json` command.
6. Live updates use a persistent PineWASM session when the host can keep one: `pine_session_open` runs the
   historical prefix once, and `pine_session_advance` sends only the bars appended since the last call. A session is
   identified by script id, source, input overrides and the series' first bar (`pineSessionKey`), so a changed
   script, setting or stream cannot advance stale VM state. When a session cannot be opened or continued — a
   strategy, changed source or inputs, an older binding, or a web build without the session routes — the update
   falls back to a full run and says why in `fullRunReason`. Consumers must read that field rather than assume a
   delta.

There is no worker, no per-run process and no generation handshake. The engine is a process-wide `PineEngine`
managed by Tauri (`app.manage` in `src-tauri/src/lib.rs`) and shared by the editor, every chart and the screener.
The same cache keeps up to eight live sessions, evicting the oldest, so a forgotten tab cannot hold VM state
forever. The web server has its own `PineGate`, which owns one engine and a run semaphore per server process.

## Result mapping

Compile output is mapped in `src/window/pine/meta.ts`:

- Inputs become `inputConfig` rows with the declaration id as both `id` and `name`.
- Plots, shapes/chars, arrows, candles/bars, fills and bar-color visuals become stable ids: `plot-<slot>`,
  `fill-<slot>`, `visual-<slot>`, `candle-<base>` and `bar-<base>`.
- Plot titles, styles, colours, line width and display flags are translated to the renderer's vocabulary.
- Strategy properties keep the snake_case `ScriptStrategyProperties` spelling the Strategy Tester already reads.
- The result is an `ScriptCompiledMeta`, persisted by the existing script store; the chart contract does not change.

Run output is mapped in `src/window/pine/result.ts`:

- Numeric plot lanes become `IndicatorResult.plots`; shape/char lanes become `markers`; arrow lanes become `arrows`;
  candle and bar lanes become `plotCandles` and `plotBars`; colour-only visuals become `bgColors` or `barColors`.
- Fills, lines, labels, boxes, polylines, line fills and tables are mapped to the existing drawing lanes. Drawing
  positions come from `xloc.bar_index` (resolved through the run's bars) or `xloc.bar_time` (divided by 1000).
- Chart points stay in **seconds**. Pine's internal milliseconds never reach `IndicatorResult`.
- A value typed as `bigint` in `src/window/pine/pine-wire.ts` is converted with `Number` in
  `src/window/pine/meta.ts` and `src/window/pine/result.ts`; the JSON transport itself carries no `bigint`.
- Logs, alerts, runtime errors and diagnostics travel beside the visual result in `PineMappedRun`.

Strategy output is mapped in `src/window/pine/strategy.ts` and `src/backtester/pine-report.ts`:

- `mapPineStrategy` turns PineWASM's strategy outcome into `BacktestReport` (trades, performance, equity, buy and
  hold, range, margin usage).
- `PineReportResult.limitations` carries stable codes for fields PineWASM does not publish yet
  (`no_filled_orders`, `open_position_not_reported`, `no_margin_usage_per_fill`,
  `entry_commission_not_split`, `properties_defaulted`, `max_runup_percent_derived`,
  `contracts_from_trades`). Interface text is added by the Strategy Tester, not by the pure mapper.
- Report times use milliseconds, matching `src/backtester/types.ts`; chart lanes remain seconds.

Rendering stays JavaScript. The `IndicatorRenderer` from `lightweight-charts-indicators` and the chart itself only
receive data from the adapters above; the Rust engine never draws.

## Web quotas

The web build executes Pine through the same `candlecraft_core::pine::PineEngine`, under a deliberately smaller
budget in `src-tauri/crates/server/src/invoke.rs`, because one public server shares one engine and a few blocking
threads between every visitor and PineWASM runs cannot be interrupted.

| Limit | Value | Failure |
|---|---|---|
| Pine source per compile/run request | 256 KiB | `400` with `pine_source_too_large` (over the cap) |
| Bars per run/update/backtest | 200,000 | `422` with `pine_too_many_bars` |
| Concurrent Pine runs per server | 2 | `503` with `pine_busy`, immediately, no queue |
| Invoke request body | 64 MiB | Axum rejects the request |

The web routes require `source` on every request (`pine_source_required`); they never let a request reuse a
program cached under another visitor's script id. Quotas are checked before the engine is touched, so a refusal
does not consume a run slot or engine time. The desktop app keeps the engine's own instruction, string, collection
and memory budgets and applies no web quotas.

## Legacy policy

Legacy JavaScript is archived read-only: it can be shown and exported, but it is not the language of new
or edited scripts and is never converted to Pine silently. The legacy JavaScript worker, editor engine, profiler, transforms
and strategy request plumbing are removed. A legacy script opens in the editor read-only with a migration banner
that exports it; no app path executes it. The archived JavaScript strategy bodies remain only in the Vitest golden
tests as the numeric oracle, and are not part of the app bundle.

`oakscriptjs` remains in the dependency tree only because `lightweight-charts-indicators` imports it; the built-in
indicator library is JavaScript and keeps its study worker. `npm run check:pine-editor` runs in CI and fails if
`oakscriptjs` is removed while the library still needs it. Plugin scripts declare their language (`lang`, Plugin
API 13 in `plugins/PROTOCOL.md`): `"pine"` runs on this engine, and `"javascript"` is the legacy read-only path. No
new plugin or user-script surface should be added on the JavaScript engine.

## Testing

Verification runs in GitHub Actions, not on a developer machine:

```bash
npm test
npx tsc --noEmit -p tsconfig.json
cd src-tauri && cargo test --workspace --lib
cd src-tauri && cargo test -p candlecraft-pine --test strategy_sources
```

- `cargo test --workspace --lib` covers the crate boundary and `candlecraft_core::pine`: compile/run, diagnostics
  with positions, input overrides, JSON serialization without `bigint`, dataset caching and eviction, and a dataset
  run reusing uploaded bars.
- `cargo test -p candlecraft-pine --test strategy_sources` embeds the same 50 `.pine` files the frontend bundles
  from `src/backtester/pine-scripts/` and asserts that each compiles, runs, and produces one finite equity sample
  per bar with a closed trade or an open position.
- `npm test` covers the window adapters, including `src/window/pine/` mapping tests and the Strategy Tester report
  adapter.
- Frontend tests live in `__tests__/` directories next to the code.

## Known gaps

- **`request.security` host lanes.** External symbols are host-lane based and only partially supported. The old
  missing-symbol retry protocol (load the symbol, rerun) has not been reimplemented as a Pine request loop, so a
  script that reads another symbol must be treated as a limitation, not as a supported data source.
- **No wall-clock cancellation.** PineWASM runs synchronously and cannot be interrupted from another thread.
  `pine_cancel` returns `false`; the VM's instruction, string, collection and memory budgets are the only guard.
  A runaway script stops on its budget, not on a user click, and a UI-side timeout cannot kill the Rust task.
- **JSON result transport is still being optimized.** The adapter path receives the whole run as one JSON string
  from the `_json` commands. There is no delta protocol, no columnar packing and no measured IPC budget yet, so a
  long run copies and parses the full lane set on every update. The typed commands exist for the seam and tests,
  but the chart path is JSON until the performance work lands.
- **Sessions cover indicators only.** PineWASM incremental sessions do not run strategies, so a strategy update
  falls back to a full run with an explicit reason. Sessions also require an uploaded dataset, which the web build
  does not serve yet.
- **Input coverage.** Overrides reach `int`, `float`, `bool` and `string` inputs. Source, colour, enum and time
  inputs keep their declared defaults, and study-on-study sources are not wired.
- **Strategy report fields.** The limitations listed in `src/backtester/pine-report.ts` (filled orders, open
  position, per-fill margin usage, split entry commission, defaulted properties, derived run-up, contracts from
  trades) are known and surfaced to the Strategy Tester rather than silently invented.
- **Web does not serve dataset or session commands.** The web route table has compile/run/update/backtest/cancel
  only; the window host falls back to sending bars with every request, which the 200,000-bar quota bounds.
