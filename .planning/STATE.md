---
gsd_state_version: '1.0'
status: executing
progress:
  total_phases: 8
  completed_phases: 4
  total_plans: 29
  completed_plans: 25
  percent: 90
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-11-29)

**Core value:** A user can write Pine Script v6, run it as an indicator or a strategy, and get the same
chart/report experience — while every shipped built-in indicator keeps working.
**Current focus:** Phase 7 — remove OakScript, finish the Pine parity baseline

## Current Position

Phase: 7 — remove OakScript, archive JS
Plan: 07-01/07-02/07-03 landed (editor engine, worker, profiler, import hints, strategy request plumbing gone;
catalog declarations are static; UI says Pine); 07-04 and the Pine parity baseline remain
Status: Executing with CI verification only (GitHub Actions)
Last activity: 2026-11-30 — catalog strategies now read static declarations instead of running legacy JavaScript;
CI run 46405483628 green (commit abdbd6a3), script-request removal pushed as eada2348

Progress: [█████████░] 90%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: —
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: —
- Trend: —

*Updated after each plan completion*

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table. Recent decisions affecting current work:

- Accept AGPL-3.0-only for PineWASM; add notices/source offer before release.
- Execute Pine in Rust commands (desktop and server), not a JS worker.
- Keep `oakscriptjs` and the JS study worker for `lightweight-charts-indicators`.
- Archive legacy JS scripts; do not auto-convert.
- Convert all 50 OakScript strategy bodies to Pine.
- Use PineWASM's broker and map to `BacktestReport`.
- Keep `port.*` golden snapshots as the parity oracle.

### Pending Todos

None yet.

### Blockers/Concerns

- Builds/verification must run in GitHub Actions, not on the developer's PC (user instruction). The existing
  `ci.yml` runs the Rust workspace, `candlecraft-pine` strategy sources, `tsc` and Vitest on `windows-latest`; push a
  branch to trigger it.
- Catalog strategy titles, inputs, properties and drawing configs now come from
  `backtester/pine-scripts/declarations.json`; no app path runs the archived JavaScript bodies. The bodies remain
  only for the Vitest golden parity tests and the one-off declaration export.
- `backtester/oakscript.ts` is still imported for `scriptBars`/`restoreTimes`/`symbolOf`; splitting those helpers
  is the remaining CLEAN-01 step before the engine file can be deleted.
- The `port.*` golden snapshots and the legacy JavaScript strategy bodies are still the numeric parity oracle; the
  Pine baseline (Phase 4-04 / 5-03) is pending.
- `request.security` external symbols remain host-lane based; the fallback/limitation behavior is documented in
  `docs/pine-engine.md`.

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-11-30 11:10
Stopped at: CI green (`46405483628`, commit `abdbd6a3`). The editor OakScript engine/worker/profiler, import hints,
heavy-script warning and strategy request plumbing are gone; catalog declarations are static; the worker runs only
the TypeScript ports; the editor/UI say Pine and dictionaries are 100% covered.
Next: split `scriptBars`/`restoreTimes`/`symbolOf` out of `backtester/oakscript.ts`, delete the file, add the
`oakscriptjs` dependency guard and the Pine parity baseline. No local builds; verification is GitHub Actions only.
Resume file: None
