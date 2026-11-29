# Onboarding Summary

**Date:** 2026-11-29
**Repository:** CandleCraft (existing codebase, brownfield)

## What Was Learned

- The app is a SolidJS + Tauri 2 desktop app with a Rust/Axum web build; rendering is JavaScript, computation is
  meant to sit behind the Rust command seam.
- The current user-script engine is OakScript: JavaScript with a Pine-like API from `oakscriptjs`, executed in a web
  worker (`src/window/oakscript/engine.ts`, `oakscript-worker.ts`) with a watchdog.
- `oakscriptjs` is also a peer dependency of `lightweight-charts-indicators`; 1,699 of 1,834 loader chunks import it.
  It cannot be removed while the built-in indicators ship.
- User scripts, plugin scripts, 23 built-in strategy bodies and 27 community strategy bodies are JavaScript, not Pine
  source. There is no `language` field in the script store.
- The chart/report contracts are the compatibility surface: `IndicatorRegistryEntry`, `IndicatorResult`,
  `BacktestReport`, kv keys and app events.
- PineWASM (`@aiedge/pinewasm` v26.1.0, AGPL-3.0-only; Rust crates `publish = false`) compiles real Pine v6 and
  returns data lanes; the app must map them to its own shapes. The user accepted AGPL.
- The architecture map includes a target Rust design (`crates/pine`, `candlecraft-pine`), command names, data-shape
  translation and a seam table in `.planning/codebase/ARCHITECTURE.md`.

## Artifacts Created

- `.planning/codebase/` — STACK, ARCHITECTURE, STRUCTURE, CONVENTIONS, TESTING, INTEGRATIONS, CONCERNS.
- `.planning/PROJECT.md`, `REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`, `config.json`.
- This summary.

## Decisions Locked

- Accept AGPL-3.0-only for PineWASM with notices/source offer.
- Full migration, including the Strategy Tester; Pine executes in Rust.
- Keep `oakscriptjs` for the indicator library; keep library studies on the JS worker.
- Archive legacy JS scripts; new scripts are Pine.
- Convert all 50 OakScript strategy bodies to Pine.
- Use PineWASM's broker and map its result to `BacktestReport`.

## Next Command

`/gsd-plan-phase 1` — plan the Rust Pine foundation (pin PineWASM, crate, commands, AGPL artifacts).

Then `/gsd-execute-phase 1`.
