---
last_mapped_commit: c632299d19a5849bb2b13cef86e725b8157b8c9d
last_mapped_at: 2026-11-29
---
# Testing Patterns

**Analysis Date:** 2026-11-29

## Test Framework

**Runner:**
- `vitest` `^5.0.4` (`package.json` devDependencies).
- Config: `vitest.config.ts`.
- Only one project, no workspace file.

```ts
// vitest.config.ts (essentials)
export default defineConfig({
  plugins: [indicatorManifest()],          // scripts/indicator-manifest-plugin.mjs
  resolve: { alias: [
    { find: /^lightweight-charts-drawing\/core/, replacement: join(drawing, "src", "core") },
    { find: /^lightweight-charts-drawing\/runtime/, replacement: join(drawing, "src", "runtime") },
    ...bindingsStub,                       // src/__tests__/bindings-stub.ts when src/bindings.ts is missing
  ]},
  test: {
    include: ["src/**/__tests__/**/*.test.ts"],
    environment: "node",
    testTimeout: 60_000,                   // the golden suite runs ~315 backtests
  },
});
```

Consequences that matter:

- **A test outside a `__tests__` folder is never collected.** A file named `foo.test.ts` next to `foo.ts` does not run.
- The environment is **node**. No test currently uses `// @vitest-environment jsdom`; Solid components are not rendered in tests. Logic is extracted into plain modules (`line-diff.ts`, `open-script-list.ts`, `metrics.ts`, `undo-history.ts`) and tested there. If you truly need the DOM, opt in with the per-file comment the config's header names — but prefer extracting the logic.
- The shared drawing core is read **from source** at `../lightweight-charts-drawing`, resolved by walking up to a sibling checkout; a worktree nested in another folder still finds it. Tests therefore need that sibling repo present.
- `src/bindings.ts` is generated and git-ignored. On a fresh clone, `src/__tests__/bindings-stub.ts` stands in for it, so `vi.mock("../bindings", …)` and imports both resolve.

**Assertion library:** vitest's built-in `expect` (jest-compatible). No `@testing-library`, no `chai`, no snapshot serializers beyond vitest file snapshots.

**Run commands:**

```bash
npm test                                      # vitest run, all suites
npm run test:watch                            # vitest in watch mode
npx vitest run src/backtester/__tests__/golden.test.ts          # one file
npx vitest run -u                              # rewrite golden file snapshots (review the diff!)
npx vitest run -t "live updates equal full runs"                # one test by name
npx tsc --noEmit -p tsconfig.json              # type check (the only static check)
cd src-tauri && cargo test --lib               # Rust unit tests + regenerate src/bindings.ts
cd src-tauri && cargo test --workspace --lib   # what CI runs (desktop + core + server)
cd src-tauri && cargo test --lib export_bindings
```

CI (`.github/workflows/ci.yml`) runs, in order: `npm ci`, `cargo test --workspace --lib`, `npx tsc --noEmit -p .`, `npm test`. A golden snapshot change that is not intended therefore fails CI on the test step; an un-regenerated `bindings.ts` fails the Rust or binding test.

**Coverage:** no coverage provider, threshold or report is configured. Coverage is not a gate.

## Test File Organization

**Location:** co-located `__tests__` folders, one per module family. There are **227 test files, ~20,900 lines**. Main locations:

```
src/backtester/__tests__/                 golden suite, engine/broker, synthetic data
src/backtester/broker/__tests__/
src/window/oakscript/__tests__/           editor, engine, live runs (6 files)
src/window/chart/__tests__/               chart logic (36 files)
src/window/chart/indicators/__tests__/    study pipeline (20 files)
src/data/**/__tests__/                    stores, alerts, screener, persistence (86 files)
src/i18n/__tests__/                       catalog, translator, scan, languages (10 files)
src/agent/__tests__/                      MCP + tool handlers (7 files)
src-tauri/**/…                            Rust: #[cfg(test)] mod tests at the bottom of each file
```

**Naming:** `<subject>.test.ts`, kebab-case, matching the module under test (`heavy-script.ts` → `heavy-script.test.ts`, `undo-history.ts` → `undo-dialog-steps.test.ts` for the behaviour-focused variant).

**Non-test helpers live in the same folder:**
- `src/backtester/__tests__/golden.ts` — summarizer, `num`, `hash`, `datasets()`, `describeError`.
- `src/backtester/__tests__/synthetic.ts` — deterministic OHLCV series.
- `src/backtester/__tests__/live-feed.ts` — the tick feed used by live-run tests.
- `src/__tests__/bindings-stub.ts` — generated-bindings fallback.

These are imported by several suites (`live-strategy.test.ts` imports `datasets` and `liveFeed`), so keep them engine-agnostic where possible. `golden.ts` currently is not: its `Dataset.chart` is typed as `ChartContext` from `oakscriptjs/script`.

## Test Structure

**Suite organization** (the dominant shape):

```ts
/**
 * One sentence: what this covers, and the issue number when there is one (#325).
 */
import { describe, expect, it } from "vitest";
import { diffLines, markedLines, revertHunk } from "../line-diff";
import { importHints } from "../import-hints";

const saved = ["a", "b", "c", "d", "e"].join("\n");

describe("diffLines", () => {
  it("finds nothing in the same text", () => {
    expect(diffLines(saved, saved)).toEqual([]);
  });
});
```

Conventions:

- `describe` names the function/module or the feature, and may carry the issue: `describe("readsVisibleRange (#410)")`, `describe("the English catalog (#288)")`, `describe("live strategy runs (#255)")`.
- `it` is a full sentence, often starting lowercase with the subject implied: `"finds a modified line"`, `"a strategy without strategy() gives no report"`, `"keeps the bars of the same day"`.
- Fixtures and builders sit above the first `describe`: `const bar = (i, low, high, …) => …`, `const log = (time, level, message) => …`, `const at = (iso) => Date.parse(iso)`.
- Assertions are value-based: `toEqual`, `toMatchObject`, `toHaveLength`, `toBeCloseTo(expected, 12)` for floats, `toBeNaN()` for `NaN`, `toContain`/`toMatch(/regex/)` for user-facing text and error messages.
- Comments inside tests explain the scenario or the arithmetic: `// alpha 2/3: 1.5, then 2/3 x 3 + 1/3 x 1.5 = 2.5` (`src/backtester/__tests__/pine.test.ts`).
- Table-driven `for` loops over data are used where the cases are homogeneous: golden snapshots, every built-in/script strategy, every language dictionary.

**Solid reactivity in tests:** wrap signal/store work in `createRoot`, and dispose at the end:

```ts
it("merges the keystrokes of one field", () =>
  createRoot((dispose) => {
    const h = createUndoHistory(() => {});
    h.commit(step(15, "s1:input:length"));
    h.commit(step(16, "s1:input:length"));
    expect(h.undoStack().length).toBe(1);
    dispose();
  }));
```

(`src/window/shell/__tests__/undo-dialog-steps.test.ts`.)

## Mocking

**Framework:** `vi` from vitest. `vi.mock` is used 137 times, `vi.hoisted` 58 times.

**Order matters, and tests rely on hoisting:**

```ts
import { describe, expect, it, vi } from "vitest";

// 1. State the mock factory reads must be created with vi.hoisted.
const kv = vi.hoisted(() => ({ store: new Map<string, string>() }));

// 2. The mock itself, factory only (no outer variables except hoisted ones).
vi.mock("../../../data/kv", () => ({
  getItem: (k: string) => kv.store.get(k) ?? null,
  setItem: (k: string, v: string) => void kv.store.set(k, v),
  removeItem: (k: string) => void kv.store.delete(k),
  onExternalChange: () => () => undefined,
}));

// 3. Import the code under test after the mocks — or with a dynamic import
//    when a mock must replace a module that has already been imported.
import { createScript, deleteScript } from "../../../data/oakscript-store";
```

(`src/window/oakscript/__tests__/builtin-sources.test.ts`, `open-script-list.test.ts`.)

**What to mock:**
- Persistence: always `src/data/kv` with an in-memory `Map`; never touch the real store.
- Data access: `src/data/datafeed` (`getTickerInfo`, `isLocalSymbol`), `src/data/session` (`cachedSymbolSessions`).
- Workers and the engine: `../oakscript/engine` (`OakEngineError`, `getOakEngine`), `../oakscript-worker?worker&url`, or a stubbed global `Worker` class that answers `postMessage` after `worker.delay` (`src/window/oakscript/__tests__/heavy-script.test.ts`).
- Libraries with side effects: `lightweight-charts-indicators/loader`, `src/components/Dialogs` (`showConfirm`), `src/data/app-events`.
- Browser globals: `vi.stubGlobal("window", new EventTarget())`, `vi.stubGlobal("localStorage", { … })`, `vi.stubGlobal("Worker", class {…})`.

**What not to mock:** the modules under test, `src/backtester/run.ts`/`broker.ts`, the indicator registry, or the drawing core. Round-trip through the real implementation is what these tests are for.

**Fake timers and async settlement:**

```ts
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

const done = engine.update("chart|study", "s1", bars(10));
await vi.advanceTimersByTimeAsync(4000);
await done;
```

For engines that answer in microtasks, tests drain with a fixed loop rather than a timer:

```ts
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  engine.pending.shift()?.(undefined);
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
```

(`src/window/chart/indicators/__tests__/user-scripts-series.test.ts`.)

**Crossing a worker boundary:** copy messages with `structuredClone`, exactly as `postMessage` would, so no live object is shared:

```ts
const out = updateLiveScript(worker, entry, structuredClone({ bars: sent.bars, inputs, chart, live: sent.live }));
const reply = structuredClone(out);
```

(`src/window/oakscript/__tests__/live-script.test.ts`.)

## Fixtures and Factories

- **Deterministic market data:** `src/backtester/__tests__/synthetic.ts` builds a seeded random walk (mulberry32 PRNG, Box–Muller normals) on a US-equity calendar (weekdays, fixed holidays, 09:30–16:00 New York across DST). Never use `Math.random()` or the wall clock in a test fixture; pass an explicit `time`/`now` (the log-filter tests do: `const now = Date.UTC(2026, 10, 13, 15, 31, 42)`).
- **Bars:** small local builders per suite, e.g. `const bar = (i, low, high, volume = 0, open = low, close = high): Bar => ({ time: 1_000 + i * 1800, … })`, `const bars = (rows) => rows.map(...)`.
- **Live feeds:** `liveFeed(bars, start, count)` returns the initial slice and then each new bar three times (open, mid, close) — the standard driver for "live equals full run" assertions.
- **Time zones:** helpers such as `localToUtc(NY, day, minutes)` and `Date.UTC(...)/1000`; never rely on the machine's zone.

## Golden Snapshots (`src/backtester/__tests__/__snapshots__/golden/`)

This is the regression net of the backtester and the main numerical contract of the script engine.

- **315 files:** 5 datasets × 63 strategies = 315, split per dataset into:
  - `builtin.*` — 23 files (OakScript built-in strategies, `src/backtester/builtins/`);
  - `script.*` — 27 files (OakScript community strategies, `src/backtester/scripts/`);
  - `port.*` — 13 files (hand-written TypeScript ports, `src/backtester/strategies/`).
- **Datasets** (`datasets()` in `golden.ts`): `daily`, `intraday-5m`, `penny`, `daily-costs`, `penny-costs`. The `-costs` variants re-run the same series with commission and slippage (`percent 0.1 + slippage 2`, and `cash_per_order 1 + slippage 1`).
- **Each file** starts with a header line `family/key on dataset: N bars, first T, last T`, then `summarize(report)`:
  - totals (`trades`, `filledOrders`, `marginCalls`, final/min equity);
  - orders by kind;
  - P&L, drawdown, run-up, buy-and-hold;
  - `all` / `long` / `short` side statistics at `num()` precision;
  - the **first 12 trades and orders in full**, then a cyrb53 digest line per block of 100 lines (`LISTED = 12`, `BLOCK = 100`).
- **`num(x)` prints 10 significant digits** (integers as-is), so last-bit float noise does not churn the files while any real change does. `hash()` is pure TypeScript (no `node:crypto`).
- **A stop** is recorded as a single line: `runtime error <code> at bar <n>` (`StrategyRuntimeError`) or `error <message>`; a script that never declared `strategy()` records `no report (the script did not run as a strategy)`.
- **Updating:** run `npx vitest run -u`, then review the diff. Because only 12 trades are printed and the rest are digests, a mid-run difference shows up as a digest change rather than a readable line. For a deliberate engine change (a PineWASM migration), temporarily raise `LISTED` in `golden.ts` to read more of the run, diff, then restore it before committing.
- **Timeout:** the whole suite is why `testTimeout` is 60 s. A single dataset × strategy run is fast; the loop over 315 is not.

## Rust Tests

- Located at the bottom of each file: `#[cfg(test)] mod tests { use super::*; … }`. About **287** `#[test]`/`#[tokio::test]` functions across `src-tauri/` and `crates/`.
- Naming: snake_case sentences describing behaviour — `parses_and_checks_the_file`, `custom_ids`, `pine_seeded_values`, `routes_are_the_served_commands`, `error_kinds_pick_the_status`, `served_commands_are_desktop_commands`.
- Assertions use plain `assert!`, `assert_eq!` and tuples for compact comparison: `assert_eq!((c.tickers.len(), c.sessions), (2, 3));`, `assert_eq!((r, g, l), (100.0, 1.0, 0.0));`.
- Helper builders live inside the module: `fn with_origin(o: &str) -> HeaderMap`, `fn file(...) -> …`, `fn series(...)`.
- Async tests use `#[tokio::test]`; live network probes are `#[ignore = "hits the real REST + WebSocket endpoints; run explicitly"]` and are run with `cargo test --lib live_entitlement_probe -- --nocapture --ignored` (`src-tauri/crates/core/src/data/provider/gateway.rs`).
- Cross-boundary contracts are enforced by tests:
  - `export_bindings` (`src-tauri/src/lib.rs`) **regenerates `../src/bindings.ts`** as a side effect of running tests. This is the documented way to refresh bindings.
  - `served_commands_are_desktop_commands` checks every core `SERVED` name appears in the generated bindings.
  - `routes_are_the_served_commands` (`src-tauri/crates/server/src/invoke.rs`) checks the HTTP routes equal `SERVED`.
  - `error_kinds_pick_the_status` pins the `Error` → HTTP status mapping.
- Rust tests never use the network unless `#[ignore]`d; fixtures are constructed inline or from files under the test module.

## i18n Tests

`src/i18n/__tests__/` is a self-checking system for the translation pipeline:

| File | What it pins |
|------|--------------|
| `catalog.test.ts` | Rebuilds the catalog from `src/` sources, built-in study texts and `RUN_TIME_TEXTS`, and requires it to equal `src/i18n/catalog.json` (plus: no interface text joined from words and values). |
| `scan.test.ts` | The extractor's rules: JSX text and `title`/`placeholder`, expressions that display vs compare, text fields of objects, variable names holding text, `translate`/`translateAs`/`translateWith`/`translatePlural` call sites, `data-i18n-sense`, URLs, joined-text detection. |
| `translator.test.ts` | `translate`, `lookUp`, senses (`"Post\|action"`), `translateWith` values, `translatePlural`, endings (`…`, `...`, `:`), URL passthrough. |
| `catalog.test.ts` (dictionaries block) | Per language: no missing entries (unless `partial`), no obsolete entries, `{0}` values preserved, the sense word present, plural categories of `Intl.PluralRules`, glossary terms translated. |
| `pseudo.test.ts`, `pseudo-rtl.test.ts` | Pseudo-languages accent/lengthen/wrap every catalog text, keep values, and produce RTL order. |
| `format.test.ts`, `es-de-ja.test.ts`, `french.test.ts`, `drawing-labels.test.ts` | Language-specific numbers, dates, durations, price fields, drawing labels and sense words. |

Practical rules that fall out of these tests:

- Write interface text whole and pass values through `translateWith` / `translatePlural`; a concatenation fails `catalog.test.ts` with a file and line.
- After changing any user-visible English text or adding a text, run `npm run i18n:extract`, commit `src/i18n/catalog.json`, and update each dictionary (`npm run i18n:missing -- <lang>`, then `npm run i18n:merge -- <lang> <file>`). `npm run i18n:prune` removes entries whose source text disappeared.
- A text written by a library or held in a tuple goes into `src/i18n/tools/run-time-texts.ts` under a group that names its source.
- The dev pseudo-language and `npm run i18n:walk -- 9231` are the end-to-end check; output goes to `.tmp/i18n-walk/` (not committed).

## Test Types

**Unit tests (the overwhelming majority):** pure functions and stores in the node environment, with data dependencies mocked at the module seam.

**Integration-style tests (in-process):** the backtester golden suite runs the real broker, real strategy sources, real report code; `live-strategy.test.ts` and `live-script.test.ts` run the real incremental engine against full runs.

**End-to-end:** none in this repo's test config. The i18n screen walk (`npm run i18n:walk`) and the Playwright-style tooling under `scripts/` are manual/dev harnesses, not part of `npm test`.

**Rust:** unit tests next to the code; `#[ignore]`d live probes for provider endpoints.

## Common Patterns

**Error testing:**

```ts
expect(() => runOakScriptStrategy(body2, bars)).toThrow(/immediately/);
const full = (() => { try { return run(...); } catch (e) { return e as Error; } })();
if (full instanceof Error) expect(() => run.update(feed, opts)).toThrow(full.message);
```

**Equality across a boundary:**

```ts
expect({ ...out.report!, elapsedMs: 0 }).toEqual(structuredClone({ ...full.report!, elapsedMs: 0 }));
```

Run time is normalised away (`elapsedMs: 0`); everything else must match exactly.

**Progress/count assertions:** a live test asserts that the fast path was actually taken, not merely that results match: `expect(resumed).toBeGreaterThan(80)`, `expect(got.sent).toBeLessThanOrEqual(2)`, `expect(got.delta).toBe(true)`.

**NaN and floats:** `toBeNaN()` for `NaN` slots, `toBeCloseTo(value, 10..12)` for computed floats, exact strings only through `num()` (10 significant digits).

**File snapshots:** `await expect(text).toMatchFileSnapshot(path)`; vitest compares the file verbatim, so a trailing newline is part of the contract.

---

## OakScript → PineWASM Migration: Tests, Snapshots and Catalog Entries to Rewrite

The repository is migrating the user-script engine from `oakscriptjs` (JavaScript, `oakscriptjs/script` API) to PineWASM (Rust). The following tests and fixtures **encode OakScript behaviour**; they will fail or become meaningless when the engine changes. Everything else (the broker, the TypeScript ports, the indicator library, most stores) is engine-independent.

### Golden snapshots — the largest rewrite

- **`src/backtester/__tests__/golden.test.ts`** — calls `runOakScriptStrategy(s.body, …)` for `BUILTIN_STRATEGIES` and `SCRIPT_STRATEGIES`; this is 50 of the 63 strategies per dataset.
- **`src/backtester/__tests__/golden.ts`** — imports `ChartContext` from `oakscriptjs/script` for `Dataset.chart` (timeframe, zone, session, tickerid, tick), so the dataset definitions and the type must move with the engine.
- **Snapshot files** — 115 `builtin.*` + 135 `script.*` = **250 of the 315 files** encode OakScript order semantics:
  - `entry`/`exit` signal names and fill order (`"Long"`, `"Short"`);
  - `"Margin call"` order ids and the counts in `orders by kind`;
  - `calc_on_order_fills` / `calc_on_every_history_tick` results;
  - `StrategyRuntimeError` codes and bar numbers for invalid scripts.

  The 65 `port.*` files (13 per dataset) are produced by `runBacktest` on hand-written TypeScript (`src/backtester/strategies/`), not by the script engine, and are the parity oracle that should **not** change.

  Rewrite plan: keep `summarize`, `num`, `hash`, the dataset names and the file naming; replace the runner with the PineWASM entry point; regenerate `script.*`/`builtin.*` once and diff dataset by dataset. Raise `LISTED` temporarily to read the runs, then restore it. Expect every `marginCalls`, `orders by kind` and digest line to change if PineWASM's order timing differs at all.

### Engine-level suites

| File | What encodes OakScript | Rewrite |
|------|------------------------|---------|
| `src/backtester/__tests__/oakscript.test.ts` | Imports `oakscriptjs/script` (`strategy`, `close`). Tests `brokerProperties` (Pine property names → broker), `calc_on_order_fills` / `calc_on_every_history_tick` intrabar semantics, `symbolOf`, `chartWithSymbols`, `scriptBars` daily restamping, `restoreTimes`, `runOakScriptStrategy` equivalence with the TS broker API, `DECLARATION_CHART` + `executeScript`. | Keep the behaviours that belong to the app layer (`scriptBars`, `restoreTimes`, `brokerProperties` if PineWASM still exposes Pine names); replace the runtime calls, the script bodies and the "same trades as the TypeScript API" assertion. `strategy.close(immediately)` being unsupported is a broker fact and should stay a test. |
| `src/backtester/__tests__/live-strategy.test.ts` | `BrokerEngine.save()/restore()`, `createStrategyRun`, `run.update(feed, opts)`, `live.script.incremental`, `resumed > 80`, and equality with full runs for every built-in and script strategy. | `BrokerEngine` save/restore is engine-agnostic and survives. The incremental-resume contract belongs to oakscriptjs (`KeptRuns`); PineWASM must either provide an equivalent or the suite becomes full-run-only and the `incremental`/`resumed` assertions are dropped. |
| `src/window/oakscript/__tests__/live-script.test.ts` | The host/worker protocol: `Compiled` (a `kind` of `convention` or `script`), `updateLiveScript`, `KeptRuns`/`SentRuns`, `fullRunReason` texts (`/count outside it/`, `/calculate\(\)/`), `restamp` for daily bars, result deltas, `structuredClone` messages. | Rewrite against the PineWASM worker boundary. `convention` modules (`calculate()` from lightweight-charts-indicators) may remain as a separate path — decide whether the indicator library still ships JS studies and keep a test for each path. |
| `src/window/oakscript/__tests__/visible-range.test.ts` | `readsVisibleRange` over OakScript source (`chart.right_visible_bar_time`, `visibleRangeOf`) and `createScriptRun` from `oakscriptjs/script`. | Keep the transform test if `chart.*_visible_bar_time` stays in the PineWASM language; otherwise move the flag to the new compile metadata and test that. |
| `src/window/oakscript/__tests__/heavy-script.test.ts` | Mocks `../oakscript-worker?worker&url` and the worker protocol (`{ id, type, ok, result, live }`), uses `OakEngine`, `RUN_TIMEOUT_MS`, and `fullRunReason = "request.security"` to decide what counts as a full calculation. | The warning UI (`isHeavy`, `limitSeconds`, `wasClosed`) is engine-independent. Re-point the mock at the PineWASM worker's message shape and its full-run reason. |
| `src/window/oakscript/__tests__/builtin-sources.test.ts` | Imports `oakscriptjs` and `lightweight-charts-indicators/helpers`, builds `data:` module shims with the same `rewriteImports` as `oakscript-worker.ts`, and asserts a built-in's source computes the same plots as its library entry. | Rewrite the module set: PineWASM will not serve `oakscriptjs`; decide whether built-in `calculate()` sources remain (indicator library) or become Pine sources. The "Source code…" menu-row and `builtinWithSource`/`sourceUnavailable` tests survive. |
| `src/window/oakscript/__tests__/diff-and-hints.test.ts` | `importHints` reads `node_modules/oakscriptjs/package.json` for the version and the served-module allow-list; the editor hints only for `oakscriptjs`, `oakscriptjs/script`, `lightweight-charts-indicators/helpers` (`src/window/oakscript/import-hints.ts`). | Diff/view logic (`diffLines`, `markedLines`, `revertHunk`) is engine-independent. Update `SERVED` in `import-hints.ts`, the package read and this test's expectations to the PineWASM modules. |
| `src/window/oakscript/__tests__/open-script-list.test.ts` | Mostly UI sorting/filtering, but `saveCompiledMeta(two.id, { strategy: {} })` pins the compiled-metadata shape produced by the OakScript engine (`OakCompiledMeta`). | Keep the list tests; update the meta literal to the PineWASM compiled metadata. |

### Indicator-pipeline tests coupled to the script engine

| File | Coupling | Action |
|------|----------|--------|
| `src/window/chart/indicators/__tests__/user-scripts-series.test.ts` | Mocks `../../../oakscript/engine` (`OakEngineError`, `getOakEngine().compile/update/generation`) and drives `getUserIndicatorEntry`. | Re-point the mock at the PineWASM engine interface; keep the "result kept only for the same series" behaviour. |
| `src/window/chart/indicators/__tests__/symbol-requests.test.ts` | Same engine mock plus `oakscript-store`; drives `getUserIndicatorEntry` and `OtherSymbolBars`. | Same: swap the engine mock. |
| `src/window/chart/indicators/__tests__/other-symbols-forming.test.ts` | `vi.mock("../../../../backtester/oakscript", () => ({ scriptBars: (b) => b }))`. | Survives if `scriptBars` stays as the app-level daily restamper; otherwise mock the new module. |
| `src/window/chart/indicators/__tests__/script-events.test.ts` | `scriptEvents` maps chart events into the script's `dividends`/`splits`/`earnings` shape (OakScript `syminfo` events). | Keep if PineWASM keeps the same fields; otherwise update the mapping and the test. |
| `src/window/chart/indicators/__tests__/script-symbol-fields.test.ts` | `scriptSymbolFields` builds the `syminfo` object (`description`, `country`, `sector`, `employees`, `expirationDate`, …). | Keep the field names Pine exposes; update the values/labels that came from the OakScript layer. |
| `src/window/chart/indicators/__tests__/study-calc.test.ts` | `import type { Bar } from "oakscriptjs"` only; mocks `lightweight-charts-indicators/loader`. | Type-only: swap the `Bar` type. The delta/keep behaviour is engine-independent. |
| `src/window/chart/indicators/__tests__/study-worker-delta.test.ts` | Generic `encodeDelta`/`applyDelta` protocol for study results. | Survives as long as the new worker reuses the delta protocol. |
| `src/window/chart/indicators/__tests__/registry-lazy.test.ts` | The indicator library's registry, not the script engine. | Survives. |
| `src/window/chart/indicators/__tests__/style-outputs.test.ts`, `study-scales.test.ts`, `settings-undo-text.test.ts` | No OakScript imports; Pine plot-style names appear as string constants only. | Survive; check enum-like strings if PineWASM renames styles. |

### Data / session / logs tests with runtime imports

| File | Coupling | Action |
|------|----------|--------|
| `src/data/__tests__/local-series.test.ts` | Imports `barmerge, close, executeScript, request` from `oakscriptjs/script` — the declaration/`request.security` path. | Rewrite the script bodies and the declaration assertions against PineWASM. |
| `src/data/session/__tests__/symbol-sessions.test.ts` | Imports `periodClose, periodTime, tradingDayTime` from `oakscriptjs` (time functions). | Rewrite against the PineWASM time API; the session-time expectations themselves (New York, DST, special sessions) stay. |
| `src/data/__tests__/script-screen.test.ts` | `import type { Bar } from "oakscriptjs"` + indicator registry. | Type swap only. |
| `src/window/oakscript/logs/__tests__/log-filter.test.ts` | `import type { LogEntry } from "oakscriptjs/script"` — the log entry shape. | Type swap if the shape changes; filtering logic survives. |
| `src/window/chart/profiles/__tests__/tpo-engine.test.ts` | `import type { Bar } from "oakscriptjs"`. | Type swap only. |
| `src/i18n/__tests__/drawing-labels.test.ts` | `import type { IndicatorResult } from "oakscriptjs"`. | Type swap only. |

### Agent and MCP tests

- **`src/agent/__tests__/mcp.test.ts`** — `libraryGuideResources()` is asserted to expose each library's guide with `SKILL.md` first, for `["oakscriptjs", "lightweight-charts-indicators", "lightweight-charts-drawing"]`. `src/agent/guide.ts` globs `node_modules/oakscriptjs/skills/**/*.md` and registers `candlecraft://guides/oakscriptjs/SKILL.md`; `AGENT_INSTRUCTIONS` tells an agent to read "the oakscriptjs guide first" and describes "OakScript: JavaScript with a Pine Script v6 style API".
  Rewrite: point the glob and the resource name at the PineWASM package's guide, change the library list in this test, and rewrite the instructions' wording. Note `src/agent/**` is excluded from the i18n scan (`src/i18n/tools/sources.ts`), so these strings do not enter the catalog.

### i18n catalog and extraction

- **`src/i18n/catalog.json` — 128 entries mention `oakscript`:**
  - **123** whose `at` is under `window/oakscript/` (panel, menus, dialogs, editor settings, profiler, logs, diff toolbar);
  - **7** from run-time groups;
  - **3** elsewhere: `"OakScript Editor"` (`data/right-rail-tabs.ts`, `window/shell/TabPanel.tsx`), `"OakScript logs…"` (`window/chart/view/source-code-rows.ts`), and the screener paragraph that says "your own OakScript indicators".
  These are UI text, not engine internals, but the source paths and many of the words ("OakScript", "script", "compile", "Full recalculation") will move or be renamed. After the UI text changes, `catalog.test.ts` fails until `npm run i18n:extract` is run; then every dictionary (`fr.json`, `es.json`, `de.json`, `ja.json`, `zh-Hans.json`, `zh-Hant.json`) reports missing/obsolete entries until `i18n:missing`/`i18n:merge`/`i18n:prune` are run.
- **`src/i18n/tools/run-time-texts.ts`** — the group `"window/oakscript and chart/indicators, script and study errors shown in the console and on the chart"` holds engine-specific text:
  `"Protocol mismatch."`, `"Script no longer exists."`, `"Script transform failed."`, `"The script must declare strategy() and run its logic in strategy.eachBar()."`, `"This symbol doesn't exist, please pick another one."`
  The last is engine-neutral; the others name OakScript concepts (`strategy.eachBar`, protocol/transform) and must be reworded for PineWASM. Keep the group's `at` description accurate, since it is the audit trail.
- **`src/i18n/tools/study-texts.ts`** — `strategyTexts()` extracts a strategy's name, short title, input titles and options with regexes over `strategy('…', { shorttitle: '…' })` and `input.<type>(…, '…', …)`. PineWASM/Pine sources keep that syntax, so this should survive, but it is the function to fix if the built-ins stop being TypeScript files with Pine bodies.
- **`src/i18n/tools/sources.ts`** — `builtInStrategy()` matches `src/backtester/builtins/*.ts` (not `index.ts`); `LEFT_OUT` excludes `src/backtester/**` from the general scan. Rewriting the built-ins as Pine resources in another folder requires updating this predicate.

### Engine source that the tests above exercise (rewrite together)

- `src/backtester/oakscript.ts` — the `BrokerEngine`/`runOakScriptStrategy` bridge to `oakscriptjs/script`, `brokerProperties`, `scriptBars`, `restoreTimes`, `symbolOf`, `chartWithSymbols`, `DECLARATION_CHART`.
- `src/backtester/builtins/*.ts` (23 strategies) and `src/backtester/scripts/*.ts` (27 strategies) — OakScript bodies imported as `oakscriptjs` / `oakscriptjs/script` and typed with `ScriptStrategy`.
- `src/backtester/live-runs.ts` — `KeptRuns`/`SentRuns` incremental protocol.
- `src/window/oakscript/engine.ts`, `oakscript-worker.ts`, `engine-types.ts`, `live-script.ts`, `script-transform.ts`, `import-hints.ts`, `heavy-script.ts`.
- `src/data/oakscript-store.ts` — `DEFAULT_TEMPLATE` is an OakScript source, and `saveCompiledMeta` stores `OakCompiledMeta`.
- `src/window/oakscript/script-transform.ts` — `isConventionStyle`, `wrapScriptStyle`, `SCRIPT_LINE_OFFSET`.

### Tests that must NOT be rewritten (they are the parity oracle)

- `src/backtester/__tests__/pine.test.ts` — hand-computed Pine math for the TypeScript ports. Independent of the script engine and the reference for the `port.*` snapshots.
- `src/backtester/__tests__/broker.test.ts`, `decimal.test.ts`, `magnifier.test.ts`, `margin-used.test.ts`, `risk-ratios.test.ts`, `synthetic.test.ts`, `src/backtester/broker/__tests__/equity-extremes.test.ts` — broker/accounting and data generation.
- `src/window/chart/indicators/__tests__/study-worker-delta.test.ts`, `packed-points.test.ts`, `pane-allocator.test.ts`, `draw-window.test.ts`, `future-slots.test.ts` — result transport and chart geometry.
- `src/window/shell/__tests__/*` — undo, chart edits, deleted-script cleanup (they touch scripts only through the store).

### Order of work

1. Keep `port.*` snapshots green while replacing the runner (`golden.test.ts`, `golden.ts`) — they prove the broker and datasets did not move.
2. Port `oakscript.test.ts` behaviours first (bar stamping, property mapping, intrabar rules), because they define the app-level contract independent of the runtime.
3. Regenerate `builtin.*` and `script.*` snapshots; review per dataset with `LISTED` raised.
4. Rework the worker protocol tests (`live-script.test.ts`, `heavy-script.test.ts`, `visible-range.test.ts`) and the engine mocks in the indicator tests.
5. Update `import-hints.ts` + `diff-and-hints.test.ts`, `guide.ts` + `mcp.test.ts`.
6. Rename the UI text, run `npm run i18n:extract`, then `i18n:prune` and fill the dictionaries; finish with `npm run i18n:walk -- 9231` in both pseudo-languages.

---

*Testing analysis: 2026-11-29*
