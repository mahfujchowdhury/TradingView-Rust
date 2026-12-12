---
last_mapped_commit: c632299d19a5849bb2b13cef86e725b8157b8c9d
last_mapped_at: 2026-11-29
---
# Coding Conventions

**Analysis Date:** 2026-11-29

## Tooling Baseline

There is **no formatter or linter configuration** in this repository. `.prettierrc`, `.eslintrc*`, `eslint.config.*`, `biome.json`, `.editorconfig` and `rustfmt.toml` do not exist, and `package.json` lists no lint/format dependency. Style is enforced by imitation, by code review and by the type checker.

The checks that do exist:

```bash
npx tsc --noEmit -p tsconfig.json   # the only static check for the frontend
npm test                           # vitest run
cd src-tauri && cargo test --lib   # Rust; also regenerates ../src/bindings.ts
```

`tsconfig.json` is strict and unforgiving: `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"noFallthroughCasesInSwitch": true`, `"isolatedModules": true`, `"allowImportingTsExtensions": true`, `"jsx": "preserve"`, `"jsxImportSource": "solid-js"` (Solid JSX, not React). `tsconfig.json` `include` is only `"src"`, so a new test or helper outside `src/` is not type-checked.

**When editing an existing file, match its local style exactly** rather than reformatting it. Do not introduce a formatter as a side effect of a feature change.

## Naming Patterns

**Files and directories:**
- kebab-case for every module: `src/window/shell/chart-edits.ts`, `src/window/shell/undo-history.ts`, `src/window/oakscript/heavy-script.ts`, `src/backtester/study-worker-types.ts`, `src/data/script-screen.ts`.
- PascalCase `.tsx` for Solid components: `src/window/oakscript/OakScriptPanel.tsx`, `src/window/chart/IndicatorSettingsDialog.tsx`, `src/window/alerts/AlertDialog.tsx`.
- `*-store.ts` for module singletons holding state: `src/data/oakscript-store.ts`, `src/data/strategy-tester-store.ts`, `src/window/drawings/drawing-store.ts`, `src/data/alert-store.ts`.
- `*-types.ts` for shared wire/protocol shapes: `src/backtester/worker-types.ts`, `src/window/oakscript/engine-types.ts`, `src/window/chart/indicators/study-worker-types.ts`.
- Tests are `*.test.ts` and always live in a `__tests__` folder next to the code (see `TESTING.md`).
- Rust modules and files are snake_case: `src-tauri/src/commands/local_series.rs`, `src-tauri/crates/core/src/data/market_rest/corporate_actions.rs`.

**Functions and variables:**
- camelCase. Booleans read as predicates: `isHeavy`, `wasClosed`, `isConventionStyle`, `readsVisibleRange`, `canRedo`.
- Units belong in the name: `RUN_TIMEOUT_MS`, `elapsedMs`, `timeoutMs`, `startDateSeconds`, `limitSeconds`.
- Signals are nouns; setters are `setX`: `const [get, set] = persisted(...)`, `setCurrentScriptId`, `setSelectedDrawingId`.
- Event/callback props and parameters keep the `on` prefix: `onCalculation`, `onmessage`, `onPosted`, `onScriptDeleted`.

**Constants:**
- Module-level immutable values are SCREAMING_SNAKE_CASE: `COMPILE_TIMEOUT_MS`, `BACKTEST_TIMEOUT_MS` (`src/window/oakscript/engine.ts`), `HEAVY_SHARE` (`src/window/oakscript/heavy-script.ts`), `LISTED`, `BLOCK` (`src/backtester/__tests__/golden.ts`), `DEFAULT_SCRIPT_NAME`, `DEFAULT_TEMPLATE` (`src/data/oakscript-store.ts`).

**Types:**
- PascalCase types and interfaces: `StrategyDefinition`, `BacktestReport`, `OakCalculation`, `UndoEntry`, `SourcesPatch`.
- String-literal unions instead of enums for closed sets: `"long" | "short"`, `"date-asc" | "date-desc"`, `{ kind: "convention" } | { kind: "script" }` (`src/window/oakscript/live-script.ts`).
- Discriminated unions carry `kind`/`type` and are narrowed with `switch`, not casts: `src/window/shell/undo-history.ts`, `src/backtester/worker-types.ts`.
- Both `type` and `interface` are used. `type` for aliases, unions and records; `interface` for extendable option/definition bags (`StrategyDefinition`, `Dataset` in `src/backtester/__tests__/golden.ts`). Follow the neighbouring file.

**Rust:**
- snake_case functions, modules, locals; PascalCase types and enum variants (`Error::NotFound`, `Error::RateLimited`).
- Command functions are snake_case and map 1:1 to the TypeScript camelCase wrappers: `get_daily_history` → `commands.getDailyHistory` in `src/bindings.ts`.
- Tauri command argument structs are camelCase over the wire via `#[serde(rename_all = "camelCase")]` (`src-tauri/crates/core/src/commands.rs` `mod args`).

## Code Style

**Formatting (by observation, not by config):**
- 2-space indentation in TypeScript/TSX/CSS; 4 spaces in Rust (rustfmt default).
- Semicolons always in TypeScript. Trailing commas in multi-line literals and parameter lists.
- **Quotes differ by area:**
  - double quotes in `src/window/`, `src/data/`, `src/i18n/`, `src/agent/`, `src/components/`, `src/embed/`, `src/web/`, `src/chart-engine/` (≈3.7k `from "` vs ≈100 `from '` in `src/window`);
  - single quotes in `src/backtester/` — the broker, the TypeScript strategy ports, the built-ins and `src/backtester/scripts/*` (≈327 `from '` vs ≈58 `from "`). `src/backtester/scripts/index.ts` is the clearest example.
  New files outside `src/backtester/` use double quotes; inside `src/backtester/` use single quotes.
- Long single-line imports are normal and preferred over stacked braces; lines of 160+ characters occur (the longest lines are generated tables and long string literals). Do not hard-wrap prose strings.
- Blank line between the import block and the first declaration, and between top-level declarations.
- CSS lives in one file per area under `src/styles/` (`oakscript-panel.css`, `chart-legend.css`, `rtl.css`), imported centrally; class names are area-prefixed (`ot-` for shell primitives, `oak-`, `scr-`, `drawing-`).

**Language idioms:**
- `const` by default; `let` only when reassigned.
- Arrow functions for callbacks and closures; `function` declarations for exported helpers and for hot paths.
- `??` and optional chaining over manual null checks (`getItem: (k) => kv.store.get(k) ?? null`, `(kinds.get(k) ?? 0) + 1` in `src/backtester/__tests__/golden.ts`).
- `unknown` for untrusted input, then narrow; `any` is rare (~52 occurrences across the whole frontend) and is not a pattern to copy.
- `void promise` for deliberately un-awaited work: `void bridge.showSymbol(ticker).catch(...)` in `src/community-shared/parts.tsx`, `void tx.send(...)` patterns in `src-tauri/src/lib.rs`.
- `as const` for literal tables (`252` uses), `satisfies` sparingly for shape checking (`21` uses).
- Non-null `!` only immediately after an explicit guard or a test assertion (`run.report!` after `expect(run.report).toBeDefined()` in `src/backtester/__tests__/oakscript.test.ts`).
- Template literals build non-interface text (log lines, snapshot lines, error messages). **Interface text is never assembled from pieces** — see the i18n rules below.

## Import Organization

**Order (as practised in `src/window/shell/chart-edits.ts`):**
1. `vitest` imports first in tests (`import { describe, expect, it, vi } from "vitest";`).
2. Third-party packages: `solid-js`, `lightweight-charts`, `oakscriptjs/script`, `lightweight-charts-drawing/*`.
3. Internal modules by increasing depth: `../../data/...`, `../chart/...`, `./tabs`, then `../../components/Dialogs`.
4. Type-only imports last, as one or more `import type { ... } from "...":` lines (`import type { PaneChart } from "./tabs";`).

There is no enforced alphabetical order within a group; group by concern and keep related imports adjacent. Several files put a translator import above the file's docblock (`src/window/shell/chart-edits.ts`, `src/window/drawings/drawing-store.ts`) — match that file if you edit it, but prefer docblock-first for new files.

**Path aliases:**
- Two aliases exist, and only for the vendored drawing core: `lightweight-charts-drawing/core/*` and `lightweight-charts-drawing/runtime/*` (`tsconfig.json` `paths`, mirrored in `vitest.config.ts` `resolve.alias`, pointing into `vendor/lightweight-charts-drawing/src`).
- `lightweight-charts` is redirected to `src/chart-engine/ferro/lightweight-charts.ts` for types.
- No `@/` alias. Use relative paths.
- `src/bindings.ts` is generated and git-ignored; import it as `commands` from `../bindings` (a relative path), and mock it as such in tests (`src/__tests__/bindings-stub.ts`).

## Error Handling

**TypeScript — expected absence is a value, not an exception:**
- Lookups return `undefined`/`null`: `builtinWithSource` returns `null` for a study without source (`src/window/oakscript/builtin-sources.ts`), `sourceCodeMenuRows` returns `[]` for non-scripts, `getIndicatorEntry` returns `undefined` before the library loads.
- Exceptions are reserved for abnormal or user-authored failures, and carry structured context:
  - `StrategyRuntimeError` in `src/backtester/broker/types.ts` carries `bar`, `code`, optional `value`, and a readable message (`Error on bar 42: ...`). Strategies reject invalid sizes/prices with its codes.
  - `OakEngineError` in `src/window/oakscript/engine.ts` carries `detail` and a `fatal` flag (worker killed vs script failed).
  - `AgentError` in `src/agent/mcp.ts` becomes a readable tool result (`isError: true`), not a protocol error.
- Every thrown value is converted at a boundary: `describeError(e)` in `src/backtester/__tests__/golden.ts` turns anything into a stable snapshot line.
- Fire-and-forget promises get a `.catch` that reports through the subsystem's channel (toast, error report, `console.warn`), never an unhandled rejection.

**Rust:**
- The command-facing error is `candlecraft_core::error::Error` (`src-tauri/crates/core/src/error.rs`): a `thiserror` enum of `NotFound`, `Upstream`, `InvalidInput`, `RateLimited`, `Io`, plus `pub type Result<T, E = Error>`. Construct with `Error::not_found(...)`, `Error::invalid(...)`, `Error::upstream(...)`, `Error::io(...)`.
- Deep internals keep `anyhow` or `ApiError` and convert **at the boundary** (`impl From<&ApiError> for Error` keeps the gateway code as the kind). Do not leak `anyhow::Error` through Tauri commands.
- The web server maps the kind to an HTTP status in `src-tauri/crates/server/src/invoke.rs` (`Fail`), tested by `error_kinds_pick_the_status`.
- `unwrap()`/`expect()` are fine in tests and on startup invariants; fallible runtime paths return `Result`.

## Logging

- `console.warn` with a bracketed subsystem prefix is the established diagnostic channel: `[alerts]`, `[backtest]`, `[community]`, `[agent]`. Examples: `src/data/alert-backend.ts`, `src/backtester/intrabars.ts`, `src/agent/mcp.ts`.
- `console.log` is not used in app code (single-digit occurrences, mostly tooling scripts and walk harnesses). Do not add it to a feature.
- `console.error` is rare; prefer the error-report path (`src/data/error-reports.ts`, `reportWorkerError`/`reportWorkerLoad` in `src/data/worker-start.ts`) for anything a user may need to report.
- Rust uses `eprintln!` only in `#[ignore]` probes (`src-tauri/crates/core/src/data/provider/gateway.rs`).

## Comments

- **File-level block comment first**, stating what the module owns and *why* it exists in this shape. This is the strongest convention in the repo; nearly every non-trivial module has one:
  - `src/data/kv.ts` — why a synchronous facade over an async store.
  - `src/backtester/oakscript.ts` — the mapping from Pine order options to the broker, and what is unsupported.
  - `src/window/oakscript/script-transform.ts` — why source is wrapped and why line numbers survive.
  - `src/styles/rtl.css` — what must not mirror.
- `/** ... */` doc comments on exported functions and types, one line when possible, with the units or the valid range.
- Inline comments say *why*, in plain words, and often cite the issue number: `(#255)`, `(#325)`, `(#410)`, `(#383)`. Use the same form for a non-obvious test.
- Comments on unsupported/blocked behaviour must say so explicitly (e.g. `strategy.close(immediately)` throws; `src/backtester/oakscript.ts`).
- No commented-out code, no TODO placeholders as a substitute for an issue. `AGENTS.md` states it directly: "no dead code".

## Function Design

- Prefer small exported pure helpers so behaviour is testable without the DOM or a worker: `diffLines`, `markedLines`, `revertHunk` (`src/window/oakscript/line-diff.ts`), `isHeavy`, `limitSeconds`, `wasClosed` (`src/window/oakscript/heavy-script.ts`), `num`, `hash`, `summarize` (`src/backtester/__tests__/golden.ts`).
- Three or more related arguments become an options object: `runOakScriptStrategy(body, bars, { chart, properties })`, `persisted(key, { parse, format, default, sync })`, `settingsUndoText(base, next, inputs, name)`.
- Return the smallest useful shape; for diagnostics return `string[]` lines that a test or a panel joins (the golden summarizer).
- Memoize expensive module-level data with a `let cache` guard rather than a decorator: `datasets()` in `src/backtester/__tests__/golden.ts`, formatter caches in `src/i18n/format.ts`.
- Long functions are acceptable when they are a single sequence of declarative steps (e.g. `summarize`), but state machines and protocol handlers are split by message kind.

## Module Design

- **Named exports only.** There are 2,044 `export function` declarations against 2 `export default` (`src/window/oakscript/OakScriptEditor.tsx` is the default-exported lazy component). Export a default only for a lazily imported component.
- Barrel files are the exception, used only to publish a stable list: `src/backtester/builtins/index.ts` (`BUILTIN_STRATEGIES`), `src/backtester/scripts/index.ts` (`SCRIPT_STRATEGIES`), `src/data/providers/index.ts`. Do not add `index.ts` for convenience re-exports.
- Protocols are typed in a dedicated `*-types.ts` and shared by both sides (`engine-types.ts`, `worker-types.ts`, `study-worker-types.ts`), so the host and the worker cannot drift.
- A store exports a singleton built once by `App` or at module scope; functions that need the app's wiring take it as a parameter (`createChartEdits(deps, undo, drawings)` in `src/window/shell/chart-edits.ts`).

## SolidJS Frontend Conventions

- Module-level `createSignal` / `createStore` seeded synchronously from `kv` at import time; `src/App.tsx` wires the stores.
- Reactive reads stay inside JSX/`createEffect`; plain logic modules do not import Solid at all (most of `src/data/`, `src/backtester/`, `src/window/oakscript/*.ts`).
- Components are thin: parsing, sorting, filtering and formatting live in plain `.ts` helpers that tests can call (`openScriptRows`, `filterLogs`, `settingsUndoText`, `sourceCodeMenuRows`).
- Event names are centralised (`src/data/app-events.ts`) and emitted with `emitAppEvent`.
- Workers are started through `startWorker` (`src/data/worker-start.ts`) so load failures, retries and error reports are uniform.

## State, Persistence and Synchronisation

- **Persist through `src/data/kv.ts`, never `localStorage`.** `kv` is a synchronous `localStorage`-shaped facade whose Map is hydrated once at boot and flushed to `tauri-plugin-store` in the background. Values are JSON strings, same as `localStorage`.
- Keys are prefixed `ot:`; per-entity keys are separate so one save never rewrites the others (`ot:oakscript:scripts` index plus `ot:oakscript:script:<id>` bodies in `src/data/oakscript-store.ts`).
- A single setting is created with `persisted(key, { parse, format, default, sync })` (`src/data/persisted.ts`), not hand-rolled read/parse/write.
- Cross-window sync is opt-in (`sync: true`) and delivered through `kv.onExternalChange` / `onExternalChangePrefix`. Window-coordination keys (`ot:tabs:`, `ot:active-tab:`, `ot:detach:`, `ot:closed-stack`) intentionally stay on raw `localStorage`; the reason is documented in `src/data/kv.ts` — do not "fix" them onto `kv` without changing the design.
- Write-only UI state that must survive a restart still goes through `kv` with a schema check on read; a bad stored value falls back to the default (`persisted` catches a throwing `parse`).

## Chart Edits and Undo

- Every change to a chart's content goes through the stores so it becomes an undo step and is saved:
  - studies, compared symbols, pane/scale/source order, link groups and splitter sizes: `src/window/shell/chart-edits.ts`;
  - drawings (place, edit, clone, reorder, remove, lock/hide): `src/window/drawings/drawing-store.ts`.
- Undo entries are typed in `src/window/shell/undo-history.ts` and applied on either side by `applyUndoEntry`; `updateScope` rules decide what merges into one step (the Settings dialog keeps its own session via `rollback(session)`).
- Coalescing keys are explicit strings (`"s1:input:length"`), so consecutive keystrokes on one field become one step and a different field is a new step (`src/window/shell/__tests__/undo-dialog-steps.test.ts`).
- Undo labels are interface text and must be translated through the normal i18n path: `settingsUndoText` returns a catalog-backed label (`src/window/chart/indicators/settings-undo-text.ts`), not an English concatenation.
- Never mutate a chart's study list or drawings inline in a component; route through the store so `chart-edits` can snapshot `before`/`after`.

## Interface Text (i18n) Rules

The components keep English text; `src/i18n/translator.ts` translates the page as it appears from a dictionary keyed by the English text. `src/i18n/catalog.json` is generated from the code, the built-in studies and `src/i18n/tools/run-time-texts.ts`.

**Write text whole, pass values through a template:**

| Need | API | Example |
|------|-----|---------|
| Plain JSX text, title, placeholder | write the English text in place | `<button title="Close">Discard changes</button>` |
| Text drawn or built outside the DOM | `translate(text)` / `translateAs(text, sense)` | `translateAs("Post", "action")` |
| A text with values | `translateWith("{0} bars of {1}", n, sym)` | never `"Undo " + name` |
| A count with plural forms | `translatePlural(n, { one: "{0} bar", other: "{0} bars" })` | the key is the English `other` form |
| Dates, numbers, durations | `src/i18n/format.ts` (`dateText`, `numberText`, `durationText`, `localNumber`, …) | `formatChartTime` in `src/window/chart/time-format.ts` |
| A word with two meanings | `data-i18n-sense="action"` on the element, or `translateAs(..., "action")` | dictionary key `"Post\|action"` |
| Text the code already wrote in the language | `formatted(text)` | translated words joined with values, dates of `format.ts` |
| Data, not interface text | `data-no-translate` on the element | tickers, company/script names, exchanges, hotkeys, user text, legal notices |
| Text a library writes | add it to `src/i18n/tools/run-time-texts.ts` with the group naming its source | alerts band labels, replay comments |

`src/i18n/__tests__/catalog.test.ts` fails if the catalog differs from a fresh build ("src/i18n/catalog.json is out of date: npm run i18n:extract") and if any interface text is joined from words and values (`joinedTexts`). That second test is why `"Undo " + name` and `` `${n} decimals` `` are rejected.

After writing or changing text:

```bash
npm run i18n:extract                 # regenerate src/i18n/catalog.json
npm run i18n:missing -- <lang>       # write .tmp/i18n/<lang>-missing.json with context + glossary
npm run i18n:merge -- <lang> <file>  # merge the filled file back (checked)
npm run i18n:prune                   # drop entries the catalog lost
npm run i18n:report                  # per-language coverage
```

A new language needs one entry in `src/i18n/languages.ts` (name, plural locale, formats, direction, `partial` while unfinished), its `<lang>.json` and `src/i18n/glossary/<lang>.json`. The pseudo-languages `en-XA` and `en-XB` are dev-only (`src/i18n/pseudo.ts`, `pseudo-rtl.ts`); `npm run i18n:walk -- 9231` walks the running dev app and writes `.tmp/i18n-walk/report.md` plus screenshots.

**Dates:** interface dates go through `src/i18n/format.ts`; the repository convention (stated in `AGENTS.md`) is dd/mm/yyyy for dates shown in text and dialogs. Chart axis labels use the Scales date-format key, which defaults to `dd MMM 'yy` (`src/window/chart/time-format.ts`); a user-chosen `dd/MM/yy` preset is supported. Do not hand-format a date with `toLocaleDateString()`.

## Right-to-Left (RTL)

- The page's `dir` is the language's. CSS uses logical properties — `margin-inline-start`, `inset-inline-end`, `text-align: start`, `padding-inline` — so components mirror themselves.
- Physical `left`/`right` is allowed only where the side must not change, and those rules live in `src/styles/rtl.css`: the panels' places, their outer edges and resize handles, the chart and anything over it.
- Code that positions a menu, popover or tooltip uses `src/components/reading-direction.ts` (`isRtl`, `startEdge`, `endEdge`, `menuLeftAt`, `besideLeft`, …). `fitToWindow` and `createPopover` already use it.
- An icon pointing along the reading direction (back, submenu chevron, expander) takes `ot-flip-rtl`; undo/redo, replay, logos and drawing tools do not.
- A value inside a sentence (price, percent, volume, time) is isolated with the `ot-value` class (`src/styles/rtl.css`).
- Verify with the dev pseudo-language "English, right to left (test)" (`en-XB`): English words in RTL order inside `⟦ ⟧`.

## Rust / Tauri Conventions

- A new command: implement it in `src-tauri/src/commands/<area>.rs`, list it in `specta_builder()` (`src-tauri/src/lib.rs`), then run `cd src-tauri && cargo test --lib export_bindings` and call it through `commands` from `src/bindings.ts`.
- If the web build serves it too: put the body in `candlecraft_core::commands` (`src-tauri/crates/core/src/commands.rs`), add its name to `SERVED`, and route it in `src-tauri/crates/server/src/invoke.rs`. Two tests enforce the match: `served_commands_are_desktop_commands` (`src-tauri/src/lib.rs`) and `routes_are_the_served_commands` (`src-tauri/crates/server/src/invoke.rs`).
- Typed events are listed in `collect_events!` next to `collect_commands!`, and the payload types derive the specta `Event`.
- Arguments over the boundary are camelCase (`#[serde(rename_all = "camelCase")]`); Rust internals stay snake_case.
- Shared logic belongs in `crates/core`, not duplicated in the desktop crate; the desktop re-exports it (`pub(crate) use candlecraft_core::{data, screener};`).
- Provider and vendor names are never written in code, docs, issues or UI text (`AGENTS.md`); refer to "the data provider" or "the gateway".
- Async work uses `tokio`; blocking work started from a command is spawned, not awaited on the command thread.
- Tests sit at the bottom of the file in `#[cfg(test)] mod tests`, described below in `TESTING.md`.

## Cross-Language Naming Contract

`src/bindings.ts` is generated by tauri-specta from the Rust command set and is git-ignored. Never edit it, never hand-write its types, and never guess a command name: run `cargo test --lib export_bindings` and import `commands` from `../bindings`. The TypeScript side sees camelCase functions (`getDailyHistory`) and camelCase argument fields, even though Rust defines them in snake_case.

---

*Convention analysis: 2026-11-29*
