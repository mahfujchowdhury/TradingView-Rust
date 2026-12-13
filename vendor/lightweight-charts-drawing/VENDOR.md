# Vendored: lightweight-charts-drawing v0.8.0

Upstream: https://github.com/deepentropy/lightweight-charts-drawing
Tag: `v0.8.0` (commit `d3b9c4382d82cbdd650ba8e906cd117e728c8f9b`)

CandleCraft reads the drawing core (`src/core`), the chart bridge (`src/runtime`)
and the agent guide (`skills/`) from this folder. No build step checks out the
upstream repository any more. Changes to the drawing tools are made here.

Testing an older release while chasing the v0.11.x drawing regression.
Two small backports keep the current app compiling against it:
- `src/core/numbers.ts` unchanged from v0.9.0 (the app's number-format hook;
  its host format is not wired into the v0.8.0 scene builders yet, so drawing
  numbers stay in the library's English text);
- `pickTopmostHit` from v0.10.1 in `src/core/kinds/hit-tests.ts`, plus the
  optional `background` flag on `HitResult` (v0.8.0 hit tests never set it).

The one later fix kept on top of v0.8.0 is the Elliott label interaction from
v0.11.2 (#43): `src/core/kinds/elliott.ts`, the label rendering in
`src/core/scene/patterns.ts` and the `elliottHit` dispatch in
`src/core/kinds/hit-tests.ts`. A wave label can now be clicked and dragged by
its point, and a hidden wave line keeps its points as hover targets.

License: MIT, see `LICENSE`; the upstream changelog is in `CHANGELOG.md`.
